import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'
import { run } from './app.mjs'
import { StartError, childEnv, main, startStep } from './start.mjs'

const SCRIPT = fileURLToPath(new URL('./start.mjs', import.meta.url))
const SECRET = 'SAMPLE-secret-value-4711'
const MAIN_ENV = [
  '# main settings',
  `DATABASE_URL=postgres://tripboard:${SECRET}@localhost:5432/tripboard`,
  'S3_ENDPOINT=http://localhost:9000',
  `S3_SECRET_KEY=${SECRET}-s3`,
  'WEB_ORIGIN=http://127.0.0.1:5180',
  '',
].join('\n')

// Without inherited GIT_* variables, so the fixture never touches this repo.
const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  ),
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.test',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.test',
}

// A real git remote (branches main and dev, step files 01 and 10 on dev) and a
// main checkout `trip-board` with a .env. `exec` runs git for real; pnpm,
// docker and herdr-app are stand-ins that record their calls.
function world(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'req-start-')),
  )
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const remote = path.join(root, 'remote.git')
  const repo = path.join(root, 'trip-board')
  const sh = (cmd, args, cwd = repo) => {
    const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
    return { ok: r.status === 0, out: r.stdout ?? '', err: r.stderr ?? '' }
  }
  const git = (...args) => {
    const r = sh('git', args)
    assert.ok(r.ok, `git ${args.join(' ')}: ${r.err}`)
    return r.out.trim()
  }
  sh('git', ['init', '--bare', '-b', 'main', remote], root)
  sh('git', ['clone', remote, repo], root)
  git('checkout', '-b', 'main')
  fs.mkdirSync(path.join(repo, 'requirements'))
  fs.writeFileSync(path.join(repo, 'requirements/01-first.md'), '# Step 01\n')
  fs.writeFileSync(
    path.join(repo, 'requirements/10-tenth.md'),
    '# Step 10 — The tenth\n',
  )
  git('add', '.')
  git('commit', '-m', 'start')
  git('push', 'origin', 'main')
  git('push', 'origin', 'main:dev')
  git('fetch', 'origin')
  fs.writeFileSync(path.join(repo, '.env'), MAIN_ENV)

  const w = {
    ...{ root, repo, sh, git, calls: [], databases: new Set() },
    seeded: false,
    installFails: 0,
    windowOpen: true,
    spaces: [],
  }
  w.exec = (cmd, args, cwd, options) => {
    if (cmd === 'git') return run(cmd, args, cwd, { env })
    w.calls.push({ cmd, args, cwd, options })
    const ok = (out = '') => ({ ok: true, out, err: '', missing: false })
    const bad = (err) => ({ ok: false, out: '', err, missing: false })
    if (cmd === 'pnpm' && args[0] === 'install') {
      if (w.installFails-- > 0) return bad(`ERR boom ${SECRET}-s3`)
      fs.mkdirSync(path.join(cwd, 'node_modules'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'node_modules/.modules.yaml'), '')
      return ok()
    }
    if (cmd === 'pnpm') {
      if (args[0] === 'db:seed') w.seeded = true
      return ok()
    }
    if (cmd === 'docker') {
      const sql = args.at(-1)
      const name = sql.match(/tripboard_s\d\d/)?.[0]
      if (sql.startsWith('SELECT 1 FROM pg_database'))
        return ok(w.databases.has(name) ? '1\n' : '')
      if (sql.startsWith('CREATE DATABASE')) {
        w.databases.add(name)
        return ok()
      }
      return ok(w.seeded ? '3\n' : '0\n')
    }
    if (cmd === 'herdr-app') {
      if (!w.windowOpen) return bad('no window is open')
      if (args[0] === 'ls') return ok(JSON.stringify({ spaces: w.spaces }))
      const { name, folder } = JSON.parse(args[2])
      w.spaces.push({ id: `sp${w.spaces.length + 1}`, name, folder, tabs: [] })
      return ok(JSON.stringify({ space: w.spaces.at(-1).id }))
    }
    throw new Error(`unexpected program ${cmd}`)
  }
  w.start = (options, deps = {}) =>
    startStep({ cwd: repo, ...options }, { exec: w.exec, ...deps })
  return w
}

test('T-66-06 the number skips one used by a remote branch and one by an uncommitted file', (t) => {
  const w = world(t)
  // 12 only on a remote branch, 13 only as an uncommitted file elsewhere.
  w.git('checkout', '-b', 'step-12-remote-only')
  w.git('push', 'origin', 'step-12-remote-only')
  w.git('checkout', 'main')
  w.git('branch', '-D', 'step-12-remote-only')
  const other = path.join(w.root, 'other')
  w.git('worktree', 'add', '-b', 'task-other', other, 'origin/dev')
  fs.writeFileSync(path.join(other, 'requirements/13-draft.md'), '# Step 13\n')

  const { result } = w.start({ slug: 'next-thing', title: 'Next thing' })
  assert.equal(result.step, '14')
  assert.equal(result.branch, 'step-14-next-thing')
  assert.equal(result.dir, path.join(w.root, 'trip-board-step-14'))
  assert.equal(result.database, 'tripboard_s14')
  assert.equal(result.webPort, 5214)
  assert.equal(result.apiPort, 4214)
})

