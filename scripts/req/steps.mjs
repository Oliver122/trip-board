// What req:status and req:clean share (step 66): open steps and tasks, their
// pull requests, the watchdog's state file and plain text tables. Read-only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AppError } from './app.mjs'

// The branches of steps and of tasks; the watchdog's own branches differ.
export const isWork = (branch) => /^(step-\d\d-|task-)/.test(branch ?? '')

// Without the numeric id, to name a task or an unnumbered branch.
const slugOf = (branch) => branch.replace(/^(step-\d\d|task)-/, '')

export const stateFile = (env = process.env, home = os.homedir()) =>
  path.join(
    env.XDG_STATE_HOME || path.join(home, '.local/state'),
    'trip-board-integrator/state.json',
  )

// The watchdog's state. Throws an AppError with one sentence for the user.
export function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'))
    return {
      ...state,
      ...{ jobs: state.jobs ?? [], notices: state.notices ?? [] },
    }
  } catch (error) {
    throw new AppError(
      error.code === 'ENOENT'
        ? 'the watchdog has no state file yet'
        : 'the watchdog state file cannot be read',
    )
  }
}

const gh = (exec, cwd, args) => {
  const r = exec('gh', ['pr', 'list', '--limit', '300', ...args], cwd)
  if (r.missing) throw new AppError('gh is not installed or not in PATH')
  try {
    if (!r.ok) throw new Error()
    return JSON.parse(r.out)
  } catch {
    throw new AppError(
      `gh pr list failed: ${r.err.trim().split('\n')[0] || 'no answer'}`,
    )
  }
}

// Open pull requests, with their checks (which makes the answer big).
export const openPrs = (exec, cwd) =>
  gh(exec, cwd, [
    ...['--state', 'open', '--json'],
    'number,title,headRefName,headRefOid,baseRefName,isDraft,isCrossRepository,statusCheckRollup,author,createdAt',
  ])

// Merged pull requests, without checks.
export const mergedPrs = (exec, cwd) =>
  gh(exec, cwd, [
    ...['--state', 'merged', '--json'],
    'number,title,headRefName,headRefOid,baseRefName,isCrossRepository,mergedAt',
  ])

// The result of the check `ci-passed`: green, red or pending; none without
// any check.
export function ciOf(pr) {
  const checks = pr.statusCheckRollup ?? []
  if (checks.length === 0) return 'none'
  const check = checks.find((c) => (c.name ?? c.context) === 'ci-passed')
  if (!check) return 'pending'
  const state = check.conclusion ?? check.state
  if (check.status && check.status !== 'COMPLETED') return 'pending'
  if (state === 'SUCCESS') return 'green'
  return !state || state === 'PENDING' ? 'pending' : 'red'
}

// Dependabot's open pull requests, which no step owns and the merge queue
// leaves out (step 80): a person merges them.
export const updatesOf = (open, now) =>
  open
    .filter((pr) => pr.author?.login === 'app/dependabot')
    .sort((a, b) => a.number - b.number)
    .map((pr) => ({
      number: pr.number,
      title: pr.title,
      days: Math.floor((now - Date.parse(pr.createdAt)) / 86_400_000),
      ci: ciOf(pr),
    }))

// The changes git sees in a folder: tracked files that differ, and untracked
// files that are not ignored. Throws when git cannot say.
export function changes(exec, dir) {
  const r = exec('git', ['--no-optional-locks', 'status', '--porcelain'], dir)
  if (!r.ok) throw new AppError(`git status in ${dir} failed`)
  const lines = r.out.split('\n').filter(Boolean)
  return {
    untracked: lines.filter((l) => l.startsWith('??')),
    uncommitted: lines.filter((l) => !l.startsWith('??')),
  }
}

// Whether `tip` is part of origin/dev or origin/main. A ref that does not
// exist (dev before the switch-over) is no reason to fail: it does not count.
export function contained(exec, cwd, tip) {
  return ['origin/dev', 'origin/main'].some(
    (ref) => exec('git', ['merge-base', '--is-ancestor', tip, ref], cwd).ok,
  )
}

// Commits that are not on origin yet: against origin/<branch>, or against
// origin/dev when the branch was never pushed. null when git cannot say.
export function unpushed(exec, cwd, branch) {
  for (const base of [`origin/${branch}`, 'origin/dev', 'origin/main']) {
    const known = exec('git', ['rev-parse', '--verify', '--quiet', base], cwd)
    if (!known.ok) continue
    const r = exec('git', ['rev-list', '--count', `${base}..${branch}`], cwd)
    return r.ok ? Number(r.out.trim()) : null
  }
  return null
}

// First line of the step file in the folder, else the pull request's title,
// else the slug.
export function titleOf(dir, branch, prTitle) {
  const step = branch.match(/^step-(\d\d)-/)?.[1]
  try {
    const file = fs
      .readdirSync(path.join(dir, 'requirements'))
      .find((f) => step && f.startsWith(`${step}-`) && f.endsWith('.md'))
    const first = fs
      .readFileSync(path.join(dir, 'requirements', file), 'utf8')
      .split('\n', 1)[0]
    const title = first.replace(/^#\s*(Step \d+\s*[—–-]\s*)?/, '').trim()
    if (title) return title
  } catch {
    // No step file: fall through.
  }
  return prTitle || slugOf(branch)
}

export const sizeText = (kb) =>
  kb == null
    ? '?'
    : kb >= 1024 * 1024
      ? `${(kb / 1024 / 1024).toFixed(1)} GB`
      : `${Math.round(kb / 1024)} MB`

// Size of a folder in KiB, null when `du` fails.
export function diskKb(exec, dir) {
  const r = exec('du', ['-sk', dir])
  return r.ok ? Number(r.out.split(/\s/)[0]) : null
}

// Plain aligned text: one header line, then the rows.
export function table(headers, rows) {
  const cells = [headers, ...rows].map((row) => row.map((c) => String(c ?? '')))
  const width = headers.map((_, i) =>
    Math.max(...cells.map((r) => r[i].length)),
  )
  return cells
    .map((row) =>
      row
        .map((c, i) => c.padEnd(width[i]))
        .join('  ')
        .trimEnd(),
    )
    .join('\n')
}
