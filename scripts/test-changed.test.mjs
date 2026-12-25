import assert from 'node:assert/strict'
import { test } from 'node:test'
import { main } from './test-changed.mjs'

const config = {
  smoke: ['e2e/smoke.spec.ts'],
  entries: [
    { paths: ['apps/web/src/photobook/**'], specs: ['e2e/photobook.spec.ts'] },
    { paths: ['apps/api/src/trips/**'], specs: ['e2e/trips.spec.ts'] },
  ],
  noSpecs: ['scripts/**', '**/*.test.tsx'],
}
const tree = [
  'e2e/smoke.spec.ts',
  'e2e/photobook.spec.ts',
  'e2e/trips.spec.ts',
  'apps/web/src/photobook/Book.tsx',
  'apps/api/src/trips/routes.ts',
]

// diff: `git diff --name-status` text; untracked: `git ls-files --others` lines.
function run({ diff = '', untracked = [], argv = [], noDev = false }) {
  const out = []
  const err = []
  const calls = []
  const git = (args) => {
    if (args[0] === 'merge-base') {
      if (noDev) throw new Error('fatal: Not a valid object name origin/dev')
      return 'BASE\n'
    }
    if (args[0] === 'diff') return diff
    if (args.includes('--others') && !args.includes('--cached'))
      return untracked.join('\n')
    return [...tree, ...untracked].join('\n')
  }
  const code = main({
    argv,
    git,
    exec: (cmd, a) => (calls.push([cmd, ...a].join(' ')), 0),
    log: (l) => out.push(l),
    error: (l) => err.push(l),
    config,
    read: () => '',
  })
  return { code, out: out.join('\n'), err: err.join('\n'), calls }
}

const vitest = (pkg) =>
  `pnpm --filter @tripboard/${pkg} exec vitest run --changed BASE`
const size = ['pnpm --filter @tripboard/web build', 'pnpm check:bundle']

test('T-65-09 T-74-06 a web-only change runs the web Vitest, the build and the size check', () => {
  const r = run({ diff: 'M\tapps/web/src/photobook/Book.tsx\n' })
  assert.deepEqual(r.calls, [vitest('web'), ...size])
  assert.equal(r.code, 0)
})

test('T-65-09 an API-only change runs the API Vitest', () => {
  const r = run({ diff: 'M\tapps/api/src/trips/routes.ts\n' })
  assert.deepEqual(r.calls, [vitest('api')])
})

test('T-74-06 shared and the lockfile plan the build and the size check, an API change does not', () => {
  for (const p of ['packages/shared/src/x.ts', 'pnpm-lock.yaml']) {
    const r = run({ diff: `M\t${p}\n` })
    assert.deepEqual(r.calls, ['pnpm test', ...size], p)
  }
  for (const p of ['apps/api/src/trips/routes.ts', 'apps/api/package.json']) {
    const r = run({ diff: `M\t${p}\n` })
    assert.ok(!r.calls.some((c) => size.includes(c)), p)
  }
})

test('T-65-09 a scripts-only change runs test:req', () => {
  const r = run({ diff: 'M\tscripts/x.mjs\nM\t.claude/skills/a/SKILL.md\n' })
  assert.deepEqual(r.calls, ['pnpm test:req'])
})

test('T-65-09 shared, a Vitest config, a package.json or the lockfile run all of pnpm test', () => {
  for (const p of [
    'packages/shared/src/x.ts',
    'apps/web/vitest.config.ts',
    'apps/api/package.json',
    'pnpm-lock.yaml',
  ]) {
    const r = run({ diff: `M\t${p}\nM\tapps/web/src/photobook/Book.tsx\n` })
    assert.deepEqual(r.calls, ['pnpm test', ...size], p)
  }
})

test('T-65-09 an untracked file counts as a change', () => {
  const r = run({ untracked: ['apps/api/src/trips/new.ts'] })
  assert.deepEqual(r.calls, [vitest('api')])
})

test('T-65-09 the specs are printed, and run in Chromium only with --e2e', () => {
  const diff = 'M\tapps/web/src/photobook/Book.tsx\n'
  const plain = run({ diff })
  assert.match(plain.out, /e2e\/photobook\.spec\.ts/)
  assert.match(plain.out, /e2e\/smoke\.spec\.ts/)
  assert.ok(!plain.calls.some((c) => c.includes('test:e2e')))
  const e2e = run({ diff, argv: ['--e2e'] })
  assert.equal(
    e2e.calls.at(-1),
    'pnpm test:e2e --project=chromium e2e/photobook.spec.ts e2e/smoke.spec.ts',
  )
})

test('T-65-09 a failing command stops the run with its status', () => {
  const calls = []
  const code = main({
    argv: ['--e2e'],
    git: (a) =>
      a[0] === 'merge-base' ? 'B' : a[0] === 'diff' ? 'M\tscripts/x.mjs' : '',
    exec: (c, a) => (calls.push([c, ...a].join(' ')), 3),
    log() {},
    error() {},
    config,
    read: () => '',
  })
  assert.equal(code, 3)
  assert.equal(calls.length, 1)
})

test('T-65-09 a missing origin/dev exits 1 and says to run git fetch', () => {
  const r = run({ noDev: true })
  assert.equal(r.code, 1)
  assert.match(r.err, /git fetch/)
  assert.deepEqual(r.calls, [])
})
