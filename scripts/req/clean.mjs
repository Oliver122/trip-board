#!/usr/bin/env node
// Removes the worktrees of merged steps and tasks (step 66). Without --yes it
// only lists them. There is no option to override a reason for keeping one.
//
//   pnpm req:clean            -> what would be removed, and what is kept
//   pnpm req:clean --yes      -> removes it, one worktree after the other
//   pnpm req:clean --json     -> the same lists as JSON
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AppError,
  callerSpace,
  closeSpace,
  run,
  spaces,
  terminals,
} from './app.mjs'
import { databaseName, isStepBucket, readEnv, stepDatabase } from './env.mjs'
import {
  changes,
  contained,
  diskKb,
  isWork,
  mergedPrs,
  sizeText,
  table,
} from './steps.mjs'
import { stepOf, terminalsIn, worktrees } from './worktrees.mjs'

const COMPOSE = ['compose', '-p', 'trip-board', 'exec', '-T']
const MC =
  'MC_HOST_t="http://$MINIO_ROOT_USER:$MINIO_ROOT_PASSWORD@127.0.0.1:9000" mc'
const BUCKET = /^[a-z0-9][a-z0-9.-]*$/
const first = (r) => r.err.trim().split('\n')[0] || 'no answer'

// Postgres and MinIO run once in containers; a step only has its own
// database and buckets in them. Both throw an AppError when docker fails.
function psql(exec, main, sql) {
  const r = exec(
    'docker',
    [
      ...COMPOSE,
      'postgres',
      'psql',
      '-U',
      'tripboard',
      '-d',
      'postgres',
    ].concat(['-Atc', sql]),
    main,
  )
  if (!r.ok)
    throw new AppError(
      `Postgres: ${r.missing ? 'docker is missing' : first(r)}`,
    )
  return r.out
}

function minio(exec, main, command) {
  const r = exec(
    'docker',
    [...COMPOSE, 'minio', 'sh', '-c', `${MC} ${command}`],
    main,
  )
  if (!r.ok)
    throw new AppError(`MinIO: ${r.missing ? 'docker is missing' : first(r)}`)
  return r.out
}

// Names of all buckets; `mc ls --json` prints one object per line.
function bucketNames(exec, main) {
  return minio(exec, main, 'ls --json t')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line).key.replace(/\/$/, '')]
      } catch {
        return []
      }
    })
}

const databaseNames = (exec, main) =>
  new Set(psql(exec, main, 'select datname from pg_database').split('\n'))

// Why a worktree has to stay: [] when nothing speaks against removing it.
// `list` are the live terminals, `where` the caller's folder and space.
function keepReasons(entry, { exec, list, cwd, callerSpaceId }) {
  const reasons = []
  try {
    const { untracked, uncommitted } = changes(exec, entry.dir)
    if (uncommitted.length > 0) reasons.push('has uncommitted files')
    if (untracked.length > 0)
      reasons.push('has untracked files that git does not ignore')
  } catch {
    reasons.push('git cannot tell what changed in it')
  }
  if (!contained(exec, entry.dir, entry.tip))
    reasons.push('its branch tip is not in origin/dev or origin/main')
  const seen = new Set()
  const busy = (address, name, status, where = '') => {
    if (seen.has(address) || (status !== 'working' && status !== 'blocked'))
      return
    seen.add(address)
    reasons.push(`agent ${name ?? address}${where} is ${status}`)
  }
  for (const t of terminalsIn(entry.dir, list))
    busy(t.address, t.name, t.status)
  // Closing a space ends every terminal in it, wherever its folder is.
  for (const space of entry.spaces)
    for (const tab of space.tabs ?? [])
      for (const t of tab.terminals ?? [])
        busy(t.terminal, t.name, t.status, ' in its space')
  if (cwd === entry.dir || cwd.startsWith(entry.dir + path.sep))
    reasons.push('you are in this folder')
  if (callerSpaceId && entry.spaces.some((s) => s.id === callerSpaceId))
    reasons.push('your terminal is in its space')
  return reasons
}

// The facts about the world that the verdicts need: all of them from hc, the
// app and git, so the same function runs again right before a removal.
function look(exec, cwd, env, { list, full = true } = {}) {
  let spaceList = null
  let spaceError = null
  if (full)
    try {
      spaceList = spaces(exec)
    } catch (error) {
      spaceError = error.message
    }
  return {
    ...{ exec, cwd, spaceList, spaceError },
    list: list ?? terminals(exec),
    callerSpaceId: full ? callerSpace(exec, env) : null,
  }
}

