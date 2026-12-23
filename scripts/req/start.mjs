#!/usr/bin/env node
// Sets up a step (step 66): number, branch, worktree, packages, .env, database
// and a space in the desktop app. Every part is skipped when it is done, so
// `--step NN` finishes an interrupted setup.
//
//   pnpm req:start <slug> --title "<title>"   -> new step, JSON on stdout
//   pnpm req:start --step NN                  -> continue step NN
//
// Progress goes to stderr, stdout is only the JSON. Nothing is ever deleted.
import fs from 'node:fs'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { AppError, openSpace, pause, run, spaces } from './app.mjs'
import {
  databaseName,
  parseEnv,
  readEnv,
  stepDatabase,
  stepEnv,
  stepPorts,
} from './env.mjs'
import { mainCheckout, stepOf, worktrees } from './worktrees.mjs'

const LOCK_WAIT_MS = 60_000
const SEED_USER = '00000000-0000-0000-0000-000000000001'
// The caller's values must not win over the new .env in the children.
const OWN_KEYS = [
  ...['DATABASE_URL', 'WEB_PORT', 'API_PORT', 'WEB_ORIGIN'],
  'COMPOSE_PROJECT_NAME',
]
const KEEP_KEYS = ['PATH', 'HOME', 'USER', 'SHELL', 'TMPDIR', 'LANG']

// Its message is one sentence (or a few lines) for the user.
export class StartError extends Error {}

export function childEnv(env, file = {}) {
  const drop = new Set([...OWN_KEYS, ...Object.keys(file)])
  return Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        KEEP_KEYS.includes(key) || (!drop.has(key) && !key.startsWith('S3_')),
    ),
  )
}

// Values of a .env that must never show up in an error message.
function secretsOf(...files) {
  const out = []
  for (const file of files)
    for (const [key, value] of Object.entries(file)) {
      if (!/URL|SECRET|KEY|TOKEN|PASSWORD/i.test(key) || value.length < 6)
        continue
      out.push(value)
      try {
        const password = new URL(value).password
        if (password) out.push(decodeURIComponent(password))
      } catch {
        // not a URL
      }
    }
  return out
}

const redact = (text, secrets) =>
  secrets.reduce((t, secret) => t.split(secret).join('***'), text)

const pad = (n) => String(n).padStart(2, '0')

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

