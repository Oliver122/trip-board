#!/usr/bin/env node
// Integration watchdog (step 54): merges finished step and task pull requests
// into `dev` one after another. Needs no agent as long as nothing goes wrong;
// for a conflict or a red CI run it starts a fresh Claude worker in its own
// herdr tab and worktree and goes on with the next pull request meanwhile.
// When nothing is left to merge and the full run of `dev` is green, it offers
// `dev` as a release candidate pull request to `main` (release.mjs). The user
// merges that one, which deploys to production; this script never does.
//
//   pnpm req:integrate                -> all PRs of `pnpm req:queue`, forever
//   pnpm req:integrate 54 '#61'       -> only these steps and PR numbers
//                                        (and no release candidates)
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  MissingDev,
  checkState,
  isQueueArg,
  readQueue,
  resolveMechanical,
} from './queue.mjs'
import { Releases } from './release.mjs'

const POLL_MS = 30_000
const CI_LIMIT_MS = 90 * 60_000
const MAX_WORKERS = 2
const MAX_ROUNDS = 3
// Ignored by git and every check, so it never ends up in a commit.
const NOTES = 'node_modules/.integrate'
const CHECKS = [
  ['pnpm', 'req:check'],
  ['pnpm', 'lint'],
  ['pnpm', 'typecheck'],
  ['pnpm', 'deadcode'],
]
const CLAUDE = [
  ...['--model', 'claude-opus-5-5', '--effort', 'high'],
  ...['--permission-mode', 'auto'],
]

function spawn(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return {
    ok: r.status === 0,
    out: r.stdout ?? '',
    err: r.stderr || r.error?.message || '',
  }
}

// Phases of a job (one per pull request):
//   queued -> updating -> ci -> merged (then the job is dropped)
//   conflict (waits for a free worker) -> solving -> queued
//   asking: a person has to decide; the worker's tab stays open
export class Integrator {
  constructor({
    repo,
    only = [],
    workspace,
    stateFile,
    exec = spawn,
    now = Date.now,
    log = console.log,
  }) {
    Object.assign(this, { repo, only, workspace, stateFile, exec, now, log })
    this.jobs = new Map()
    this.held = []
    this.merged = []
    this.note = ''
    let saved = {}
    try {
      saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    } catch {
      // The first start.
    }
    this.release = new Releases(this, saved)
  }

  run(cmd, args, cwd = this.repo) {
    const r = this.exec(cmd, args, cwd)
    if (!r.ok) throw new Error(`${cmd} ${args.join(' ')}: ${r.err || r.out}`)
    return r.out.trim()
  }

  herdr(...args) {
    const out = this.run('herdr', args)
    return out ? JSON.parse(out).result : {}
  }

