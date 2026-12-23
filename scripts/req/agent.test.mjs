import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { ROLES } from './app.mjs'
import { agent } from './agent.mjs'

// Stand-ins for hc and herdr-app. `status` is what `hc get` reports for the
// new terminal; a list of states is walked through, the last one stays.
function world(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-agent-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const w = {
    ...{ dir, calls: [], out: [], err: [], status: ['working'] },
    ...{ renameFails: 0, live: true, hcMissing: false, taken: false },
    clock: 0,
    ...options,
  }
  const reply = (value) => ({ ok: true, out: JSON.stringify(value), err: '' })
  const fail = (kind, message) => ({
    ok: false,
    out: '',
    err: JSON.stringify({ error: { kind, message } }),
  })
  w.exec = (cmd, args) => {
    w.calls.push([cmd, ...args])
    if (cmd === 'hc' && w.hcMissing) return { ok: false, missing: true }
    if (cmd === 'herdr-app') {
      if (args[1] === 'tab.rename' && w.renameFails-- > 0)
        return {
          ok: false,
          out: '',
          err: JSON.stringify({ error: 'no window' }),
        }
      return reply({})
    }
    if (args[0] === 'run')
      return w.taken ? fail('name_taken', 'taken') : reply({ address: 't42' })
    if (args[0] === 'get' && args[1] === 'caller')
      return reply({ labels: { 'herdr.space': 'caller-space' } })
    if (args[0] === 'get') {
      const state = w.status.length > 1 ? w.status.shift() : w.status[0]
      return reply({
        ...{ address: 't42', state: w.live ? 'live' : 'ended' },
        status: state ? { state } : null,
      })
    }
    return reply({})
  }
  w.run = (argv, extra = {}) => {
    w.out = []
    w.err = []
    return agent(argv, {
      ...{ exec: w.exec, env: { HC_TERMINAL_ID: 'caller' }, cwd: dir },
      ...{ out: (x) => w.out.push(x), err: (x) => w.err.push(x) },
      ...{ now: () => w.clock, wait: (ms) => (w.clock += ms) },
      ...extra,
    })
  }
  w.started = () => w.calls.find((c) => c[0] === 'hc' && c[1] === 'run')
  w.brief = (text) => {
    const file = path.join(dir, 'brief.md')
    fs.writeFileSync(file, text)
    return file
  }
  return w
}

test('T-66-03 each role starts claude with its model, effort and permission mode', (t) => {
  for (const role of Object.keys(ROLES)) {
    const w = world(t)
    assert.equal(w.run(['one', '--role', role, '--brief', w.brief('go')]), 0)
    const { model, effort, permissionMode } = ROLES[role]
    const child = ['worker', 'reporter'].includes(role)
    const call = w.started()
    const tab = call[call.indexOf('--label') + 3].replace('herdr.tab=', '')
    assert.deepEqual(call, [
      ...['hc', 'run', '--bg', '--json', '--name', 'one'],
      ...['--cwd', w.dir, '--label', 'herdr.space=caller-space'],
      ...['--label', `herdr.tab=${tab}`],
      ...(child ? [] : ['--no-parent', '--no-notify']),
      ...['--', 'claude', '--model', model, '--effort', effort],
      ...['--permission-mode', permissionMode, '--', 'go'],
    ])
    const result = JSON.parse(w.out[0])
    assert.deepEqual(result, {
      ...{ name: 'one', terminal: 't42', space: 'caller-space', tab },
    })
    assert.match(tab, /^tb[0-9a-f]{32}$/)
  }
})

test('T-66-03 the folder and the space can be named, the defaults are the caller', (t) => {
  const w = world(t)
  const folder = path.join(w.dir, 'sub')
  const argv = ['--role', 'solver', '--dir', folder, '--space', 'sp9']
  assert.equal(w.run(['two', ...argv, '--brief', w.brief('go')]), 0)
  const call = w.started()
  assert.equal(call[call.indexOf('--cwd') + 1], folder)
  assert.ok(call.includes('herdr.space=sp9'))
  assert.equal(JSON.parse(w.out[0]).space, 'sp9')
  // The caller was not asked for its space.
  assert.ok(!w.calls.some((c) => c[1] === 'get' && c[2] === 'caller'))

  // A relative folder is relative to where the command runs.
  assert.equal(
    w.run([
      'two',
      '--role',
      'solver',
      '--dir',
      'sub',
      '--brief',
      w.brief('go'),
    ]),
    0,
  )
  assert.equal(w.started()[w.started().indexOf('--cwd') + 1], folder)
})

test('T-66-03 a brief with quotes, line breaks and a leading dash arrives unchanged', (t) => {
  const brief = `- not an option\n"double" 'single' $HOME \`tick\`\n\n  indented\\n\n`
  const w = world(t)
  assert.equal(w.run(['one', '--role', 'worker', '--brief', w.brief(brief)]), 0)
  assert.equal(w.started().at(-1), brief)
  assert.equal(w.started().at(-2), '--', 'after the end of the options')

  const stdin = world(t)
  assert.equal(
    stdin.run(['one', '--role', 'worker', '--brief', '-'], {
      readStdin: () => brief,
    }),
    0,
  )
  assert.equal(stdin.started().at(-1), brief)
  const equal = world(t)
  equal.run(['one', '--role', 'worker', '--brief=-'], { readStdin: () => '-x' })
  assert.equal(equal.started().at(-1), '-x')
})

