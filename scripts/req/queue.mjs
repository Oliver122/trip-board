#!/usr/bin/env node
// Merge queue for the integration watchdog (step 54, scripts/req/integrate.mjs):
// order of the pull requests, mechanical conflicts and check results. Steps
// are merged into `dev` (step 65); `main` only gets release candidates.
//
//   pnpm req:queue                    -> JSON {queue, held} of all ready PRs
//   pnpm req:queue 54 55 '#61'        -> only these steps and PR numbers
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { parseDepends } from './parse.mjs'

const INDEX = 'requirements/INDEX.md'
const LOCALE = /^apps\/web\/src\/locales\/[^/]+\/[^/]+\.json$/

const stepOf = (branch) => branch.match(/^step-(\d\d)-/)?.[1] ?? null

// Before the switch-over origin/dev does not exist: nothing may be touched.
export class MissingDev extends Error {
  message =
    'origin/dev not found: create dev (README, Switch-over) and git fetch'
}

export const isCandidate = (branch) => /^rc-/.test(branch)

// prs: `gh pr list` rows. Returns the PRs in merge order and the ones that
// cannot be merged now, each with a reason.
//   only        step numbers and '#<pr>' to limit the queue to ([] = all)
//   dependsOf   (pr) -> step numbers its step file depends on
//   onDev       (step) -> true when dev has that step
//   baseMerged  (branch) -> true when dev contains that branch
// `needs` of a queued PR are the open PRs that must be merged before it.
// A PR based on `main` or `dev` needs no other PR: the watchdog moves it to dev.
export function buildQueue(prs, { owner, only, dependsOf, onDev, baseMerged }) {
  const held = []
  const hold = (pr, reason) =>
    held.push({ pr: pr.number, branch: pr.headRefName, reason })
  const wanted = (pr) =>
    only.length > 0
      ? only.includes(`#${pr.number}`) || only.includes(stepOf(pr.headRefName))
      : /^(step-\d\d|task)-/.test(pr.headRefName)

  let open = prs.filter(wanted).sort((a, b) => a.number - b.number)
  open = open.filter((pr) => {
    // Only the user merges a release candidate.
    if (isCandidate(pr.headRefName)) hold(pr, 'is a release candidate')
    // The repository is public: never merge somebody else's work unasked.
    else if (pr.isCrossRepository) hold(pr, 'comes from a fork')
    else if (pr.author.login !== owner) hold(pr, `author is not ${owner}`)
    else if (pr.isDraft) hold(pr, 'is a draft')
    else return true
    return false
  })

  const byBranch = new Map(prs.map((pr) => [pr.headRefName, pr]))
  const byStep = new Map(prs.map((pr) => [stepOf(pr.headRefName), pr]))
  const left = new Map()
  for (const pr of open) {
    const needs = new Set()
    let missing = null
    if (pr.baseRefName !== 'main' && pr.baseRefName !== 'dev') {
      const below = byBranch.get(pr.baseRefName)
      if (below) needs.add(below.number)
      else if (!baseMerged(pr.baseRefName))
        missing = `base ${pr.baseRefName} is not merged and has no open PR`
    }
    for (const step of dependsOf(pr)) {
      const other = byStep.get(step)
      if (other && other !== pr) needs.add(other.number)
      else if (!other && !onDev(step))
        missing ??= `depends on step ${step}, which is not on dev`
    }
    if (missing) hold(pr, missing)
    else left.set(pr.number, { pr, needs })
  }

  const queue = []
  const done = new Set()
  for (;;) {
    const next = [...left.values()].find(({ needs }) =>
      [...needs].every((n) => done.has(n)),
    )
    if (!next) break
    const { pr, needs } = next
    left.delete(pr.number)
    done.add(pr.number)
    queue.push({
      pr: pr.number,
      title: pr.title,
      branch: pr.headRefName,
      base: pr.baseRefName,
      url: pr.url,
      needs: [...needs],
    })
  }
  for (const { pr, needs } of left.values())
    hold(
      pr,
      `waits for ${[...needs]
        .filter((n) => !done.has(n))
        .map((n) => `#${n}`)
        .join(', ')}`,
    )
  return { queue, held }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Three-way merge by key. `conflicts` lists the keys both sides changed
// differently; the result is only usable when it is empty.
export function mergeJson(base, ours, theirs, at = []) {
  const conflicts = []
  const value = {}
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
    const has = (o) => isObject(o) && Object.hasOwn(o, key)
    const get = (o) => (has(o) ? o[key] : undefined)
    const [b, o, t] = [get(base), get(ours), get(theirs)]
    let merged
    if (isObject(o) && isObject(t)) {
      const inner = mergeJson(isObject(b) ? b : {}, o, t, [...at, key])
      conflicts.push(...inner.conflicts)
      merged = inner.value
    } else if (isDeepStrictEqual(o, t) || isDeepStrictEqual(b, t)) merged = o
    else if (isDeepStrictEqual(b, o)) merged = t
    else conflicts.push([...at, key].join('.'))
    if (merged !== undefined) value[key] = merged
  }
  return { value, conflicts }
}

// Runs inside a worktree with a conflicted merge. Settles what needs no
// judgement and returns the files that do.
export function resolveMechanical(cwd) {
  const git = (...args) => run('git', args, cwd)
  const files = git('diff', '--name-only', '--diff-filter=U')
    .split('\n')
    .filter(Boolean)
  const resolved = []
  const remaining = []
  for (const file of files) {
    if (file === INDEX) {
      // Generated: any valid version will do until `pnpm req:build`.
      git('checkout', '--theirs', '--', file)
    } else if (LOCALE.test(file)) {
      const stage = (n) => {
        const r = spawnSync('git', ['show', `:${n}:${file}`], {
          cwd,
          encoding: 'utf8',
        })
        return r.status === 0 ? JSON.parse(r.stdout) : {}
      }
      const { value, conflicts } = mergeJson(stage(1), stage(2), stage(3))
      if (conflicts.length > 0) {
        remaining.push({ file, keys: conflicts })
        continue
      }
      fs.writeFileSync(
        path.join(cwd, file),
        `${JSON.stringify(value, null, 2)}\n`,
      )
    } else {
      remaining.push({ file })
      continue
    }
    git('add', '--', file)
    resolved.push(file)
  }
  return { resolved, remaining }
}

// State of one check on a commit. Runs that finished before `after` are old
// attempts from before a rerun. Anything but success counts as red: a skipped
// deploy did not deploy.
export function checkState(runs, after = '') {
  const latest = runs
    .filter((r) => !r.completed_at || r.completed_at >= after)
    .sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))[0]
  if (!latest || latest.status !== 'completed') return { state: 'pending' }
  return {
    state: latest.conclusion === 'success' ? 'green' : 'red',
    conclusion: latest.conclusion,
    url: latest.html_url,
  }
}

export const isQueueArg = (arg) => /^(\d\d|#\d+)$/.test(arg)

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (r.status !== 0)
    throw new Error(`${cmd} ${args[0]}: ${r.stderr || r.error?.message}`)
  return r.stdout
}

// `exec(cmd, args) -> stdout` throws on failure; injectable for tests.
export function readQueue(only, exec = run) {
  exec('git', ['fetch', '--quiet', 'origin'])
  try {
    exec('git', ['rev-parse', '--verify', '--quiet', 'origin/dev'])
  } catch {
    throw new MissingDev()
  }
  const fields =
    'number,title,url,headRefName,baseRefName,isDraft,isCrossRepository,author'
  const prs = JSON.parse(
    exec('gh', ['pr', 'list', '--limit', '200', '--json', fields]),
  )
  const { owner } = JSON.parse(exec('gh', ['repo', 'view', '--json', 'owner']))
  const stepFile = (ref, step) =>
    exec('git', ['ls-tree', '--name-only', ref, 'requirements/'])
      .split('\n')
      .find((f) => f.startsWith(`requirements/${step}-`))
  return buildQueue(prs, {
    owner: owner.login,
    only,
    onDev: (step) => Boolean(stepFile('origin/dev', step)),
    dependsOf: (pr) => {
      const step = stepOf(pr.headRefName)
      const ref = `origin/${pr.headRefName}`
      const file = step && stepFile(ref, step)
      if (!file) return []
      const text = exec('git', ['show', `${ref}:${file}`])
      return parseDepends(text.match(/^\*\*Depends on:\*\*(.*)$/m)?.[1] ?? '')
    },
    baseMerged: (branch) => {
      try {
        exec('git', [
          'merge-base',
          '--is-ancestor',
          `origin/${branch}`,
          'origin/dev',
        ])
        return true
      } catch {
        return false
      }
    },
  })
}

function main(only) {
  const bad = only.filter((a) => !isQueueArg(a))
  if (bad.length > 0) {
    console.error(`not a step number or #<pr>: ${bad.join(', ')}`)
    return 1
  }
  try {
    console.log(JSON.stringify(readQueue(only), null, 2))
  } catch (error) {
    if (!(error instanceof MissingDev)) throw error
    console.error(error.message)
    return 1
  }
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2))