test('T-66-06 the branch starts at origin/dev and has no upstream', (t) => {
  const w = world(t)
  w.git('commit', '--allow-empty', '-m', 'only on local main')
  const { result } = w.start({ slug: 'plain', title: 'Plain' })
  const tip = (ref) => w.git('rev-parse', ref)
  assert.equal(tip(result.branch), tip('origin/dev'))
  const upstream = w.sh('git', ['config', `branch.${result.branch}.remote`])
  assert.equal(upstream.ok, false)
  assert.equal(
    w.sh('git', ['rev-parse', `${result.branch}@{upstream}`]).ok,
    false,
  )
})

test('T-66-06 the parts run in the new folder with the right commands', (t) => {
  const w = world(t)
  const { result } = w.start(
    { slug: 'parts', title: 'The parts' },
    { env: { ...env, WEB_PORT: '9999', DATABASE_URL: 'x', S3_BUCKET: 'y' } },
  )
  const names = w.calls.map((c) => `${c.cmd} ${c.args[0]}`)
  assert.deepEqual(names, [
    'pnpm install',
    'docker compose',
    'docker compose',
    'pnpm db:migrate',
    'docker compose',
    'pnpm db:seed',
    'herdr-app ls',
    'herdr-app ls',
    'herdr-app do',
  ])
  const create = w.calls[2]
  assert.deepEqual(create.args, [
    ...['compose', '-p', 'trip-board', 'exec', '-T', 'postgres'],
    ...['psql', '-U', 'tripboard', '-d', 'postgres', '-tA', '-c'],
    'CREATE DATABASE tripboard_s11',
  ])
  assert.equal(create.cwd, w.repo)
  // The caller's own values must not win over the new .env.
  for (const call of w.calls.filter((c) => c.cmd === 'pnpm')) {
    assert.equal(call.cwd, result.dir)
    assert.equal(call.options.env.WEB_PORT, undefined)
    assert.equal(call.options.env.DATABASE_URL, undefined)
    assert.equal(call.options.env.S3_BUCKET, undefined)
    assert.ok(call.options.env.PATH)
  }
  const space = JSON.parse(w.calls.at(-1).args[2])
  assert.equal(space.name, 'step 11 The parts')
  assert.equal(space.folder, result.dir)
  assert.equal(result.space, 'sp1')
  const stat = fs.statSync(path.join(result.dir, '.env'))
  assert.equal(stat.mode & 0o777, 0o600)
})

test('T-66-06 after a failed install --step finishes without a second worktree', (t) => {
  const w = world(t)
  w.installFails = 1
  assert.throws(
    () => w.start({ slug: 'flaky', title: 'Flaky' }),
    (error) =>
      error instanceof StartError &&
      /part "install"/.test(error.message) &&
      /ERR boom/.test(error.message) &&
      !error.message.includes(SECRET),
  )
  const trees = () =>
    w.git('worktree', 'list', '--porcelain').match(/step-11-flaky/g)?.length
  assert.equal(trees(), 1)
  assert.equal(
    fs.existsSync(path.join(w.root, 'trip-board-step-11/.env')),
    false,
  )

  const before = w.calls.length
  const { result } = w.start({ step: '11' })
  assert.equal(result.step, '11')
  assert.equal(result.branch, 'step-11-flaky')
  assert.equal(trees(), 1)
  assert.equal(result.space, 'sp1')
  const after = w.calls.slice(before).map((c) => `${c.cmd} ${c.args[0]}`)
  assert.equal(after[0], 'pnpm install')
  assert.ok(fs.existsSync(path.join(result.dir, '.env')))
  // The failed run named the way to continue.
  assert.throws(() => {
    w.installFails = 1
    fs.rmSync(path.join(result.dir, 'node_modules'), { recursive: true })
    w.start({ step: '11' })
  }, /pnpm req:start --step 11/)
})

test('T-66-06 a second --step run repeats nothing that is done', (t) => {
  const w = world(t)
  w.start({ slug: 'once', title: 'Once' })
  const before = w.calls.length
  const { result } = w.start({ step: '11' })
  const names = w.calls.slice(before).map((c) => `${c.cmd} ${c.args.at(-1)}`)
  assert.ok(!names.some((n) => /install|CREATE|db:seed|space\.new/.test(n)))
  assert.equal(result.space, 'sp1')
  assert.equal(w.spaces.length, 1)
})