// Lists what could go. `fetch`, `details` and the pull requests are off or
// given when req:status only counts. Throws an AppError when gh, git or hc
// fail: then nothing can be judged.
export function plan({
  cwd,
  exec = run,
  env = process.env,
  fetch = true,
  details = true,
  merged,
  list,
}) {
  const wts = worktrees(cwd, exec)
  const main = wts[0].dir
  if (fetch) {
    const r = exec('git', ['fetch', 'origin'], main)
    if (!r.ok) throw new AppError(`git fetch origin failed: ${first(r)}`)
  }
  const prs = merged ?? mergedPrs(exec, main)
  const world = look(exec, cwd, env, { list, full: details })
  const parent = path.dirname(main)
  const notes = []

  let databases = null
  let buckets = []
  let dockerError = null
  if (details) {
    try {
      databases = databaseNames(exec, main)
      buckets = bucketNames(exec, main)
    } catch (error) {
      dockerError = error.message
      notes.push(dockerError)
    }
    if (world.spaceError) notes.push(world.spaceError)
  }

  const candidates = wts.filter(
    (wt) =>
      !wt.main &&
      !wt.prunable &&
      isWork(wt.branch) &&
      path.dirname(wt.dir) === parent &&
      !/-integrator$|-pr-\d+$/.test(path.basename(wt.dir)) &&
      prs.some((p) => p.headRefName === wt.branch && !p.isCrossRepository),
  )
  const entries = candidates.map((wt) => {
    const step = stepOf(wt.branch)
    const entry = {
      ...{ dir: wt.dir, name: path.basename(wt.dir) },
      ...{ branch: wt.branch, tip: wt.head, step },
      spaces: (world.spaceList ?? []).filter((s) => s.folder === wt.dir),
      database:
        step && databases?.has(stepDatabase(step)) ? stepDatabase(step) : null,
      buckets: step ? buckets.filter((b) => isStepBucket(b, step)) : [],
      kb: details ? diskKb(exec, wt.dir) : null,
    }
    entry.reasons = keepReasons(entry, world)
    if (details && step && dockerError)
      entry.reasons.push('its database and buckets cannot be listed')
    if (details && world.spaceError)
      entry.reasons.push('the app window is closed, so its space is unknown')
    return entry
  })

  // A database that another worktree still uses stays.
  const going = new Set(entries.filter((e) => e.reasons.length === 0))
  for (const entry of going) {
    if (!entry.step) continue
    const user = wts.find(
      (wt) =>
        !entries.some((e) => e.dir === wt.dir && going.has(e)) &&
        (stepOf(wt.branch) === entry.step ||
          databaseOf(wt.dir) === stepDatabase(entry.step)),
    )
    if (user)
      entry.reasons.push(
        `${path.basename(user.dir)} uses step ${entry.step}'s database`,
      )
  }
  return {
    main,
    notes,
    remove: entries.filter((e) => e.reasons.length === 0),
    keep: entries.filter((e) => e.reasons.length > 0),
  }
}

// Removes one worktree. Returns {done: [...], failed?: sentence}; stops at the
// first part that fails and says what is left.
function removeOne(entry, { exec, main, cwd, env }) {
  const done = []
  const fail = (what, r) => ({
    done,
    failed: `${entry.name}: ${what} failed (${first(r)}); not done: ${entry.left.join(', ')}`,
  })
  // The reasons again: the world may have changed since the list.
  let now
  try {
    now = look(exec, cwd, env)
  } catch (error) {
    return { done, failed: `${entry.name}: ${error.message}` }
  }
  const spacesNow = (now.spaceList ?? []).filter((s) => s.folder === entry.dir)
  // The tip and branch as they are now, not as they were when listed.
  const head = exec('git', ['rev-parse', 'HEAD'], entry.dir)
  const branch = exec('git', ['symbolic-ref', '--short', 'HEAD'], entry.dir)
  if (!head.ok || !branch.ok)
    return { done, kept: ['git cannot read its branch'] }
  const reasons =
    branch.out.trim() === entry.branch
      ? keepReasons({ ...entry, tip: head.out.trim(), spaces: spacesNow }, now)
      : ['its branch changed since the list']
  if (reasons.length > 0 || !now.spaceList)
    return {
      done,
      kept: reasons.length > 0 ? reasons : ['the app window is closed'],
    }

  const parts = [
    ...spacesNow.map((s) => [
      `close space ${s.name}`,
      () => closeSpace(s.id, exec),
    ]),
    [
      'remove worktree',
      () => exec('git', ['worktree', 'remove', entry.dir], main),
    ],
  ]
  if (entry.step)
    parts.push(
      ['drop database', () => psqlStep(exec, main, entry.step)],
      ['delete buckets', () => bucketsStep(exec, main, entry.step)],
    )
  parts.push(['delete branch', () => deleteBranch(exec, main, entry)])
  entry.left = parts.map(([what]) => what)
  for (const [what, step] of parts) {
    entry.left.shift()
    try {
      const r = step()
      if (r && r.ok === false) return fail(what, r)
      done.push(what)
    } catch (error) {
      return fail(what, { err: error.message })
    }
  }
  return { done }
}

