import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { apply, cli, plan } from './clean.mjs'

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

// Real git (a bare remote, the main checkout `trip-board` and worktrees next
// to it) with stand-ins for gh, hc, herdr-app, docker and du. Every call is
// written down in `calls`.
function world(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'req-clean-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const main = path.join(root, 'trip-board')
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
    ...{ root, main, git: (...a) => git(main, ...a), calls: [] },
    merged: [], // gh pr list rows
    terminals: [],
    spaces: [],
    databases: ['postgres', 'tripboard'],
    buckets: ['tripboard'],
    caller: null, // the space of the caller's terminal
    failing: () => false,
  }
  // A step worktree; with `push` its tip is merged into dev as well.
  w.step = (
    name,
    { push = true, pr = true, dir = `trip-board-${name}` } = {},
  ) => {
    const branch = name.startsWith('task') ? name : `step-${name}-x`
    const folder = path.join(root, dir)
    git(
      main,
      'worktree',
      'add',
      '--no-track',
      '-b',
      branch,
      folder,
      'origin/dev',
    )
    fs.writeFileSync(path.join(folder, `${branch}.txt`), 'x\n')
    git(folder, 'add', '.')
    git(folder, 'commit', '-m', branch)
    if (push) git(folder, 'push', 'origin', 'HEAD:dev')
    if (pr)
      w.merged.push({
        number: w.merged.length + 1,
        headRefName: branch,
        isCrossRepository: false,
      })
    return folder
  }
  const reply = (value) => ({ ok: true, out: JSON.stringify(value), err: '' })
  w.exec = (cmd, args, cwd) => {
    const line = `${cmd} ${args.join(' ')}`
    w.calls.push(line)
    if (w.failing(cmd, args)) return { ok: false, out: '', err: 'boom\nmore' }
    if (cmd === 'gh') return reply(w.merged)
    if (cmd === 'hc' && args[0] === 'ls')
      return reply({ terminals: w.terminals })
    if (cmd === 'hc' && args[0] === 'get')
      return reply({ labels: { 'herdr.space': w.caller } })
    if (cmd === 'herdr-app' && args[0] === 'ls')
      return reply({ spaces: w.spaces })
    if (cmd === 'herdr-app') return reply({})
    if (cmd === 'du') return { ok: true, out: `2048\t${args[1]}\n`, err: '' }
    if (cmd === 'docker') {
      const sql = args.at(-1)
      if (sql === 'select datname from pg_database')
        return { ok: true, out: w.databases.join('\n'), err: '' }
      if (sql.startsWith('drop database'))
        return { ok: true, out: 'DROP DATABASE', err: '' }
      if (sql.includes(' ls --json t'))
        return {
          ok: true,
          out: w.buckets
            .map((key) => JSON.stringify({ key: `${key}/` }))
            .join('\n'),
          err: '',
        }
      return { ok: true, out: '', err: '' }
    }
    return sh(cmd, args, cwd)
  }
  w.space = (name, folder, id = `sp-${name}`, tabs = []) =>
    w.spaces.push({ id, name, folder, tabs })
  w.run = (...args) => {
    const out = []
    const code = cli(args, {
      exec: w.exec,
      env: {},
      cwd: main,
      log: (x) => out.push(x),
    })
    return { code, text: out.join('\n') }
  }
  w.branches = () =>
    git(main, 'branch', '--format=%(refname:short)').split('\n')
  return w
}