  save() {
    const jobs = [...this.jobs.values()].map((job) => ({
      pr: job.pr,
      branch: job.branch,
      phase: job.phase,
      note: job.note,
      worker: job.worker ?? null,
    }))
    const { held, merged, note } = this
    const state = { pid: process.pid, note, jobs, held, merged }
    const text = JSON.stringify({ ...state, ...this.release.snapshot() })
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true })
    fs.writeFileSync(`${this.stateFile}.tmp`, text)
    fs.renameSync(`${this.stateFile}.tmp`, this.stateFile)
  }

  set(job, phase, note = '') {
    if (job.phase !== phase || job.note !== note)
      this.log(`#${job.pr} ${job.branch}: ${phase}${note ? ` - ${note}` : ''}`)
    Object.assign(job, { phase, note })
    this.save()
  }

  notify(title, body, sound = 'request') {
    this.exec(
      'herdr',
      ['notification', 'show', title, '--body', body, '--sound', sound],
      this.repo,
    )
  }

  ask(job, reason) {
    if (job.phase !== 'asking')
      this.notify('Integration needs you', `#${job.pr} ${reason}`)
    job.askedAt = this.tip(job)
    this.set(job, 'asking', reason)
  }

  tip(job) {
    return this.run('git', ['rev-parse', `origin/${job.branch}`])
  }

  isAncestor(a, b, cwd = this.repo) {
    return this.exec('git', ['merge-base', '--is-ancestor', a, b], cwd).ok
  }

  worktree(job) {
    return path.join(
      path.dirname(this.repo),
      `${path.basename(this.repo)}-pr-${job.pr}`,
    )
  }

  check(sha, name, after) {
    const url = `repos/{owner}/{repo}/commits/${sha}/check-runs?check_name=${name}&filter=all&per_page=100`
    return checkState(
      JSON.parse(this.run('gh', ['api', url])).check_runs,
      after,
    )
  }

  // One round: look at the workers, then move the one PR in the merge lane.
  tick() {
    let queue, held
    try {
      ;({ queue, held } = readQueue(this.only, (cmd, args) =>
        this.run(cmd, args),
      ))
    } catch (error) {
      if (!(error instanceof MissingDev)) throw error
      // Touch nothing; say it once and keep polling for the branch.
      if (!this.noDev) {
        this.log(error.message)
        this.notify('Integration waits', error.message)
      }
      this.noDev = true
      return
    }
    this.noDev = false
    this.held = held
    // GitHub may list a PR as open for a moment after its merge.
    const done = new Set(this.merged.map((m) => m.pr))
    queue = queue.filter((q) => !done.has(q.pr))
    for (const q of queue) q.needs = q.needs.filter((n) => !done.has(n))
    const open = new Set(queue.map((q) => q.pr))
    for (const job of [...this.jobs.values()])
      if (!open.has(job.pr)) this.drop(job)
    for (const entry of queue) {
      const job = this.jobs.get(entry.pr)
      if (job) Object.assign(job, { base: entry.base, needs: entry.needs })
      else
        this.jobs.set(entry.pr, {
          ...entry,
          phase: 'queued',
          note: '',
          rounds: 0,
        })
    }
    this.save()

    for (const job of this.jobs.values())
      if (job.phase === 'solving' || job.phase === 'asking') this.watch(job)

    // One PR at a time: dev only takes branches that contain all of dev, so
    // a second CI run would be void as soon as the first PR is merged.
    const ready = () => {
      const jobs = [...this.jobs.values()]
      return (
        jobs.find((j) => j.phase === 'ci') ??
        queue
          .map((q) => this.jobs.get(q.pr))
          .find((j) => j?.phase === 'queued' && j.needs.length === 0)
      )
    }
    const job = ready()
    if (job?.phase === 'queued') this.update(job)
    const landed = job?.phase === 'ci' && this.land(job)

    for (const job of this.jobs.values())
      if (job.phase === 'conflict') this.startWorker(job)
    this.save()

    // After a merge origin/dev is old until the next fetch.
    if (landed) return
    this.release.step({
      idle: [...this.jobs.values()].every((j) => j.phase === 'asking'),
      offer: this.only.length === 0,
    })
    this.save()
  }

  drop(job) {
    this.closeWorker(job)
    this.jobs.delete(job.pr)
    const dir = this.worktree(job)
    // Without --force: a worktree with unfinished changes stays.
    if (fs.existsSync(dir))
      this.exec('git', ['worktree', 'remove', dir], this.repo)
    this.log(`#${job.pr} ${job.branch}: no longer in the queue`)
  }

  // Brings the branch up to date with dev in its own worktree and pushes it.
  update(job) {
    const dir = this.worktree(job)
    const git = (...args) => this.run('git', args, dir)
    const remote = `origin/${job.branch}`
    this.set(job, 'updating')
    if (!fs.existsSync(dir))
      this.run('git', ['worktree', 'add', '--detach', dir, remote])
    if (git('status', '--porcelain'))
      return this.solve(job, 'An earlier run left unfinished changes here.')
    // Keep commits that are not pushed yet, for example of a worker.
    if (!this.isAncestor(remote, 'HEAD', dir)) {
      if (this.isAncestor('HEAD', remote, dir))
        git('checkout', '--detach', remote)
      else if (!this.merge(job, dir, remote)) return
    }
    if (job.base !== 'dev')
      this.run('gh', ['pr', 'edit', String(job.pr), '--base', 'dev'])
    if (!this.isAncestor('origin/dev', 'HEAD', dir))
      if (!this.merge(job, dir, 'origin/dev')) return
    if (git('rev-parse', 'HEAD') !== git('rev-parse', remote))
      git('push', 'origin', `HEAD:refs/heads/${job.branch}`)
    const sha = git('rev-parse', 'HEAD')
    if (sha !== job.sha) job.after = undefined
    job.sha = sha
    job.since = this.now()
    this.set(job, 'ci', 'waiting for ci-passed')
  }

  // Merges `ref` and commits when nothing needs judgement. Two clean changes
  // can still break each other, so the result is checked before the commit.
  merge(job, dir, ref) {
    const fail = (reason) => {
      this.solve(job, reason)
      return false
    }
    const step = ([cmd, ...args]) => {
      const r = this.exec(cmd, args, dir)
      const output = `${r.out}\n${r.err}`.trim().split('\n').slice(-60)
      return r.ok
        ? null
        : `\`${[cmd, ...args].join(' ')}\` fails after merging ${ref}:\n\n${output.join('\n')}`
    }
    const r = this.exec('git', ['merge', '--no-commit', '--no-ff', ref], dir)
    if (!r.ok) {
      const { resolved, remaining } = resolveMechanical(dir)
      if (remaining.length > 0)
        return fail(
          `Merging ${ref} conflicts in:\n${remaining
            .map(({ file, keys }) =>
              keys ? `- ${file} (${keys.join(', ')})` : `- ${file}`,
            )
            .join('\n')}`,
        )
      if (resolved.length === 0) return fail(`git merge ${ref}: ${r.err}`)
    }
    const generated = ['requirements/INDEX.md', 'apps/web/src/locales']
    for (const command of [
      ['pnpm', 'install', '--frozen-lockfile'],
      ['pnpm', 'exec', 'prettier', '--write', generated[1]],
      ['pnpm', 'req:build'],
      ...CHECKS,
      ['git', 'add', '--', ...generated],
      ['git', 'commit', '--no-edit'],
    ]) {
      const problem = step(command)
      if (problem) return fail(problem)
    }
    return true
  }

  // Merges the PR once the exact commit, which contains all of dev, is green.
  // The full run of dev and the deploy of main do not matter here.
  // Returns true when it merged.
  land(job) {
    const dev = this.run('git', ['rev-parse', 'origin/dev'])
    if (this.tip(job) !== job.sha || !this.isAncestor(dev, job.sha)) {
      this.set(job, 'queued', 'the branch or dev moved')
      return false
    }
    const ci = this.check(job.sha, 'ci-passed', job.after)
    if (ci.state === 'red') {
      this.solve(job, `CI is red on ${job.sha}: ${ci.url}`)
      return false
    }
    if (ci.state === 'pending') {
      if (this.now() - job.since > CI_LIMIT_MS)
        this.ask(job, 'ci-passed did not finish within 90 minutes')
      return false
    }
    this.run('gh', [
      ...['pr', 'merge', String(job.pr), '--merge'],
      ...['--match-head-commit', job.sha],
    ])
    this.merged.unshift({ pr: job.pr, branch: job.branch })
    this.set(job, 'merged')
    this.drop(job)
    return true
  }

  solve(job, reason) {
    job.rounds += 1
    if (job.rounds > MAX_ROUNDS)
      return this.ask(job, `still failing after ${MAX_ROUNDS} workers`)
    job.reason = reason
    this.set(job, 'conflict', reason.split('\n')[0])
  }

  agent(name) {
    return this.herdr('agent', 'list').agents.find((a) => a.name === name)
  }

  // A fresh Claude per problem, so no context piles up.
  startWorker(job) {
    const busy = [...this.jobs.values()].filter((j) => j.worker).length
    if (busy >= MAX_WORKERS) return
    const dir = this.worktree(job)
    const notes = path.join(dir, NOTES)
    fs.mkdirSync(notes, { recursive: true })
    fs.rmSync(path.join(notes, 'result'), { force: true })
    fs.writeFileSync(
      path.join(notes, 'brief.md'),
      `Pull request #${job.pr}, branch ${job.branch}\n\n${job.reason}\n`,
    )
    const name = `solve-${job.pr}`
    const { tab, root_pane: pane } = this.herdr(
      ...['tab', 'create', '--workspace', this.workspace, '--cwd', dir],
      ...['--label', `#${job.pr} ${job.branch}`, '--no-focus'],
    )
    job.worker = name
    job.tab = tab.tab_id
    const start = ['agent', 'start', name, '--kind', 'claude']
    for (let i = 0; i < 10 && !this.agent(name); i++)
      // A new shell needs a moment until its prompt is ready.
      if (
        !this.exec(
          'herdr',
          [...start, '--pane', pane.pane_id, '--', ...CLAUDE],
          dir,
        ).ok
      )
        this.exec('sleep', ['1'], dir)
    if (!this.agent(name)) {
      this.closeWorker(job)
      return this.ask(job, 'the worker did not start')
    }
    const prompt = `/req-integrate ${job.pr}`
    if (!this.exec('herdr', ['agent', 'prompt', name, prompt], dir).ok)
      return this.ask(job, `open the worker's tab and type ${prompt}`)
    this.set(job, 'solving', job.note)
  }

  closeWorker(job) {
    if (job.tab) this.exec('herdr', ['tab', 'close', job.tab], this.repo)
    job.worker = job.tab = undefined
  }

  // Reads the one-line result the worker leaves in its worktree.
  watch(job) {
    if (!job.worker) {
      // Nobody works on it: a new push to the branch is the answer.
      if (this.tip(job) === job.askedAt) return
      job.rounds = 0
      return this.set(job, 'queued', 'the branch has new commits')
    }
    const dir = this.worktree(job)
    const file = path.join(dir, NOTES, 'result')
    const result = fs.existsSync(file)
      ? fs.readFileSync(file, 'utf8').trim()
      : ''
    if (result === 'solved') {
      const dirty =
        this.run('git', ['status', '--porcelain'], dir) ||
        this.exec('git', ['rev-parse', '--verify', '-q', 'MERGE_HEAD'], dir).ok
      if (dirty) return this.ask(job, 'solved, but not everything is committed')
      this.closeWorker(job)
      return this.set(job, 'queued', 'solved')
    }
    if (result === 'rerun') {
      this.closeWorker(job)
      job.since = this.now()
      job.after = new Date(fs.statSync(file).mtimeMs).toISOString()
      // Only one PR is in the lane; `update` finds nothing to push for this one.
      return this.set(job, 'queued', 'CI runs again')
    }
    if (result.startsWith('ask:')) return this.ask(job, result.slice(4).trim())
    const agent = this.agent(job.worker)
    if (!agent) {
      this.closeWorker(job)
      return this.ask(job, 'the worker ended without a result')
    }
    if (agent.agent_status === 'blocked')
      return this.ask(job, 'the worker waits for an answer')
    if (job.phase === 'asking') this.set(job, 'solving', 'continues')
  }
}

