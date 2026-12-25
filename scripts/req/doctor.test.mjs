import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { CHECKS, cli, doctor } from './doctor.mjs'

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
const SECRET = 'supersecret-value-123'
const PASSWORD = 'pw-s3cr3t-456'
const SQL = 'create table a (id int);\n'
const HASH = createHash('sha256').update(SQL).digest('hex')

const sh = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
  return { ok: r.status === 0, out: r.stdout ?? '', err: r.stderr ?? '' }
}

// A real repository with a step worktree next to it, a .env with secrets in
// each, and stand-ins for every other program. `fails` names what breaks.
function world(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'req-doctor-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const main = path.join(root, 'trip-board')
  const step = path.join(root, 'trip-board-step-70')
  const home = path.join(root, 'home')
  fs.mkdirSync(path.join(main, 'apps/api/src/db'), { recursive: true })
  fs.mkdirSync(path.join(main, 'apps/api/drizzle'), { recursive: true })
  fs.mkdirSync(home)
  fs.writeFileSync(
    path.join(main, 'package.json'),
    JSON.stringify({
      packageManager: 'pnpm@10.15.1',
      engines: { node: '>=22' },
    }),
  )
  fs.writeFileSync(
    path.join(main, 'apps/api/src/db/migrate.ts'),
    "const MIGRATION_FILES = [\n  '0000_tables.sql',\n] as const\n",
  )
  fs.writeFileSync(path.join(main, 'apps/api/drizzle/0000_tables.sql'), SQL)
  sh('git', ['init', '-b', 'main', main], root)
  sh('git', ['add', '.'], main)
  sh('git', ['commit', '-m', 'start'], main)
  sh('git', ['worktree', 'add', '-b', 'step-70-x', step], main)
  const dotenv = (web, api, database, bucket) =>
    [
      `DATABASE_URL=postgres://tripboard:${PASSWORD}@localhost:5432/${database}`,
      `WEB_PORT=${web}`,
      `API_PORT=${api}`,
      `S3_BUCKET=${bucket}`,
      `DISCORD_CLIENT_SECRET=${SECRET}`,
    ].join('\n')
  fs.writeFileSync(
    path.join(main, '.env'),
    dotenv(5180, 4080, 'tripboard', 'tripboard'),
  )
  fs.writeFileSync(
    path.join(step, '.env'),
    dotenv(5270, 4270, 'tripboard_s70', 'tripboard-s70'),
  )

  const w = { root, main, step, home, fails: new Set(), dotenv }
  w.exec = (cmd, args, cwd) => {
    const sql = args.at(-1)
    const key =
      cmd === 'docker' && args[0] === 'version'
        ? 'docker'
        : cmd === 'docker' && sql === 'select 1'
          ? 'postgres'
          : cmd === 'docker' && sql.startsWith('select hash')
            ? 'database'
            : cmd === 'docker'
              ? 'minio'
              : cmd === 'git' && args[0] === 'diff'
                ? 'skills'
                : cmd === 'herdr-app'
                  ? 'window'
                  : cmd
    if (w.fails.has(key)) {
      const missing = w.fails.has(`${key}:missing`)
      // The error text carries the secrets, as a real driver's might.
      const err =
        key === 'skills' ? '' : `${key} broke: ${SECRET} ${PASSWORD}\nmore`
      return { ok: false, out: '', err, missing }
    }
    if (cmd === 'pnpm') return { ok: true, out: w.pnpm ?? '10.15.1\n', err: '' }
    if (cmd === 'hc' || cmd === 'herdr-app')
      return {
        ok: true,
        out: JSON.stringify({ terminals: [], spaces: [] }),
        err: '',
      }
    if (cmd === 'docker') {
      const hashes = w.hashes ?? [HASH]
      return {
        ok: true,
        out: sql.startsWith('select hash') ? hashes.join('\n') : '29.1\n',
        err: '',
      }
    }
    if (cmd === 'gh') return { ok: true, out: '', err: '' }
    if (cmd === 'git' && args[0] === 'diff')
      return { ok: true, out: '', err: '' }
    return sh(cmd, args, cwd)
  }
  w.run = (cwd = step, extra = {}) =>
    doctor({
      cwd,
      exec: w.exec,
      home,
      nodeVersion: 'v22.3.0',
      env: { HC_TERMINAL_ID: 't1' },
      ...extra,
    })
  w.level = (name, cwd, extra) => w.run(cwd, extra).find((r) => r.name === name)
  return w
}

// A process that the watchdog check takes for the integrator.
function fakeIntegrator(t, w) {
  const child = spawn(process.execPath, [
    '-e',
    'setTimeout(()=>{},30000)',
    'integrate.mjs',
  ])
  t.after(() => child.kill())
  const file = path.join(
    w.home,
    '.local/state/trip-board-integrator/state.json',
  )
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ pid: child.pid }))
}

test('T-66-12 with everything in order every check is ok and the exit code is 0', (t) => {
  const w = world(t)
  fakeIntegrator(t, w)
  const results = w.run()
  assert.equal(results.length, CHECKS.length)
  assert.deepEqual(
    results.filter((r) => r.level !== 'ok'),
    [],
  )
  const out = []
  const code = cli([], {
    exec: w.exec,
    env: { HC_TERMINAL_ID: 't1' },
    cwd: w.step,
    home: w.home,
    log: (x) => out.push(x),
  })
  assert.equal(code, 0)
})