test('T-66-11 without --yes nothing changes, and the list names what would go', (t) => {
  const w = world(t)
  const dir = w.step('61')
  w.space('step 61', dir)
  w.databases.push('tripboard_s61')
  w.buckets.push(
    'tripboard-s61',
    'tripboard-photos-test-tripboard-s61',
    'tripboard-s610',
  )
  const before = w.git('worktree', 'list')
  const { code, text } = w.run()
  assert.equal(code, 0)
  assert.match(
    text,
    /trip-board-61 +step-61-x +tripboard_s61 +tripboard-s61, tripboard-photos-test-tripboard-s61 +step 61 +\d+ MB/,
  )
  assert.doesNotMatch(text, /tripboard-s610/)
  assert.equal(w.git('worktree', 'list'), before)
  assert.ok(w.branches().includes('step-61-x'))
  assert.ok(
    !w.calls.some((c) =>
      /drop database|rb --force|space\.close|worktree remove|branch -d/.test(c),
    ),
  )
})

test('T-66-11 --yes removes a merged, clean worktree and passes on its exact names', (t) => {
  const w = world(t)
  const dir = w.step('61')
  fs.mkdirSync(path.join(dir, 'node_modules'))
  fs.writeFileSync(path.join(dir, '.env'), 'X=1\n')
  fs.appendFileSync(
    path.join(w.main, '.git/info/exclude'),
    'node_modules\n.env\n',
  )
  w.space('step 61', dir, 'sp61')
  w.databases.push('tripboard_s61', 'tripboard_s62')
  w.buckets.push(
    'tripboard-s61',
    'tripboard-photos-test-tripboard-s61',
    'tripboard-s62',
  )
  const { code, text } = w.run('--yes')
  assert.equal(code, 0, text)
  assert.ok(!fs.existsSync(dir))
  assert.ok(!w.branches().includes('step-61-x'))
  const calls = w.calls.join('\n')
  assert.match(
    calls,
    /herdr-app do space\.close \{"id":"sp61","confirmed":true\}/,
  )
  assert.match(calls, /drop database if exists "tripboard_s61" with \(force\)/)
  assert.match(calls, /mc rb --force t\/tripboard-s61$/m)
  assert.match(calls, /mc rb --force t\/tripboard-photos-test-tripboard-s61$/m)
  assert.doesNotMatch(
    calls,
    /tripboard_s62"|rb --force t\/tripboard-s62|tripboard"/,
  )
  const at = (re) => w.calls.findIndex((c) => re.test(c))
  assert.ok(at(/space\.close/) < at(/worktree remove/))
  assert.ok(at(/worktree remove/) < at(/drop database/))
  assert.ok(at(/drop database/) < at(/rb --force/))
  assert.ok(at(/rb --force/) < at(/branch -d/))
  assert.ok(
    !w.calls.some(
      (c) => / (--force|-D|push|checkout)/.test(c) && c.startsWith('git'),
    ),
  )
})

test('T-66-11 a task worktree has no database and no buckets', (t) => {
  const w = world(t)
  w.step('task-one')
  const { code } = w.run('--yes')
  assert.equal(code, 0)
  assert.ok(!w.calls.some((c) => /drop database|rb --force/.test(c)))
  assert.ok(!w.branches().includes('task-one'))
})

test('T-66-11 a worktree is kept with the right reason', (t) => {
  const w = world(t)
  const dirty = w.step('71')
  fs.appendFileSync(path.join(dirty, 'step-71-x.txt'), 'more\n')
  const untracked = w.step('72')
  fs.writeFileSync(path.join(untracked, 'notes.txt'), 'mine\n')
  const later = w.step('73')
  fs.writeFileSync(path.join(later, 'late.txt'), 'x\n')
  w.git('-C', later, 'add', '.')
  w.git('-C', later, 'commit', '-m', 'after the merge')
  const busy = w.step('74')
  const blocked = w.step('75')
  w.terminals = [
    { address: 't1', name: 'w1', cwd: busy, state: 'live', status: 'working' },
    {
      address: 't2',
      cwd: path.join(blocked, 'apps'),
      state: 'live',
      status: 'blocked',
    },
  ]
  const found = plan({ cwd: w.main, exec: w.exec, env: {}, details: false })
  const why = Object.fromEntries(
    found.keep.map((e) => [e.name, e.reasons.join('; ')]),
  )
  assert.match(why['trip-board-71'], /uncommitted files/)
  assert.match(why['trip-board-72'], /untracked files/)
  assert.match(why['trip-board-73'], /not in origin\/dev or origin\/main/)
  assert.match(why['trip-board-74'], /agent w1 is working/)
  assert.match(why['trip-board-75'], /agent t2 is blocked/)
  assert.equal(found.remove.length, 0)
  assert.ok(fs.existsSync(path.join(untracked, 'notes.txt')))
  const run = w.run('--yes')
  assert.equal(run.code, 0)
  assert.ok(fs.existsSync(untracked) && fs.existsSync(later))
})