test('T-66-03 a tab that cannot be renamed is only a warning, after retries', (t) => {
  const w = world(t, { renameFails: 2 })
  assert.equal(w.run(['one', '--role', 'worker', '--brief', w.brief('go')]), 0)
  assert.equal(w.err.length, 0, 'the third try worked')
  assert.equal(w.calls.filter((c) => c[2] === 'tab.rename').length, 3)

  const closed = world(t, { renameFails: 99 })
  assert.equal(
    closed.run(['one', '--role', 'worker', '--brief', closed.brief('go')]),
    0,
  )
  assert.equal(closed.calls.filter((c) => c[2] === 'tab.rename').length, 5)
  assert.match(
    closed.err.join('\n'),
    /^warning: the tab of one has no name: .*no window/,
  )
  assert.match(JSON.parse(closed.out[0]).warning, /^the tab of one has no name/)
  assert.equal(JSON.parse(closed.out[0]).terminal, 't42')
})

test('T-66-03 a finished first turn counts as started', (t) => {
  const w = world(t, { status: [undefined, 'idle', 'done'] })
  assert.equal(w.run(['one', '--role', 'worker', '--brief', w.brief('go')]), 0)
})

const failure = (w, argv, sentence) => {
  assert.equal(w.run(argv), 1)
  assert.deepEqual(w.out, [])
  assert.equal(w.err.length, 1, 'one sentence')
  assert.match(w.err[0], sentence)
}
const base = (w) => ['one', '--role', 'worker', '--brief', w.brief('go')]
const killed = (w) => w.calls.some((c) => ['kill', 'rm'].includes(c[1]))

test('T-66-03 exit 1 with one sentence when hc is missing, the name is taken or the brief is empty', (t) => {
  const missing = world(t, { hcMissing: true })
  failure(missing, base(missing), /^hc is not installed/)

  const taken = world(t, { taken: true })
  failure(taken, base(taken), /^a live terminal is already named one$/)

  const empty = world(t)
  failure(
    empty,
    ['one', '--role', 'worker', '--brief', empty.brief('  \n')],
    /^the brief is empty$/,
  )
  failure(empty, ['one', '--role', 'worker'], /^the brief is empty$/)
  assert.equal(empty.started(), undefined, 'nothing started')
})

test('T-66-03 a blocked, failed, ended or silent agent exits 1 and its terminal stays open', (t) => {
  const cases = [
    [
      { status: ['blocked'] },
      /^one \(t42\) is blocked and waits for an answer: look with hc read t42$/,
    ],
    [
      { status: ['error'] },
      /^one \(t42\) reports an error: look with hc read t42$/,
    ],
    [
      { live: false },
      /^one \(t42\) ended right after its start: look with hc read t42$/,
    ],
    [
      { status: ['idle'] },
      /^one \(t42\) does not work after 60 s: look with hc read t42$/,
    ],
  ]
  for (const [options, sentence] of cases) {
    const w = world(t, options)
    failure(w, base(w), sentence)
    assert.ok(!killed(w), 'the terminal is left open')
    assert.equal(w.clock < 70_000, true, JSON.stringify(options))
  }
  // The silent one waited the 60 s.
  const silent = world(t, { status: ['idle'] })
  silent.run(base(silent))
  assert.ok(silent.clock >= 60_000)
})

test('T-66-03 unknown or missing arguments give one sentence with the usage', (t) => {
  const w = world(t)
  const usage =
    /usage: pnpm req:agent <name> --role <head\|solver\|worker\|reporter> \[--dir/
  failure(w, [], usage)
  failure(w, ['one'], usage)
  failure(w, ['--role', 'worker'], usage)
  failure(w, ['one', 'two', '--role', 'worker'], usage)
  failure(w, ['one', '--role', 'worker', '--color', 'red'], usage)
  failure(w, ['one', '--role'], usage)
  failure(
    w,
    ['one', '--role', 'boss', '--brief', w.brief('go')],
    /^unknown role "boss"/,
  )
  failure(
    w,
    ['Bad Name', '--role', 'worker', '--brief', w.brief('go')],
    /is no name/,
  )
  failure(
    w,
    ['one', '--role', 'worker', '--brief', path.join(w.dir, 'none')],
    /^cannot read the brief/,
  )
  assert.equal(w.calls.length, 0, 'nothing was called')
})

test('T-66-03 outside the app and without --space it says so', (t) => {
  const w = world(t)
  assert.equal(w.run(base(w), { env: {} }), 1)
  assert.match(w.err.join('\n'), /^not in a terminal of the Herdr desktop app/)
  assert.equal(w.started(), undefined)
})