export function isRunning(stateFile) {
  try {
    const { pid } = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    const command = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')
    return pid !== process.pid && command.includes('integrate.mjs')
  } catch {
    return false
  }
}

async function main(only) {
  const bad = only.filter((a) => !isQueueArg(a))
  if (bad.length > 0) {
    console.error(`not a step number or #<pr>: ${bad.join(', ')}`)
    return 1
  }
  const workspace = process.env.HERDR_WORKSPACE_ID
  if (!workspace) {
    console.error('run this in a herdr pane: workers open in its workspace')
    return 1
  }
  const stateFile = path.join(
    process.env.XDG_STATE_HOME ?? path.join(os.homedir(), '.local/state'),
    'trip-board-integrator/state.json',
  )
  if (isRunning(stateFile)) {
    console.error('an integrator is already running')
    return 1
  }
  // The main checkout, also when this runs from a worktree.
  const common = spawn('git', [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ])
  const integrator = new Integrator({
    repo: path.dirname(common.out.trim()),
    only,
    workspace,
    stateFile,
  })
  console.log(
    'Watching for finished pull requests. They go to dev; releasing is up to you.',
  )
  for (;;) {
    try {
      integrator.tick()
    } catch (error) {
      // For example no network: the next round starts over.
      console.error(error.message)
      for (const job of integrator.jobs.values())
        if (job.phase === 'updating') integrator.set(job, 'queued')
    }
    await sleep(POLL_MS)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = await main(process.argv.slice(2))
