import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { cli, collect } from './status.mjs'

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

const sh = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
  return { ok: r.status === 0, out: r.stdout ?? '', err: r.stderr ?? '' }
}
const green = [
  { name: 'ci-passed', status: 'COMPLETED', conclusion: 'SUCCESS' },
]
const red = [
  { name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' },
  { name: 'ci-passed', status: 'COMPLETED', conclusion: 'FAILURE' },
]

// Real git with stand-ins for gh and hc. The watchdog's state file is in a
// temporary home.
function world(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'req-status-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const main = path.join(root, 'trip-board')
  const home = path.join(root, 'home')
  const git = (cwd, ...args) => {
    const r = sh('git', args, cwd)
    assert.ok(r.ok, `git ${args.join(' ')}: ${r.err}`)
    return r.out.trim()
  }
  sh('git', ['init', '--bare', '-b', 'main', 'remote.git'], root)
  sh('git', ['clone', 'remote.git', main], root)
  git(main, 'checkout', '-b', 'main')
  fs.writeFileSync(path.join(main, 'a.txt'), 'a\n')
  git(main, 'add', 'a.txt')
  git(main, 'commit', '-m', 'start')
  git(main, 'push', 'origin', 'main:main', 'main:dev')
  git(main, 'fetch', 'origin')

  const w = {
    ...{ root, main, home, calls: [], git },
    open: [],
    merged: [],
    terminals: [],
    state: null,
    broken: new Set(), // programs that fail: gh, hc
  }
  // A step worktree with one commit; `push` also puts it on dev (merged).
  w.step = (nn, { push = false, title = true } = {}) => {
    const branch = `step-${nn}-x`
    const dir = path.join(root, `trip-board-step-${nn}`)
    git(main, 'worktree', 'add', '--no-track', '-b', branch, dir, 'origin/dev')
    const file = title ? `requirements/${nn}-x.md` : 'work.txt'
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), `# Step ${nn} — Title ${nn}\n`)
    git(dir, 'add', '.')
    git(dir, 'commit', '-m', branch)
    if (push) git(dir, 'push', 'origin', 'HEAD:dev')
    return { dir, branch, tip: git(dir, 'rev-parse', 'HEAD') }
  }
  w.pr = (s, number, checks, extra = {}) =>
    w.open.push({
      ...{ number, title: `PR ${number}`, headRefName: s.branch },
      ...{ baseRefName: 'dev', isCrossRepository: false },
      statusCheckRollup: checks,
      ...extra,
    })
  const reply = (value) => ({ ok: true, out: JSON.stringify(value), err: '' })
  w.exec = (cmd, args, cwd) => {
    w.calls.push([cmd, ...args])
    if (w.broken.has(cmd))
      return { ok: false, out: '', err: 'boom', missing: cmd === 'gh' }
    if (cmd === 'gh') return reply(args.includes('open') ? w.open : w.merged)
    if (cmd === 'hc') return reply({ terminals: w.terminals })
    return sh(cmd, args, cwd)
  }
  w.writeState = (state) => {
    const file = path.join(
      home,
      '.local/state/trip-board-integrator/state.json',
    )
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ pid: 1, ...state }))
  }
  w.collect = () => collect({ cwd: main, exec: w.exec, env: {}, home })
  return w
}

// Eleven situations, each in its own worktree.
function fixture(t) {
  const w = world(t)
  const s = {}
  for (const nn of ['51', '52', '53', '54', '55', '56', '57', '58', '60'])
    s[nn] = w.step(nn, { title: nn !== '60' })
  s['59'] = w.step('59', { push: true })
  w.pr(s['51'], 151, green)
  w.pr(s['52'], 152, green)
  w.pr(s['53'], 153, red)
  w.pr(s['54'], 154, red)
  w.pr(s['56'], 156, green)
  w.pr(s['57'], 157, [{ name: 'build', status: 'IN_PROGRESS' }])
  w.pr(s['58'], 158, green, { baseRefName: s['57'].branch })
  w.merged.push({
    number: 159,
    headRefName: s['59'].branch,
    headRefOid: s['59'].tip,
    isCrossRepository: false,
  })
  w.terminals = [
    {
      address: 't1',
      cwd: s['51'].dir,
      state: 'live',
      status: 'blocked',
      name: 'w51',
    },
    {
      address: 't5',
      cwd: s['55'].dir,
      state: 'live',
      status: 'idle',
      name: 'w55',
    },
    {
      address: 't7',
      cwd: s['57'].dir,
      state: 'live',
      status: 'working',
      name: 'w57',
    },
    { address: 't9', cwd: s['59'].dir, state: 'live' },
  ]
  w.writeState({
    jobs: [
      { pr: 152, branch: s['52'].branch, phase: 'asking', note: 'which one?' },
      {
        pr: 154,
        branch: s['54'].branch,
        phase: 'solving',
        worker: 'solver-154',
      },
    ],
    candidate: { pr: 200, branch: 'rc-1', dev: 'abc', state: 'ready' },
    notices: [
      { key: 'a', title: 'dev is red', body: 'b', at: 'now' },
      { key: 'b', title: 'check 156', body: 'b', at: 'now', pr: 156 },
      { key: 'c', title: 'old news', body: 'b', at: 'now', pr: 159 },
    ],
  })
  return { w, s }
}