// An exclusive file with the pid in the common git directory. The pid of a
// dead process, or a file that stayed empty, is a stale lock.
function lock(file, { wait, now = Date.now }) {
  const end = now() + LOCK_WAIT_MS
  for (;;) {
    try {
      const fd = fs.openSync(file, 'wx')
      fs.writeSync(fd, String(process.pid))
      fs.closeSync(fd)
      return () => fs.rmSync(file, { force: true })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    try {
      const pid = Number(fs.readFileSync(file, 'utf8'))
      const empty = !pid && now() - fs.statSync(file).mtimeMs > 10_000
      if (empty || (pid && !alive(pid))) fs.rmSync(file, { force: true })
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    if (now() > end)
      throw new StartError(
        'another req:start has held its lock for 60 s: try again later',
      )
    wait(100)
  }
}

function git(exec, cwd, ...args) {
  const r = exec('git', args, cwd)
  if (!r.ok)
    throw new StartError(
      `git ${args[0]} failed: ${r.err.trim().split('\n')[0]}`,
    )
  return r.out.trim()
}

const numberOf = (file) => file.match(/(?:^|\/)(\d\d)-[^/]*\.md$/)?.[1]

// Highest step number of origin/dev, of every branch (name and step file) and
// of every worktree (step files that are not committed too).
export function highestStep(exec, main, trees) {
  const found = []
  const files = (ref) => {
    const r = exec(
      'git',
      ['ls-tree', '--name-only', ref, 'requirements/'],
      main,
    )
    return r.ok ? r.out.split('\n').map(numberOf) : []
  }
  if (!exec('git', ['rev-parse', '--verify', '-q', 'origin/dev'], main).ok)
    throw new StartError(
      'origin/dev not found: create dev (README, Switch-over) and git fetch',
    )
  found.push(...files('origin/dev'))
  const refs = git(
    exec,
    main,
    ...['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'],
  )
  for (const ref of refs.split('\n').filter(Boolean)) {
    const name = ref.replace(/^refs\/(heads|remotes\/[^/]+)\//, '')
    if (name === 'HEAD' || !stepOf(name)) continue
    found.push(stepOf(name), ...files(ref))
  }
  for (const tree of trees) {
    found.push(stepOf(tree.branch))
    try {
      const dir = path.join(tree.dir, 'requirements')
      found.push(...fs.readdirSync(dir).map(numberOf))
    } catch {
      // no step files in that folder
    }
  }
  return Math.max(0, ...found.filter(Boolean).map(Number))
}

function titleOf(dir, step) {
  try {
    const name = fs
      .readdirSync(path.join(dir, 'requirements'))
      .find((file) => file.startsWith(`${step}-`))
    const first = fs
      .readFileSync(path.join(dir, 'requirements', name), 'utf8')
      .split('\n')[0]
    return first.replace(/^#\s*(Step\s+\d+\s*[—–-]\s*)?/, '').trim() || null
  } catch {
    return null
  }
}

// Options: {slug, title, step, cwd}. Returns the result object for stdout and
// a `warnings` list. Throws a StartError.
export function startStep(
  { slug, title, step: given, cwd = process.cwd() },
  {
    exec = run,
    log = () => {},
    env = process.env,
    wait = pause,
    now = Date.now,
  } = {},
) {
  const main = mainCheckout(cwd, exec)
  const warnings = []
  let step = given
  let branch
  let dir

  const mainEnvFile = path.join(main, '.env')
  const checkMainEnv = () => {
    let text
    try {
      text = fs.readFileSync(mainEnvFile, 'utf8')
    } catch {
      throw new StartError('the main checkout has no .env: create it first')
    }
    if (!parseEnv(text).DATABASE_URL)
      throw new StartError('the .env of the main checkout has no DATABASE_URL')
    try {
      stepEnv(text, '00')
    } catch (error) {
      throw new StartError(error.message)
    }
    return text
  }

  const failure = (part, r, secrets) => {
    const text = r.missing
      ? 'the program is not installed'
      : redact(`${r.err}\n${r.out}`.trim(), secrets)
    const lines = text.split('\n').filter(Boolean).slice(-5)
    const again = step ? `pnpm req:start --step ${step}` : 'pnpm req:start'
    return new StartError(
      [`the part "${part}" failed:`, ...lines.map((l) => `  ${l}`)]
        .concat(`Fix it and run: ${again}`)
        .join('\n'),
    )
  }

  if (step) {
    const tree = worktrees(main, exec).find((t) => stepOf(t.branch) === step)
    if (!tree) throw new StartError(`no worktree has a branch of step ${step}`)
    ;({ branch, dir } = tree)
    title ??= titleOf(dir, step)
    if (!fs.existsSync(path.join(dir, '.env'))) checkMainEnv()
  } else {
    if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
      throw new StartError(
        'give a slug of a-z, 0-9 and single dashes, for example: pnpm req:start my-slug --title "My title"',
      )
    if (!title?.trim())
      throw new StartError('--title is required for a new step')
    checkMainEnv()
    log('fetch')
    const fetched = exec('git', ['fetch', 'origin'], main)
    if (!fetched.ok) throw failure('fetch', fetched, [])
    const common = git(
      exec,
      main,
      ...['rev-parse', '--path-format=absolute', '--git-common-dir'],
    )
    const release = lock(path.join(common, 'req-start.lock'), { wait, now })
    try {
      const next = highestStep(exec, main, worktrees(main, exec)) + 1
      if (next > 99) throw new StartError('all step numbers up to 99 are used')
      step = pad(next)
      branch = `step-${step}-${slug}`
      dir = path.join(path.dirname(main), `${path.basename(main)}-step-${step}`)
      log(`worktree ${dir}`)
      const made = exec(
        'git',
        ['worktree', 'add', '--no-track', '-b', branch, dir, 'origin/dev'],
        main,
      )
      if (!made.ok) throw failure('worktree', made, [])
    } finally {
      release()
    }
  }

  const database = stepDatabase(step)
  const envFile = path.join(dir, '.env')
  const psql = (db, sql) =>
    exec(
      'docker',
      [
        ...['compose', '-p', 'trip-board', 'exec', '-T', 'postgres'],
        ...['psql', '-U', 'tripboard', '-d', db, '-tA', '-c', sql],
      ],
      main,
    )
  const pnpm = (...args) => {
    const file = readEnv(dir)
    const r = exec('pnpm', args, dir, { env: childEnv(env, file) })
    return [r, secretsOf(file, readEnv(main))]
  }
  const parts = [
    [
      'install',
      () => !fs.existsSync(path.join(dir, 'node_modules/.modules.yaml')),
      () => pnpm('install', '--frozen-lockfile'),
    ],
    [
      'env',
      () => !fs.existsSync(envFile),
      () => {
        const text = stepEnv(checkMainEnv(), step)
        fs.writeFileSync(envFile, text, { flag: 'wx', mode: 0o600 })
        return [{ ok: true }, []]
      },
    ],
    [
      'database',
      () => true,
      () => {
        const secrets = secretsOf(readEnv(main))
        const asked = psql(
          'postgres',
          `SELECT 1 FROM pg_database WHERE datname = '${database}'`,
        )
        if (!asked.ok) return [asked, secrets]
        if (asked.out.trim() === '1') return [{ ok: true, skipped: true }, []]
        return [psql('postgres', `CREATE DATABASE ${database}`), secrets]
      },
    ],
    ['migrate', () => true, () => pnpm('db:migrate')],
    [
      'seed',
      () => true,
      () => {
        const asked = psql(
          database,
          `SELECT count(*) FROM users WHERE id = '${SEED_USER}'`,
        )
        if (!asked.ok) return [asked, secretsOf(readEnv(main))]
        if (asked.out.trim() !== '0') return [{ ok: true, skipped: true }, []]
        return pnpm('db:seed')
      },
    ],
  ]
  for (const [name, needed, work] of parts) {
    if (!needed()) {
      log(`${name}: done before`)
      continue
    }
    log(name)
    let done
    try {
      done = work()
    } catch (error) {
      if (error.code === 'EEXIST') continue
      throw error
    }
    if (done[0].skipped) log(`${name}: done before`)
    else if (!done[0].ok) throw failure(name, done[0], done[1])
  }

  let space = null
  try {
    const name = title ? `step ${step} ${title}` : `step ${step}`
    log(`space ${name}`)
    space =
      spaces(exec).find((s) => s.folder === dir)?.id ??
      openSpace({ name, folder: dir }, exec)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    warnings.push(`no space was opened: ${error.message}`)
  }

  const file = readEnv(dir)
  const own = stepPorts(step)
  return {
    result: {
      step,
      branch,
      dir,
      space,
      database: databaseName(file.DATABASE_URL) || database,
      webPort: Number(file.WEB_PORT || own.web),
      apiPort: Number(file.API_PORT || own.api),
    },
    warnings,
  }
}

export function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s)
    if (flag === '--title' || flag === '--step') {
      const value = inline ?? argv[++i]
      if (value === undefined) throw new StartError(`${flag} needs a value`)
      opts[flag.slice(2)] = value
    } else if (flag.startsWith('--')) {
      throw new StartError(`unknown option ${flag}`)
    } else if (opts.slug === undefined) opts.slug = argv[i]
    else throw new StartError(`unexpected argument ${argv[i]}`)
  }
  if (opts.step !== undefined) {
    if (!/^\d\d$/.test(opts.step))
      throw new StartError('--step takes two digits, for example 66')
    if (opts.slug !== undefined)
      throw new StartError('give a slug or --step, not both')
  }
  return opts
}

export function main(argv, deps = {}) {
  const err = deps.err ?? ((line) => console.error(line))
  const out = deps.out ?? ((line) => console.log(line))
  try {
    const { result, warnings } = startStep(
      { ...parseArgs(argv), cwd: deps.cwd },
      { log: (line) => err(`req:start: ${line}`), ...deps },
    )
    for (const warning of warnings) err(`warning: ${warning}`)
    out(JSON.stringify(result, null, 2))
    return 0
  } catch (error) {
    if (!(error instanceof StartError || error instanceof AppError)) throw error
    err(error.message)
    return 1
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2))
