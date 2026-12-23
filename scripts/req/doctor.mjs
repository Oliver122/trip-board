#!/usr/bin/env node
// Checks that this machine and this checkout are ready for the req skills
// (step 66). Fixes nothing and prints no secret: from a .env only a port, a
// database name and a bucket name are ever shown.
//
//   pnpm req:doctor           -> one line per check: ok, warn or fail
//   pnpm req:doctor --json    -> the same as JSON
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { run, spaces } from './app.mjs'
import { databaseName, ports, readEnv } from './env.mjs'
import { isRunning } from './integrate.mjs'
import { stateFile, table } from './steps.mjs'
import { stepOf, worktrees } from './worktrees.mjs'

const COMPOSE = ['compose', '-p', 'trip-board', 'exec', '-T']
const MC =
  'MC_HOST_t="http://$MINIO_ROOT_USER:$MINIO_ROOT_PASSWORD@127.0.0.1:9000" mc'
const ok = (text) => ({ level: 'ok', text })
const warn = (text, fix) => ({ level: 'warn', text, fix })
const fail = (text, fix) => ({ level: 'fail', text, fix })
const major = (version) => Number(String(version).match(/\d+/)?.[0])

// The first line of an error with every value of the .env removed, also the
// user and password inside a URL.
function redact(text, ctx) {
  const secrets = Object.values(ctx.env_file ?? {}).flatMap((v) => {
    try {
      const url = new URL(v)
      return [v, url.username, decodeURIComponent(url.password), url.password]
    } catch {
      return [v]
    }
  })
  let out = (text ?? '').trim().split('\n')[0]
  for (const v of secrets.sort((x, y) => y.length - x.length))
    if (v.length >= 3) out = out.replaceAll(v, '***')
  return out
}

const package_ = (ctx) =>
  JSON.parse(fs.readFileSync(path.join(ctx.dir, 'package.json'), 'utf8'))

export const node = (ctx) => {
  const need = major(package_(ctx).engines?.node)
  const have = major(ctx.nodeVersion)
  return have >= need
    ? ok(`Node ${ctx.nodeVersion}`)
    : fail(
        `Node ${ctx.nodeVersion}, need ${need} or newer`,
        `install Node ${need}`,
      )
}

export const pnpm = (ctx) => {
  const r = ctx.exec('pnpm', ['--version'], ctx.dir)
  if (!r.ok)
    return fail('pnpm is missing', 'run corepack enable, then try again')
  const want = package_(ctx).packageManager?.match(/pnpm@(\d+)/)?.[1]
  return want && major(r.out) !== Number(want)
    ? warn(
        `pnpm ${r.out.trim()}, the repository uses ${want}`,
        'run corepack enable',
      )
    : ok(`pnpm ${r.out.trim()}`)
}

export const hc = (ctx) => {
  const r = ctx.exec('hc', ['ls', '--json'], ctx.dir)
  return r.ok
    ? ok('hc answers')
    : fail(
        r.missing ? 'hc is not installed' : 'hc does not answer',
        'install the Herdr desktop app and start it',
      )
}

export const window = (ctx) => {
  try {
    spaces(ctx.exec)
    return ok('the app window is open')
  } catch {
    return warn(
      'the app window is not open',
      'open the Herdr desktop app: spaces cannot be made without it',
    )
  }
}

export const terminal = (ctx) =>
  ctx.env.HC_TERMINAL_ID
    ? ok(`terminal ${ctx.env.HC_TERMINAL_ID}`)
    : fail(
        'not in a terminal of the Herdr desktop app',
        'run this in a tab of the app: agents start in its spaces',
      )

export const github = (ctx) => {
  const r = ctx.exec('gh', ['auth', 'status'], ctx.dir)
  return r.ok
    ? ok('gh is logged in')
    : fail(
        r.missing ? 'gh is not installed' : 'gh is not logged in',
        r.missing ? 'install the GitHub CLI' : 'run gh auth login',
      )
}