const dirOf = (w, ...p) => path.join(w.home, ...p)
// name, level, what to change in the world, extra options of the run
const CASES = [
  ['Node', 'fail', null, { nodeVersion: 'v20.1.0' }],
  ['pnpm', 'fail', (w) => w.fails.add('pnpm').add('pnpm:missing')],
  ['pnpm', 'warn', (w) => (w.pnpm = '9.1.0\n')],
  ['hc', 'fail', (w) => w.fails.add('hc').add('hc:missing')],
  ['app window', 'warn', (w) => w.fails.add('window')],
  ['app terminal', 'fail', null, { env: {} }],
  ['gh', 'fail', (w) => w.fails.add('gh')],
  ['docker', 'fail', (w) => w.fails.add('docker')],
  ['Postgres', 'fail', (w) => w.fails.add('postgres')],
  ['MinIO', 'fail', (w) => w.fails.add('minio')],
  ['.env', 'fail', (w) => fs.rmSync(path.join(w.step, '.env'))],
  ['database', 'fail', (w) => (w.hashes = ['0'.repeat(64)])],
  ['database', 'fail', (w) => w.fails.add('database')],
  ['skills', 'warn', (w) => w.fails.add('skills')],
  [
    'old copies',
    'fail',
    (w) => {
      fs.mkdirSync(dirOf(w, '.claude/commands'), { recursive: true })
      fs.writeFileSync(dirOf(w, '.claude/commands/req-new.md'), 'x')
    },
  ],
  [
    'old copies',
    'fail',
    (w) =>
      fs.mkdirSync(dirOf(w, '.claude/skills/req-new'), { recursive: true }),
  ],
  [
    'skills',
    'warn',
    (w) => {
      fs.mkdirSync(path.join(w.step, '.claude/skills/req-new'), {
        recursive: true,
      })
      fs.writeFileSync(
        path.join(w.step, '.claude/skills/req-new/SKILL.md'),
        'x',
      )
    },
  ],
  ['watchdog', 'warn'],
]

for (const [name, level, setup, extra] of CASES) {
  test(`T-66-12 ${name} is ${level} when it breaks, with a fix line`, (t) => {
    const w = world(t)
    setup?.(w)
    const results = w.run(w.step, extra)
    const own = results.find((r) => r.name === name)
    assert.equal(own.level, level)
    assert.ok(own.fix?.length > 0, 'a fix line')
    // The others still ran, and no secret is in any of it.
    assert.equal(results.length, CHECKS.length)
    const json = JSON.stringify(results)
    assert.ok(!json.includes(SECRET) && !json.includes(PASSWORD))
  })
}

test('T-66-12 the exit code is 1 only with a fail', (t) => {
  const w = world(t)
  const code = (extra) =>
    cli([], {
      exec: w.exec,
      env: { HC_TERMINAL_ID: 't1' },
      cwd: w.step,
      home: w.home,
      log: () => {},
      ...extra,
    })
  // Only warnings: no watchdog, no window, outdated skills.
  w.fails.add('window')
  w.fails.add('skills')
  assert.equal(code(), 0)
  w.fails.add('gh')
  assert.equal(code(), 1)
})

test('T-66-12 two worktrees with the same port are named', (t) => {
  const w = world(t)
  fs.writeFileSync(
    path.join(w.step, '.env'),
    w.dotenv(5180, 4270, 'tripboard_s70', 'tripboard-s70'),
  )
  const r = w.level('ports and names', w.step)
  assert.equal(r.level, 'fail')
  assert.match(r.text, /web port 5180 is also used by trip-board\b/)
  assert.doesNotMatch(r.text, /API port|database|bucket/)
  // The same database and bucket too.
  fs.writeFileSync(
    path.join(w.step, '.env'),
    w.dotenv(5270, 4270, 'tripboard', 'tripboard'),
  )
  assert.match(
    w.level('ports and names', w.step).text,
    /database tripboard is also used by trip-board; bucket tripboard is also used by trip-board/,
  )
})

test('T-66-12 outside a step worktree nothing step-specific fails', (t) => {
  const w = world(t)
  fs.writeFileSync(
    path.join(w.main, '.env'),
    w.dotenv(5270, 4270, 'tripboard_s70', 'tripboard-s70'),
  )
  w.fails.add('database')
  fs.rmSync(path.join(w.main, '.env'))
  const levels = Object.fromEntries(w.run(w.main).map((r) => [r.name, r.level]))
  assert.equal(levels['.env'], 'warn')
  assert.equal(levels.database, 'warn')
  assert.equal(levels['ports and names'], 'ok')
})

test('T-66-12 the watchdog is ok when it runs', (t) => {
  const w = world(t)
  fakeIntegrator(t, w)
  assert.equal(w.level('watchdog').level, 'ok')
})

test('T-66-12 a sample secret in .env never appears in the output', (t) => {
  const w = world(t)
  for (const key of ['postgres', 'database', 'minio', 'gh', 'docker'])
    w.fails.add(key)
  for (const args of [[], ['--json']]) {
    const out = []
    const code = cli(args, {
      exec: w.exec,
      env: { HC_TERMINAL_ID: 't1' },
      cwd: w.step,
      home: w.home,
      log: (x) => out.push(x),
    })
    assert.equal(code, 1)
    assert.ok(out[0].length > 100)
    assert.ok(!out[0].includes(SECRET) && !out[0].includes(PASSWORD), out[0])
  }
  // The error line of psql is shown, with its values hidden.
  assert.match(
    w.level('database', w.step).text,
    /database tripboard_s70 cannot be read: database broke: \*\*\* \*\*\*/,
  )
})

test('T-66-12 a check that throws is a fail and the others still run', (t) => {
  const w = world(t)
  const checks = [
    [
      'broken',
      () => {
        throw new Error(`oops ${SECRET}`)
      },
    ],
    ['fine', () => ({ level: 'ok', text: 'fine' })],
  ]
  const results = w.run(w.step, { checks })
  assert.deepEqual(
    results.map((r) => r.level),
    ['fail', 'ok'],
  )
  assert.ok(!JSON.stringify(results).includes(SECRET))
})