test('T-66-06 a closed window gives space: null, a warning and exit 0', (t) => {
  const w = world(t)
  w.windowOpen = false
  const out = []
  const err = []
  const code = main(['closed', '--title', 'Closed window'], {
    cwd: w.repo,
    exec: w.exec,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  assert.equal(code, 0)
  assert.equal(JSON.parse(out.join('\n')).space, null)
  assert.ok(err.some((line) => line.startsWith('warning: no space')))
  assert.equal(out.length, 1)
})

test('T-66-06 a space of the folder is reused', (t) => {
  const w = world(t)
  const dir = path.join(w.root, 'trip-board-step-11')
  w.spaces.push({ id: 'old', name: 'x', folder: dir, tabs: [] })
  assert.equal(w.start({ slug: 'reuse', title: 'Reuse' }).result.space, 'old')
  assert.equal(w.spaces.length, 1)
})

test('T-66-06 two parallel calls get different numbers', async (t) => {
  const w = world(t)
  const bin = path.join(w.root, 'bin')
  fs.mkdirSync(bin)
  const program = (name, body) => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, {
      mode: 0o755,
    })
  }
  program(
    'pnpm',
    'case "$1" in install) mkdir -p node_modules; : > node_modules/.modules.yaml;; esac',
  )
  program('docker', 'case "$*" in *"SELECT count"*) echo 3;; esac')
  program(
    'herdr-app',
    'if [ "$1" = ls ]; then echo \'{"spaces":[]}\'; else echo \'{"space":"sp"}\'; fi',
  )
  const call = (slug) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [SCRIPT, slug, '--title', slug], {
        cwd: w.repo,
        env: { ...env, PATH: `${bin}:${env.PATH}` },
      })
      let out = ''
      let err = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (err += d))
      child.on('close', (code) => resolve({ code, out, err }))
    })
  const runs = await Promise.all(['one', 'two', 'three'].map(call))
  for (const r of runs) assert.equal(r.code, 0, r.err)
  const steps = runs.map((r) => JSON.parse(r.out).step).sort()
  assert.deepEqual(steps, ['11', '12', '13'])
  assert.ok(!fs.existsSync(path.join(w.repo, '.git/req-start.lock')))
})

test('T-66-06 the lock of a dead process is taken over', (t) => {
  const w = world(t)
  fs.writeFileSync(path.join(w.repo, '.git/req-start.lock'), '2147483646')
  assert.equal(w.start({ slug: 'stale', title: 'Stale' }).result.step, '11')
})

test('T-66-07 a remote database refuses before anything is created', (t) => {
  const w = world(t)
  fs.writeFileSync(
    path.join(w.repo, '.env'),
    MAIN_ENV.replace('@localhost', '@db.example.org'),
  )
  assert.throws(
    () => w.start({ slug: 'remote', title: 'Remote' }),
    (error) =>
      error instanceof StartError &&
      /DATABASE_URL/.test(error.message) &&
      !error.message.includes(SECRET),
  )
  assert.equal(w.calls.length, 0)
  assert.equal(w.git('worktree', 'list').split('\n').length, 1)
  assert.equal(w.git('branch', '--list', 'step-*'), '')
})

test('T-66-07 an existing .env is never overwritten and no secret is printed', (t) => {
  const w = world(t)
  const dir = path.join(w.root, 'trip-board-step-11')
  w.installFails = 1
  assert.throws(() => w.start({ slug: 'keep', title: 'Keep' }))
  fs.writeFileSync(path.join(dir, '.env'), `MINE=${SECRET}\n`)
  const err = []
  const out = []
  const code = main(['--step', '11'], {
    cwd: w.repo,
    exec: w.exec,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  assert.equal(code, 0)
  assert.equal(
    fs.readFileSync(path.join(dir, '.env'), 'utf8'),
    `MINE=${SECRET}\n`,
  )
  assert.ok(!`${out.join('\n')}${err.join('\n')}`.includes(SECRET))
})

test('T-66-06 a new step needs --title, a bad slug and a missing step are one sentence', (t) => {
  const w = world(t)
  const err = []
  const deps = { cwd: w.repo, exec: w.exec, err: (l) => err.push(l) }
  assert.equal(main(['no-title'], deps), 1)
  assert.equal(main(['Bad Slug', '--title', 'x'], deps), 1)
  assert.equal(main(['--step', '77'], deps), 1)
  assert.equal(main(['--bogus'], deps), 1)
  assert.equal(err.length, 4)
  assert.ok(err.every((line) => !line.includes('\n') && !/\bat /.test(line)))
  assert.equal(w.calls.length, 0)
})

test('T-66-06 childEnv drops what would win over the new .env', () => {
  const kept = childEnv(
    {
      ...{ PATH: '/bin', HOME: '/h', WEB_PORT: '1', API_PORT: '2' },
      ...{ DATABASE_URL: 'x', S3_BUCKET: 'b', S3_KEY: 'k', OTHER: 'o' },
      ...{ NODE_ENV: 'test' },
    },
    { NODE_ENV: 'development' },
  )
  assert.deepEqual(kept, { PATH: '/bin', HOME: '/h', OTHER: 'o' })
})
