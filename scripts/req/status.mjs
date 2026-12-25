#!/usr/bin/env node
// Shows every open step and task and what needs the user (step 66), and the
// open Dependabot pull requests (step 80). Changes nothing, not even with
// `git fetch`: it shows what the last fetch left.
//
//   pnpm req:status           -> a table, rows that need you first
//   pnpm req:status --json    -> the same data as JSON
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError, run, terminals } from './app.mjs'
import { plan } from './clean.mjs'
import { isRunning } from './integrate.mjs'
import {
  changes,
  ciOf,
  contained,
  isWork,
  mergedPrs,
  openPrs,
  readState,
  stateFile,
  table,
  titleOf,
  unpushed,
  updatesOf,
} from './steps.mjs'
import { stepOf, terminalsIn, worktrees } from './worktrees.mjs'

const FINISHED = ['idle', 'done']
const attempt = (notes, what, fn) => {
  try {
    return fn()
  } catch (error) {
    notes.push(`${what}: ${error.message}`)
    return null
  }
}

// One row per open step or task; `null` marks what could not be read.
export function collect({
  cwd,
  exec = run,
  env = process.env,
  home = os.homedir(),
  now = Date.now(),
}) {
  const wts = worktrees(cwd, exec)
  const main = wts[0].dir
  const notes = []
  const open = attempt(notes, 'GitHub', () => openPrs(exec, main))
  const merged = attempt(notes, 'GitHub', () => mergedPrs(exec, main))
  const list = attempt(notes, 'Herdr app', () => terminals(exec))
  const file = stateFile(env, home)
  const state = attempt(notes, 'watchdog', () => readState(file))
  if (state && !isRunning(file)) notes.push('the watchdog is not running')
  const unique = new Set(notes)
  notes.splice(0, notes.length, ...unique)

  const refs = exec(
    'git',
    ['for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads'],
    main,
  )
  const branches = refs.out
    .split('\n')
    .map((l) => l.split(' '))
    .filter(([branch]) => isWork(branch))
  const rows = []
  for (const [branch, tip] of branches) {
    const wt = wts.find((w) => w.branch === branch)
    const dir = wt && !wt.prunable ? wt.dir : null
    const pr = open?.find(
      (p) => p.headRefName === branch && !p.isCrossRepository,
    )
    const done = merged?.find(
      (p) =>
        p.headRefName === branch &&
        !p.isCrossRepository &&
        p.headRefOid === tip,
    )
    const edits = dir ? attempt([], '', () => changes(exec, dir)) : null
    const agents = !list
      ? '?'
      : terminalsIn(dir ?? '/nowhere', list)
          .filter((t) => t.status)
          .map((t) => ({ name: t.name ?? t.address, status: t.status }))
    const known = Array.isArray(agents) ? agents : []
    const busy = known.some((a) => !FINISHED.includes(a.status))
    const dirty =
      (edits?.uncommitted.length ?? 0) + (edits?.untracked.length ?? 0)
    // Merged work is none of the user's business unless it is still in use.
    if (!pr && (done || contained(exec, main, tip)) && !dirty && !busy) continue

    const job = state?.jobs.find((j) => j.pr === pr?.number)
    const row = {
      ...{ step: stepOf(branch) ?? 'task', branch },
      title: titleOf(dir ?? '', branch, pr?.title ?? done?.title),
      worktree: dir ? path.basename(dir) : null,
      uncommitted: !dir ? null : edits ? dirty : '?',
      unpushed: unpushed(exec, dir ?? main, branch) ?? '?',
      agents,
      pr: pr
        ? { number: pr.number, ci: ciOf(pr), base: pr.baseRefName }
        : !merged || !open
          ? '?'
          : done
            ? { number: done.number, merged: true }
            : null,
      phase: state ? (job?.phase ?? null) : '?',
    }
    row.needs = needs(row, { job, state, open, pr })
    rows.push(row)
  }
  const wanted = (row) => (row.needs.length > 0 ? 0 : 1)
  rows.sort((a, b) => wanted(a) - wanted(b) || a.branch.localeCompare(b.branch))

  // What `req:clean` would remove, found by its own code and without fetch.
  let cleanable = null
  if (merged && list)
    cleanable =
      attempt(notes, 'req:clean', () =>
        plan({ cwd, exec, env, fetch: false, details: false, merged, list }),
      )?.remove.length ?? null
  return {
    rows,
    candidate: state?.candidate ?? null,
    notices: strayNotices(state, open, rows),
    updates: open && updatesOf(open, now),
    cleanable,
    notes,
  }
}