test("T-66-11 the caller's own folder and space are kept", (t) => {
  const w = world(t)
  const here = w.step('81')
  const there = w.step('82')
  w.space('step 82', there, 'sp82')
  w.caller = 'sp82'
  const out = []
  const code = cli([], {
    exec: w.exec,
    env: { HC_TERMINAL_ID: 't9' },
    cwd: here,
    log: (x) => out.push(x),
  })
  assert.equal(code, 0)
  assert.match(out.join('\n'), /trip-board-81 .*you are in this folder/)
  assert.match(out.join('\n'), /trip-board-82 .*your terminal is in its space/)
})

test("T-66-11 never listed: the main checkout, the watchdog's worktrees, a detached one, a fork", (t) => {
  const w = world(t)
  w.step('91', { dir: 'trip-board-integrator' })
  w.step('92', { dir: 'trip-board-pr-92' })
  w.step('93', { dir: 'elsewhere/trip-board-step-93' })
  w.step('94', { pr: false })
  w.git(
    'worktree',
    'add',
    '--detach',
    path.join(w.root, 'trip-board-step-95'),
    'origin/dev',
  )
  w.merged.push({
    number: 50,
    headRefName: 'step-95-x',
    isCrossRepository: false,
  })
  const forked = w.step('96', { pr: false })
  w.merged.push({
    number: 51,
    headRefName: 'step-96-x',
    isCrossRepository: true,
  })
  const { text } = w.run('--yes')
  assert.equal(text, 'Nothing to remove.')
  assert.ok(fs.existsSync(path.join(w.root, 'trip-board-integrator')))
  assert.ok(fs.existsSync(path.join(w.root, 'elsewhere/trip-board-step-93')))
  assert.ok(fs.existsSync(path.join(w.root, 'trip-board-step-95')))
  assert.ok(fs.existsSync(forked))
})

test('T-66-11 one failure leaves the others removed and exits 1', (t) => {
  const w = world(t)
  const dirs = ['61', '62', '63'].map((n) => w.step(n))
  w.databases.push('tripboard_s61', 'tripboard_s62', 'tripboard_s63')
  w.failing = (cmd, args) =>
    cmd === 'docker' && args.at(-1).includes('"tripboard_s62"')
  const { code, text } = w.run('--yes')
  assert.equal(code, 1)
  assert.ok(!fs.existsSync(dirs[0]) && !fs.existsSync(dirs[2]))
  assert.match(
    text,
    /FAILED trip-board-62: drop database failed \(Postgres: boom\); not done: delete buckets, delete branch/,
  )
  assert.ok(w.branches().includes('step-62-x'))
  assert.ok(
    !w.branches().includes('step-61-x') && !w.branches().includes('step-63-x'),
  )
})

test('T-66-11 when gh, git fetch or hc fail nothing is removed and the exit code is 1', (t) => {
  const w = world(t)
  const dir = w.step('61')
  for (const bad of ['gh', 'fetch', 'hc']) {
    w.failing = (cmd, args) =>
      cmd === bad || (bad === 'fetch' && cmd === 'git' && args[0] === 'fetch')
    const { code } = w.run('--yes')
    assert.equal(code, 1, bad)
    assert.ok(fs.existsSync(dir), bad)
  }
  w.failing = () => false
  assert.equal(w.run('--force').code, 1)
  assert.ok(fs.existsSync(dir))
})