// Only a validated step number gets into a command.
function psqlStep(exec, main, step) {
  if (!/^\d\d$/.test(step)) throw new AppError(`"${step}" is no step number`)
  psql(
    exec,
    main,
    `drop database if exists "${stepDatabase(step)}" with (force)`,
  )
}

function bucketsStep(exec, main, step) {
  if (!/^\d\d$/.test(step)) throw new AppError(`"${step}" is no step number`)
  for (const name of bucketNames(exec, main)) {
    if (!isStepBucket(name, step) || !BUCKET.test(name)) continue
    minio(exec, main, `rb --force t/${name}`)
  }
}

// `git branch -d` only knows HEAD or the upstream. The branch is in origin/dev
// or origin/main, so that one becomes its upstream first: nothing is checked
// out, and the setting goes with the branch.
function deleteBranch(exec, main, entry) {
  const base = ['origin/dev', 'origin/main'].find(
    (ref) =>
      exec('git', ['merge-base', '--is-ancestor', entry.branch, ref], main).ok,
  )
  if (!base)
    throw new AppError('the branch is in neither origin/dev nor origin/main')
  const up = exec(
    'git',
    ['branch', `--set-upstream-to=${base}`, entry.branch],
    main,
  )
  if (!up.ok) return up
  return exec('git', ['branch', '-d', entry.branch], main)
}

// The database a worktree's .env names, null without a readable .env.
const databaseOf = (dir) => {
  try {
    return databaseName(readEnv(dir).DATABASE_URL ?? '')
  } catch {
    return null
  }
}

export function apply(found, { exec = run, cwd, env = process.env }) {
  const results = []
  for (const entry of found.remove) {
    const result = removeOne(entry, { exec, main: found.main, cwd, env })
    results.push({ name: entry.name, branch: entry.branch, ...result })
  }
  return results
}

function parseArgs(args) {
  const known = ['--yes', '--json']
  const bad = args.find((a) => !known.includes(a))
  if (bad)
    throw new AppError(`unknown option ${bad}: only --yes and --json exist`)
  return { yes: args.includes('--yes'), json: args.includes('--json') }
}

const view = (e) => ({
  ...{ worktree: e.name, branch: e.branch, step: e.step },
  ...{ database: e.database, buckets: e.buckets },
  ...{ spaces: e.spaces.map((s) => s.name), kb: e.kb },
})

export function cli(
  args,
  {
    exec = run,
    env = process.env,
    cwd = process.cwd(),
    log = console.log,
  } = {},
) {
  try {
    const { yes, json } = parseArgs(args)
    const found = plan({ cwd, exec, env })
    const results = yes ? apply(found, { exec, cwd, env }) : []
    const failed = results.filter((r) => r.failed)
    if (json) {
      log(
        JSON.stringify(
          {
            remove: found.remove.map(view),
            keep: found.keep.map((e) => ({ ...view(e), reasons: e.reasons })),
            results,
          },
          null,
          2,
        ),
      )
    } else {
      log(text(found, results, yes))
    }
    return failed.length > 0 ? 1 : 0
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    console.error(error.message)
    return 1
  }
}

function text(found, results, yes) {
  const out = []
  const free = found.remove.reduce((sum, e) => sum + (e.kb ?? 0), 0)
  if (found.remove.length === 0) out.push('Nothing to remove.')
  else {
    out.push(
      yes ? 'Removing:' : 'Would remove:',
      table(
        ['WORKTREE', 'BRANCH', 'DATABASE', 'BUCKETS', 'SPACE', 'SIZE'],
        found.remove.map((e) => [
          ...[e.name, e.branch, e.database ?? '-'],
          ...[e.buckets.join(', ') || '-'],
          ...[e.spaces.map((s) => s.name).join(', ') || '-', sizeText(e.kb)],
        ]),
      ),
    )
  }
  if (found.keep.length > 0)
    out.push(
      '',
      'Kept:',
      table(
        ['WORKTREE', 'BRANCH', 'REASON'],
        found.keep.map((e) => [e.name, e.branch, e.reasons.join('; ')]),
      ),
    )
  for (const note of found.notes) out.push('', note)
  for (const r of results) {
    if (r.kept) out.push(`kept ${r.name}: ${r.kept.join('; ')}`)
    else if (r.failed) out.push(`FAILED ${r.failed}`)
    else out.push(`removed ${r.name} (${r.done.join(', ')})`)
  }
  if (!yes && found.remove.length > 0)
    out.push(
      '',
      `pnpm req:clean --yes removes these and frees ${sizeText(free)}.`,
    )
  return out.join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = cli(process.argv.slice(2))