const docker = (ctx, args) => ctx.exec('docker', args, ctx.main)

export const dockerUp = (ctx) => {
  const r = docker(ctx, ['version', '--format', '{{.Server.Version}}'])
  return r.ok
    ? ok(`docker ${r.out.trim()}`)
    : fail(
        r.missing ? 'docker is not installed' : 'docker does not answer',
        'start docker',
      )
}

export const postgres = (ctx) => {
  const args = [...COMPOSE, 'postgres', 'psql', '-U', 'tripboard'].concat([
    ...['-d', 'postgres', '-Atc', 'select 1'],
  ])
  return docker(ctx, args).ok
    ? ok('Postgres answers')
    : fail(
        'Postgres does not answer',
        'run docker compose -p trip-board up -d postgres',
      )
}

export const minio = (ctx) =>
  docker(ctx, [...COMPOSE, 'minio', 'sh', '-c', `${MC} ls t`]).ok
    ? ok('MinIO answers')
    : fail(
        'MinIO does not answer',
        'run docker compose -p trip-board up -d minio',
      )

// Where a missing value matters: in a step worktree.
const severity = (ctx) => (ctx.step ? fail : warn)

export const envFile = (ctx) =>
  fs.existsSync(path.join(ctx.dir, '.env'))
    ? ok('.env is there')
    : severity(ctx)(
        '.env is missing',
        'run pnpm req:start --step NN, or copy .env from the main checkout',
      )

// Port, database and bucket of a .env: what is shown of it, nothing else.
function claims(dir) {
  const file = readEnv(dir)
  const { web, api } = ports({}, file)
  return {
    'web port': web,
    'API port': api,
    database: databaseName(file.DATABASE_URL ?? '') || null,
    bucket: file.S3_BUCKET || null,
  }
}

export const unique = (ctx) => {
  const mine = claims(ctx.dir)
  const clashes = []
  for (const wt of ctx.worktrees) {
    if (wt.dir === ctx.dir) continue
    const other = claims(wt.dir)
    for (const [what, value] of Object.entries(mine))
      if (value !== null && other[what] === value)
        clashes.push(
          `${what} ${value} is also used by ${path.basename(wt.dir)}`,
        )
  }
  return clashes.length === 0
    ? ok('port, database and bucket are only used here')
    : severity(ctx)(
        clashes.join('; '),
        'change the value in .env, or remove the other worktree',
      )
}

// The files the API applies, in the order migrate.ts names them.
function migrationFiles(dir) {
  const code = fs.readFileSync(
    path.join(dir, 'apps/api/src/db/migrate.ts'),
    'utf8',
  )
  return [...code.matchAll(/'(\d{4}_[\w-]+\.sql)'/g)].map((m) => m[1])
}

export const migrated = (ctx) => {
  const url = readEnv(ctx.dir).DATABASE_URL
  const name = (url && databaseName(url)) || 'tripboard'
  const fix = ctx.step
    ? `run pnpm req:start --step ${ctx.step}`
    : 'run pnpm db:migrate'
  if (!/^[\w-]+$/.test(name))
    return fail('the database name in .env is not usable', 'check DATABASE_URL')
  const args = [...COMPOSE, 'postgres', 'psql', '-U', 'tripboard', '-d', name]
  const r = docker(ctx, [
    ...args,
    ...['-Atc', 'select hash from drizzle.__drizzle_migrations'],
  ])
  if (!r.ok)
    return severity(ctx)(
      `database ${name} cannot be read: ${redact(r.err, ctx)}`,
      fix,
    )
  const applied = new Set(r.out.split('\n'))
  const files = migrationFiles(ctx.dir)
  const missing = files.filter((file) => {
    const sql = fs.readFileSync(path.join(ctx.dir, 'apps/api/drizzle', file))
    return !applied.has(createHash('sha256').update(sql).digest('hex'))
  })
  return missing.length === 0
    ? ok(`database ${name} has all ${files.length} migrations`)
    : severity(ctx)(
        `database ${name} lacks ${missing.length} of ${files.length} migrations`,
        fix,
      )
}