test('T-66-11 a step is kept when docker cannot list its database', (t) => {
  const w = world(t)
  const dir = w.step('61')
  w.failing = (cmd) => cmd === 'docker'
  const { code, text } = w.run('--yes')
  assert.equal(code, 0)
  assert.match(text, /its database and buckets cannot be listed/)
  assert.ok(fs.existsSync(dir))
})

test('T-66-11 a database that another worktree still uses stays', (t) => {
  const w = world(t)
  const dir = w.step('61')
  const other = w.step('task-two', { push: false, pr: false })
  fs.writeFileSync(
    path.join(other, '.env'),
    'DATABASE_URL=postgres://u:p@localhost/tripboard_s61\n',
  )
  w.databases.push('tripboard_s61')
  const { text } = w.run('--yes')
  assert.match(text, /trip-board-task-two uses step 61's database/)
  assert.ok(fs.existsSync(dir))
})

test('T-66-11 a working terminal in its space keeps it, once per agent', (t) => {
  const w = world(t)
  const dir = w.step('61')
  const tab = (terminal, status) => ({
    terminals: [{ terminal, name: 'w1', status }],
  })
  w.space('step 61', dir, 'sp61', [tab('t5', 'working')])
  w.terminals = [
    { address: 't5', name: 'w1', cwd: dir, state: 'live', status: 'working' },
  ]
  const found = plan({ cwd: w.main, exec: w.exec, env: {} })
  assert.deepEqual(found.keep[0].reasons, ['agent w1 is working'])
  // Elsewhere in the folder tree, only the space shows it.
  w.terminals = []
  const again = plan({ cwd: w.main, exec: w.exec, env: {} })
  assert.deepEqual(again.keep[0].reasons, ['agent w1 in its space is working'])
  // A finished one does not count; a blocked one right before removal does.
  w.spaces[0].tabs = [tab('t5', 'idle')]
  const ready = plan({ cwd: w.main, exec: w.exec, env: {} })
  assert.equal(ready.remove.length, 1)
  w.spaces[0].tabs = [tab('t5', 'blocked')]
  const [result] = apply(ready, { exec: w.exec, cwd: w.main, env: {} })
  assert.deepEqual(result.kept, ['agent w1 in its space is blocked'])
  assert.ok(fs.existsSync(dir))
})

test('T-66-11 a commit between the list and the removal keeps the worktree untouched', (t) => {
  const w = world(t)
  const dir = w.step('61')
  w.space('step 61', dir, 'sp61')
  w.databases.push('tripboard_s61')
  const found = plan({ cwd: w.main, exec: w.exec, env: {} })
  assert.equal(found.remove.length, 1)
  fs.writeFileSync(path.join(dir, 'late.txt'), 'x\n')
  w.git('-C', dir, 'add', '.')
  w.git('-C', dir, 'commit', '-m', 'late')
  w.calls.length = 0
  const [result] = apply(found, { exec: w.exec, cwd: w.main, env: {} })
  assert.match(result.kept[0], /not in origin\/dev or origin\/main/)
  assert.ok(fs.existsSync(dir))
  assert.ok(w.branches().includes('step-61-x'))
  assert.ok(
    !w.calls.some((c) =>
      /space\.close|drop database|rb --force|worktree remove|branch -d/.test(c),
    ),
  )
})

test('T-66-11 a branch that changed since the list keeps the worktree', (t) => {
  const w = world(t)
  const dir = w.step('61')
  const found = plan({ cwd: w.main, exec: w.exec, env: {} })
  w.git('-C', dir, 'switch', '-c', 'other')
  const [result] = apply(found, { exec: w.exec, cwd: w.main, env: {} })
  assert.deepEqual(result.kept, ['its branch changed since the list'])
  assert.ok(fs.existsSync(dir))
})
