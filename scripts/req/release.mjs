// Release candidates for the integration watchdog (step 65, integrate.mjs).
// Steps are merged into `dev`. Once the full run of a `dev` commit is green,
// the watchdog offers that commit as a pull request `rc-…` to `main`. The user
// merges it, which deploys; the watchdog never does. All git work happens on
// objects (`merge-tree`, `commit-tree`), so no worktree is needed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkState, isCandidate } from './queue.mjs'

const PR_MERGE = /^Merge pull request #(\d+) from /
const MAIN_MERGE = /^Merge (remote-tracking )?branch '(origin\/)?main'/
const MIGRATIONS = 'apps/api/drizzle/'
const KEEP = 200

const localDate = (ms) => {
  const d = new Date(ms)
  const two = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

// `host` is the Integrator: run/exec, repo, notify, check, now, log, note, save.
// Every notification has a stable key, which is also the notice's key.
// The state (open candidate, closed dev commits, notifications sent) is part
// of the integrator's state.json, so a restart repeats nothing.
export class Releases {
  constructor(host, saved = {}) {
    this.host = host
    this.candidate = saved.candidate ?? null
    this.closed = saved.closed ?? []
    this.notified = saved.notified ?? []
    this.open = null
  }

  snapshot() {
    return {
      candidate: this.candidate,
      closed: this.closed.slice(-KEEP),
      notified: this.notified.slice(-KEEP),
    }
  }

  git(...args) {
    return this.host.run('git', args)
  }

  sha(ref) {
    return this.git('rev-parse', ref)
  }

  tree(ref) {
    return this.git('rev-parse', `${ref}^{tree}`)
  }

  // `extra` is {pr}: the notice may point at a pull request.
  once(key, title, body, extra) {
    if (this.notified.includes(key)) return
    this.notified.push(key)
    this.host.notify(key, title, body, extra)
  }

  // One round, after the merge lane moved. `idle`: nothing is queued, in CI or
  // with a worker (held PRs and PRs that wait for the user do not count).
  // `offer`: false when the watchdog was limited to some pull requests.
  step({ idle, offer }) {
    const h = this.host
    const dev = this.sha('origin/dev')
    const main = this.sha('origin/main')
    const alerts = []

    const deploy = h.check(main, 'deploy')
    if (deploy.state === 'red' && deploy.conclusion !== 'skipped') {
      alerts.push(`the last deploy of main failed: ${deploy.url}`)
      this.once(`deploy ${main}`, 'Deploy failed', `main: ${deploy.url}`)
    }

    this.findCandidate()
    this.watchCandidate()

    // Nothing to release when dev holds nothing that main lacks.
    if (this.tree(dev) !== this.tree(main)) {
      const run = this.devRun(dev)
      if (run.state === 'red') {
        alerts.push(`the full run of dev is red: ${run.url}`)
        this.once(
          `dev ${dev}`,
          'Full run on dev is red',
          `${dev.slice(0, 7)}: ${run.url}`,
        )
      }
      if (run.state === 'green' && idle && offer) this.offer(dev, main, run.url)
    }
    h.note = alerts.join('; ')
  }

  // The push run of a dev commit. A pull request run can report on the same
  // commit, so check-runs of the commit would be ambiguous.
  devRun(sha) {
    const h = this.host
    const query = `event=push&branch=dev&head_sha=${sha}&per_page=20`
    const runs = JSON.parse(
      h.run('gh', ['api', `repos/{owner}/{repo}/actions/runs?${query}`]),
    ).workflow_runs
    const latest = runs
      .filter((r) => r.name === 'CI')
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]
    if (!latest || latest.status !== 'completed') return { state: 'pending' }
    const jobs = JSON.parse(
      h.run('gh', [
        'api',
        `repos/{owner}/{repo}/actions/runs/${latest.id}/jobs?filter=latest&per_page=100`,
      ]),
    ).jobs
    const ci = checkState(jobs.filter((j) => j.name === 'ci-passed'))
    return {
      state: ci.state === 'green' ? 'green' : 'red',
      url: latest.html_url,
    }
  }

  // The open candidate is the open pull request from an `rc-…` branch to main.
  // One that disappeared was merged or closed; a closed one is remembered.
  findCandidate() {
    const h = this.host
    const open = JSON.parse(
      h.run('gh', [
        ...['pr', 'list', '--state', 'open', '--limit', '200'],
        ...['--json', 'number,headRefName,baseRefName,isDraft,url'],
      ]),
    )
      .filter((p) => isCandidate(p.headRefName) && p.baseRefName === 'main')
      .sort((a, b) => b.number - a.number)
    const mine = this.candidate
    this.open = open.find((p) => p.number === mine?.pr) ?? null
    if (mine && !this.open) {
      const { state } = JSON.parse(
        h.run('gh', ['pr', 'view', String(mine.pr), '--json', 'state']),
      )
      if (state === 'CLOSED' && mine.dev) this.closed.push(mine.dev)
      h.log(`release candidate #${mine.pr} is ${state.toLowerCase()}`)
      this.candidate = null
    }
    if (!this.candidate && open[0]) {
      // Opened by hand, or the state file is gone: take it over.
      this.open = open[0]
      this.candidate = {
        pr: open[0].number,
        branch: open[0].headRefName,
        dev: '',
        state: 'testing',
      }
    }
  }

  // testing -> ready or red, from `ci-passed` on the branch tip.
  watchCandidate() {
    const c = this.candidate
    if (!c) return
    const tip = this.sha(`origin/${c.branch}`)
    // Runs that ended before the last push belong to older commits.
    const ci = this.host.check(tip, 'ci-passed', c.since)
    c.state = { green: 'ready', red: 'red', pending: 'testing' }[ci.state]
    const tag = `#${c.pr} ${c.branch}`
    if (c.state === 'ready')
      this.once(`ready ${tip}`, 'Release candidate ready to merge', tag, {
        pr: c.pr,
      })
    if (c.state === 'red')
      this.once(`red ${tip}`, 'Release candidate is red', `${tag}: ${ci.url}`, {
        pr: c.pr,
      })
  }

  offer(dev, main, url) {
    const c = this.candidate
    if (!c)
      return this.closed.includes(dev) ? null : this.create(dev, main, url)
    // A draft is the user's; the newest dev is already in.
    if (this.open.isDraft || c.dev === dev) return null
    return this.update(c, dev, main, url)
  }

  // Merges `merges` ([ref, label] pairs) into `start` as merge commits without
  // touching a working tree. null when one of them conflicts.
  compose(start, merges, into) {
    const h = this.host
    let cur = start
    for (const [ref, label] of merges) {
      if (h.isAncestor(ref, cur)) continue
      const r = h.exec(
        'git',
        ['merge-tree', '--write-tree', '--no-messages', cur, ref],
        h.repo,
      )
      if (!r.ok) return null
      const tree = r.out.trim().split('\n')[0]
      cur = this.git(
        ...['commit-tree', tree, '-p', cur, '-p', ref],
        ...['-m', `Merge ${label} into ${into}`],
      )
    }
    return cur
  }

  // The tip must never be a dev commit: the push run of that commit reports
  // `ci-passed` on the same sha and would stand in for the candidate's own run.
  // So when nothing was merged, a merge commit with the tree of dev is made.
  own(tip, dev, main, into) {
    if (tip !== dev) return tip
    return this.git(
      ...['commit-tree', `${dev}^{tree}`, '-p', dev, '-p', main],
      ...['-m', `Merge origin/main into ${into}`],
    )
  }

  // Seconds, as GitHub writes completed_at.
  stamp() {
    return new Date(this.host.now()).toISOString().replace(/\.\d+Z$/, 'Z')
  }

  // The branch must end up with the tree of dev: it never has changes of its
  // own. Otherwise main has changes that dev lacks, and a step has to bring
  // them to dev.
  blocked(dev, main, what) {
    this.host.log(`release candidate not possible: ${what}`)
    this.once(
      `blocked ${dev} ${main}`,
      'No release candidate',
      `${what} (dev ${dev.slice(0, 7)}, main ${main.slice(0, 7)})`,
    )
  }

  create(dev, main, url) {
    const h = this.host
    const date = localDate(h.now())
    let name = `rc-${date}`
    for (let n = 2; h.run('git', ['ls-remote', '--heads', 'origin', name]); n++)
      name = `rc-${date}-${n}`
    const merged = this.compose(dev, [[main, 'origin/main']], name)
    if (!merged || this.tree(merged) !== this.tree(dev))
      return this.blocked(dev, main, 'main has changes that dev lacks')
    const tip = this.own(merged, dev, main, name)
    const since = this.stamp()
    h.run('git', ['push', 'origin', `${tip}:refs/heads/${name}`])
    let out
    try {
      out = this.withBody(this.body(dev, main, url), (file) =>
        h.run('gh', [
          ...['pr', 'create', '--base', 'main', '--head', name],
          ...['--title', `Release candidate ${date}`, '--body-file', file],
        ]),
      )
    } catch (error) {
      // Without a pull request the branch would only pile up.
      h.exec('git', ['push', 'origin', `:refs/heads/${name}`], h.repo)
      throw error
    }
    const pr = Number(out.match(/(\d+)\s*$/)?.[1])
    this.candidate = { pr, branch: name, dev, state: 'testing', since }
    h.log(`#${pr} ${name}: release candidate for ${dev.slice(0, 7)}`)
  }

  // Normal push: the new commit descends from the branch tip.
  update(c, dev, main, url) {
    const h = this.host
    const old = this.sha(`origin/${c.branch}`)
    const merged = this.compose(
      old,
      [
        [dev, 'dev'],
        [main, 'origin/main'],
      ],
      c.branch,
    )
    if (!merged || this.tree(merged) !== this.tree(dev))
      return this.blocked(
        dev,
        main,
        `${c.branch} cannot be brought to the tree of dev: main has changes that dev lacks, or the branch has changes of its own`,
      )
    const tip = this.own(merged, dev, main, c.branch)
    if (tip !== old) {
      h.run('git', ['push', 'origin', `${tip}:refs/heads/${c.branch}`])
      c.since = this.stamp()
    }
    this.withBody(this.body(dev, main, url), (file) =>
      h.run('gh', ['pr', 'edit', String(c.pr), '--body-file', file]),
    )
    Object.assign(c, { dev, state: 'testing' })
    h.log(`#${c.pr} ${c.branch}: updated to ${dev.slice(0, 7)}`)
  }

  withBody(text, fn) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-'))
    try {
      const file = path.join(dir, 'body.md')
      fs.writeFileSync(file, text)
      return fn(file)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  // What `main` lacks, in merge order: the merged step and task pull requests,
  // other commits, new migrations. Read from git and gh, so a restart changes
  // nothing.
  body(dev, main, url) {
    const subjects = this.git(
      ...['log', '--first-parent', '--reverse', '--format=%s'],
      `${main}..${dev}`,
    )
      .split('\n')
      .filter(Boolean)
    const prs = []
    const others = []
    for (const subject of subjects) {
      const number = subject.match(PR_MERGE)?.[1]
      if (number) prs.push(`- #${number} ${this.title(number, subject)}`)
      else if (!MAIN_MERGE.test(subject)) others.push(`- ${subject}`)
    }
    const added = this.git(
      'diff',
      '--diff-filter=A',
      '--name-only',
      `${main}...${dev}`,
    )
      .split('\n')
      .filter((f) => f.startsWith(MIGRATIONS))
      .map((f) => `- \`${f}\``)
    const section = (title, lines) =>
      lines.length > 0 ? [`## ${title}`, '', ...lines, ''] : []
    return [
      `Newest fully tested \`dev\` commit: \`${dev.slice(0, 7)}\`.`,
      '',
      ...section('Step and task pull requests', prs),
      ...section('Other commits', others),
      ...section(`New files in ${MIGRATIONS}`, added),
      `Full run: ${url}`,
      '',
      '**Merging this pull request deploys to production.**',
      '',
    ].join('\n')
  }

  title(number, fallback) {
    const r = this.host.exec(
      'gh',
      ['pr', 'view', number, '--json', 'title'],
      this.host.repo,
    )
    try {
      return JSON.parse(r.out).title
    } catch {
      return fallback
    }
  }
}