// Reasons why the user is needed, one sentence each.
function needs(row, { job, state, open, pr }) {
  const why = []
  const agents = Array.isArray(row.agents) ? row.agents : []
  for (const a of agents)
    if (a.status === 'blocked') why.push(`agent ${a.name} is blocked`)
  if (job?.phase === 'asking') why.push(`the watchdog asks: ${job.note ?? '?'}`)
  const stillOpen = (n) => open?.some((p) => p.number === n)
  for (const n of notices(state)) {
    const ofThis =
      (pr && n.pr === pr.number && stillOpen(n.pr)) ||
      (!n.pr && n.worker && agents.some((a) => a.name === n.worker))
    if (ofThis) why.push(`notice: ${n.title}`)
  }
  const working = agents.some((a) => a.status === 'working')
  if (row.pr?.ci === 'red' && !job?.worker && !working)
    why.push('CI is red and no worker is on it')
  const idle = agents.filter((a) => FINISHED.includes(a.status))
  if (idle.length > 0 && (row.uncommitted > 0 || row.unpushed > 0))
    why.push(`${idle[0].name} is finished but its work is not pushed`)
  return why
}

// Notices that still count. An "ask" notice is the question of a job: old
// once the job is no longer asking, and a duplicate of the phase while it is.
function notices(state) {
  return (state?.notices ?? []).filter((n) => {
    if (!n.key?.startsWith('ask ')) return true
    return !state.jobs.some((j) => j.pr === n.pr)
  })
}

// Notices of the candidate, of dev or main, or of an open pull request that is
// no step: those belong below the release candidate.
function strayNotices(state, open, rows) {
  if (!state || !open) return []
  const mine = new Set(rows.map((r) => r.pr?.number).filter(Boolean))
  return notices(state).filter((n) =>
    n.pr ? open.some((p) => p.number === n.pr) && !mine.has(n.pr) : !n.worker,
  )
}

const show = (v) => v ?? '-'

export function text(data) {
  const { rows, candidate, notices, updates, cleanable, notes } = data
  const out = []
  if (rows.length === 0) out.push('No open steps or tasks.')
  else
    out.push(
      table(
        [
          ...['STEP', 'TITLE', 'WORKTREE', 'CHANGED', 'UNPUSHED', 'AGENTS'],
          ...['PR', 'PHASE', 'NEEDS YOU'],
        ],
        rows.map((r) => [
          ...[r.step, r.title, show(r.worktree), show(r.uncommitted)],
          ...[
            show(r.unpushed),
            Array.isArray(r.agents)
              ? r.agents.map((a) => `${a.name}:${a.status}`).join(' ') || '-'
              : '?',
          ],
          ...[prText(r.pr), show(r.phase), r.needs.join('; ')],
        ]),
      ),
    )
  if (candidate)
    out.push(
      '',
      `Release candidate: #${candidate.pr} ${candidate.branch} (${candidate.state})`,
    )
  for (const n of notices)
    out.push(`Notice (${String(n.at).slice(0, 10)}): ${n.title}`)
  if (updates?.length > 0)
    out.push(
      '',
      table(
        ['DEPENDABOT', 'TITLE', 'DAYS', 'CI'],
        updates.map((u) => [`#${u.number}`, u.title, u.days, u.ci]),
      ),
    )
  if (cleanable !== null)
    out.push('', `${cleanable} merged worktrees can go: pnpm req:clean`)
  for (const note of notes) out.push(`? ${note}`)
  return out.join('\n')
}

function prText(pr) {
  if (pr === '?' || pr === null) return pr ?? '-'
  if (pr.merged) return `#${pr.number} merged`
  return `#${pr.number} ${pr.ci}${pr.base === 'dev' || pr.base === 'main' ? '' : ` on ${pr.base}`}`
}

export function cli(
  args,
  {
    exec = run,
    env = process.env,
    cwd = process.cwd(),
    home = os.homedir(),
    log = console.log,
  } = {},
) {
  const bad = args.find((a) => a !== '--json')
  if (bad) {
    console.error(`unknown option ${bad}: only --json exists`)
    return 1
  }
  try {
    const data = collect({ cwd, exec, env, home })
    log(args.includes('--json') ? JSON.stringify(data, null, 2) : text(data))
    return 0
  } catch (error) {
    if (!(error instanceof AppError) && !/^git /.test(error.message))
      throw error
    console.error(error.message)
    return 1
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = cli(process.argv.slice(2))