test('T-66-10 each reason for needing the user puts its row on top', (t) => {
  const { w } = fixture(t)
  const { rows } = w.collect()
  const top = rows.filter((r) => r.needs.length > 0)
  assert.deepEqual(rows.slice(0, top.length), top)
  assert.deepEqual(
    top.map((r) => [r.step, r.needs]),
    [
      ['51', ['agent w51 is blocked']],
      ['52', ['the watchdog asks: which one?']],
      ['53', ['CI is red and no worker is on it']],
      ['55', ['w55 is finished but its work is not pushed']],
      ['56', ['notice: check 156']],
    ],
  )
})

test('T-66-10 stacked and merged pull requests, no pull request, the candidate', (t) => {
  const { w } = fixture(t)
  const data = w.collect()
  const by = Object.fromEntries(data.rows.map((r) => [r.step, r]))
  assert.deepEqual(by['58'].pr, { number: 158, ci: 'green', base: 'step-57-x' })
  assert.equal(by['57'].pr.ci, 'pending')
  assert.equal(by['54'].pr.ci, 'red')
  assert.equal(by['54'].phase, 'solving')
  assert.equal(by['60'].pr, null)
  assert.equal(by['60'].title, 'x')
  assert.equal(by['60'].unpushed, 1)
  assert.equal(by['51'].title, 'Title 51')
  assert.equal(by['51'].worktree, 'trip-board-step-51')
  assert.deepEqual(by['57'].agents, [{ name: 'w57', status: 'working' }])
  // The merged step is not listed but counted for req:clean.
  assert.equal(by['59'], undefined)
  assert.equal(data.cleanable, 1)
  assert.equal(data.candidate.pr, 200)
  // A notice of dev needs the user too; one of a merged step does not.
  assert.deepEqual(
    data.notices.map((n) => n.key),
    ['a'],
  )
  const out = []
  assert.equal(
    cli([], {
      exec: w.exec,
      env: {},
      cwd: w.main,
      home: w.home,
      log: (x) => out.push(x),
    }),
    0,
  )
  assert.match(out[0], /#158 green on step-57-x/)
  assert.match(out[0], /Release candidate: #200 rc-1 \(ready\)/)
  assert.match(out[0], /1 merged worktrees can go: pnpm req:clean/)
})

test('T-80-02 open Dependabot pull requests are listed with age and CI result', (t) => {
  const { w } = fixture(t)
  const before = w.collect()
  assert.deepEqual(before.updates, [])
  const ago = (days) =>
    new Date(Date.now() - days * 86_400_000 - 60_000).toISOString()
  const bot = (number, days, checks) =>
    w.pr({ branch: `dependabot/npm-${number}` }, number, checks, {
      ...{ title: `Bump ${number}`, createdAt: ago(days) },
      author: { is_bot: true, login: 'app/dependabot' },
    })
  bot(171, 0, red)
  bot(170, 8, green)
  const data = w.collect()
  assert.deepEqual(data.updates, [
    { number: 170, title: 'Bump 170', days: 8, ci: 'green' },
    { number: 171, title: 'Bump 171', days: 0, ci: 'red' },
  ])
  // They are no steps: the rows stay as they were.
  assert.deepEqual(data.rows, before.rows)
  const out = []
  const log = (x) => out.push(x)
  cli([], { exec: w.exec, env: {}, cwd: w.main, home: w.home, log })
  assert.match(out[0], /^DEPENDABOT +TITLE +DAYS +CI$/m)
  assert.match(out[0], /^#170 +Bump 170 +8 +green$/m)
  assert.match(out[0], /^#171 +Bump 171 +0 +red$/m)
})

test('T-66-10 --json has the same rows', (t) => {
  const { w } = fixture(t)
  const out = []
  const code = cli(['--json'], {
    exec: w.exec,
    env: {},
    cwd: w.main,
    home: w.home,
    log: (x) => out.push(x),
  })
  assert.equal(code, 0)
  assert.deepEqual(JSON.parse(out[0]), JSON.parse(JSON.stringify(w.collect())))
})

test('T-66-10 without gh, hc or the state file the columns are ? and the exit code is 0', (t) => {
  const { w } = fixture(t)
  w.broken.add('gh')
  w.broken.add('hc')
  fs.rmSync(w.home, { recursive: true })
  const out = []
  const code = cli([], {
    exec: w.exec,
    env: {},
    cwd: w.main,
    home: w.home,
    log: (x) => out.push(x),
  })
  assert.equal(code, 0)
  const data = w.collect()
  assert.ok(data.rows.length > 0)
  for (const row of data.rows) {
    assert.equal(row.agents, '?')
    assert.equal(row.phase, '?')
    assert.equal(row.pr, '?')
  }
  assert.equal(data.cleanable, null)
  assert.equal(data.updates, null)
  assert.match(out[0], /\? GitHub: gh is not installed/)
  assert.match(out[0], /\? Herdr app: hc ls failed|\? Herdr app: hc/)
  assert.match(out[0], /\? watchdog: the watchdog has no state file yet/)
})

test('T-66-10 no command that writes is called', (t) => {
  const { w } = fixture(t)
  w.collect()
  const reads = new Set([
    'worktree list',
    'for-each-ref',
    '--no-optional-locks status',
    'rev-parse',
    'rev-list',
    'merge-base',
    'ls',
    'pr list',
  ])
  const word = ([cmd, ...args]) =>
    cmd === 'git' || cmd === 'gh' || cmd === 'hc'
      ? [cmd, [args[0], args[1]].join(' ').trim()]
      : [cmd, '']
  assert.ok(w.calls.length > 10)
  for (const call of w.calls) {
    const [cmd, what] = word(call)
    assert.ok(
      ['git', 'gh', 'hc'].includes(cmd) &&
        [...reads].some(
          (r) => what === r || what.startsWith(`${r} `) || what.startsWith(r),
        ),
      `unexpected call: ${call.join(' ')}`,
    )
    assert.ok(!call.includes('fetch') && !call.includes('--yes'))
  }
})

test('T-66-10 ask notices are ignored while the job is known, others show their date', (t) => {
  const { w } = fixture(t)
  const state = JSON.parse(
    fs.readFileSync(
      path.join(w.home, '.local/state/trip-board-integrator/state.json'),
      'utf8',
    ),
  )
  state.notices.push(
    {
      key: 'ask 151',
      title: 'old question',
      body: 'b',
      at: '2026-12-23T10:00:00Z',
      pr: 151,
    },
    { key: 'ask 152', title: 'same question', body: 'b', at: 'now', pr: 152 },
    { key: 'ask 156', title: 'old too', body: 'b', at: 'now', pr: 156 },
  )
  state.jobs.push({ pr: 151, branch: 'x', phase: 'queued' })
  state.notices.push({
    key: 'z',
    title: 'dev news',
    body: 'b',
    at: '2026-12-22T08:00:00Z',
  })
  w.writeState(state)
  const data = w.collect()
  const by = Object.fromEntries(data.rows.map((r) => [r.step, r]))
  assert.deepEqual(by['51'].needs, ['agent w51 is blocked'])
  assert.deepEqual(by['52'].needs, ['the watchdog asks: which one?'])
  // No job for 156: its ask notice is kept, as the job is not known.
  assert.ok(by['56'].needs.includes('notice: old too'))
  const out = []
  cli([], {
    exec: w.exec,
    env: {},
    cwd: w.main,
    home: w.home,
    log: (x) => out.push(x),
  })
  assert.match(out[0], /Notice \(2026-12-22\): dev news/)
})