export const skills = (ctx) => {
  const r = ctx.exec(
    'git',
    ['diff', '--quiet', 'origin/dev', '--', '.claude/skills'],
    ctx.dir,
  )
  // 1 means a difference; anything else (no origin/dev) is no answer.
  // `git diff` does not see untracked files.
  const extra = ctx.exec(
    'git',
    ['ls-files', '--others', '--exclude-standard', '--', '.claude/skills'],
    ctx.dir,
  )
  if (r.ok && extra.ok && !extra.out.trim())
    return ok('the skills are the same as on origin/dev')
  return warn(
    (r.err || r.missing) && !r.ok
      ? 'the skills cannot be compared with origin/dev'
      : 'the skills differ from origin/dev',
    'merge origin/dev into this branch',
  )
}

export const strays = (ctx) => {
  const found = ['commands', 'skills'].flatMap((folder) => {
    try {
      return fs
        .readdirSync(path.join(ctx.home, '.claude', folder))
        .filter((f) => f.startsWith('req-'))
        .map((f) => `~/.claude/${folder}/${f}`)
    } catch {
      return []
    }
  })
  return found.length === 0
    ? ok('no req-* copies in ~/.claude')
    : fail(
        `copies win over the repository: ${found.join(', ')}`,
        'move them to a backup folder outside ~/.claude',
      )
}

export const watchdog = (ctx) =>
  isRunning(stateFile(ctx.env, ctx.home))
    ? ok('the watchdog is running')
    : warn(
        'the watchdog is not running',
        'run pnpm req:integrate in a tab of the app',
      )

export const CHECKS = [
  ...[
    ['Node', node],
    ['pnpm', pnpm],
    ['hc', hc],
    ['app window', window],
  ],
  ...[
    ['app terminal', terminal],
    ['gh', github],
    ['docker', dockerUp],
  ],
  ...[
    ['Postgres', postgres],
    ['MinIO', minio],
    ['.env', envFile],
  ],
  ...[
    ['ports and names', unique],
    ['database', migrated],
  ],
  ...[
    ['skills', skills],
    ['old copies', strays],
    ['watchdog', watchdog],
  ],
]

// Runs every check, also after one failed. `checks` is replaceable for tests.
export function doctor({
  cwd,
  exec = run,
  env = process.env,
  home = os.homedir(),
  nodeVersion = process.version,
  checks = CHECKS,
}) {
  const list = worktrees(cwd, exec)
  const here = list.find(
    (wt) => cwd === wt.dir || cwd.startsWith(wt.dir + path.sep),
  )
  const dir = here?.dir ?? list[0].dir
  const ctx = {
    ...{ exec, env, home, nodeVersion, dir, worktrees: list },
    main: list[0].dir,
    // Step-specific checks only fail in a step's worktree.
    step: here && !here.main ? stepOf(here.branch) : null,
    env_file: readEnv(dir),
  }
  return checks.map(([name, check]) => {
    try {
      return { name, ...check(ctx) }
    } catch (error) {
      return {
        ...{ name, level: 'fail' },
        text: `the check broke: ${redact(error.message, ctx)}`,
        fix: 'tell the maintainer of scripts/req/doctor.mjs',
      }
    }
  })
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
  let results
  try {
    results = doctor({ cwd, exec, env, home })
  } catch (error) {
    console.error(error.message)
    return 1
  }
  log(
    args.includes('--json')
      ? JSON.stringify(results, null, 2)
      : table(
          ['', 'CHECK', 'RESULT', 'FIX'],
          results.map((r) => [r.level, r.name, r.text, r.fix ?? '']),
        ),
  )
  return results.some((r) => r.level === 'fail') ? 1 : 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = cli(process.argv.slice(2))
