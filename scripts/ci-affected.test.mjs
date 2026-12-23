import assert from 'node:assert/strict'
import { test } from 'node:test'
import { affected, parseNameStatus } from './ci-affected.mjs'

const spec = (n) => `e2e/${n}.spec.ts`
const files = [
  ...[
    'smoke',
    'auth',
    'trips',
    'map-board',
    'spots',
    'photobook',
    'photobook-book',
    'textures',
    'a11y',
    'home',
  ].map(spec),
  'e2e/map.ts',
  'e2e/fixtures.ts',
  'e2e/helpers/theme.ts',
  'e2e/map-board.spec.ts-snapshots/board-linux.png',
  'e2e/ui-review/capture.spec.ts',
  'apps/web/src/photobook/Book.tsx',
  'apps/web/src/photobook/book.test.tsx',
  'apps/web/src/weird/x.ts',
  'packages/shared/src/x.ts',
  'pnpm-lock.yaml',
  'docs/A.md',
  'deploy/compose.yaml',
]
const config = {
  smoke: ['smoke', 'auth', 'trips', 'map-board', 'spots'].map(spec),
  entries: [
    {
      paths: ['apps/web/src/photobook/**'],
      specs: ['photobook', 'photobook-book'].map(spec),
    },
  ],
  noSpecs: ['**/*.test.tsx', 'docs/**', '**/*.md', 'deploy/**'],
}
const smoke = config.smoke
const sources = {
  'e2e/map.ts': '',
  'e2e/fixtures.ts': '',
  'e2e/helpers/theme.ts': "import { x } from '../map'\n",
  [spec('textures')]: "import { t } from './helpers/theme'\n",
  [spec('home')]: "import { m } from './map'\nimport { f } from './fixtures'\n",
  [spec('a11y')]: "import { f } from './fixtures.js'\n",
  [spec('photobook')]: "import type { A } from './fixtures'\n",
}
const run = (text) =>
  affected({
    changes: parseNameStatus(text),
    files,
    config,
    read: (f) => sources[f] ?? '',
  })

test('T-65-01 parseNameStatus reads status letters, renames and spaces', () => {
  assert.deepEqual(
    parseNameStatus('M\ta.ts\nA\tb.ts\nD\tc.ts\nR087\told.ts\tnew.ts\n'),
    [
      { status: 'M', path: 'a.ts' },
      { status: 'A', path: 'b.ts' },
      { status: 'D', path: 'c.ts' },
      { status: 'R', path: 'new.ts', from: 'old.ts' },
    ],
  )
  assert.deepEqual(parseNameStatus('M    a.ts'), [
    { status: 'M', path: 'a.ts' },
  ])
})

test('T-65-01 a photobook file selects the photobook specs plus smoke', () => {
  const r = run('M\tapps/web/src/photobook/Book.tsx')
  assert.deepEqual(
    r.specs,
    [...smoke, spec('photobook'), spec('photobook-book')].sort(),
  )
  assert.deepEqual(r.changedSpecs, [])
  assert.equal(r.all, false)
  assert.equal(r.image, false)
})

test('T-65-01 a helper selects the specs that import it, also through another helper', () => {
  const r = run('M\te2e/map.ts')
  assert.deepEqual(r.specs, [...smoke, spec('home'), spec('textures')].sort())
  assert.deepEqual(r.changedSpecs, [])
  // '.js' specifiers resolve to the .ts file
  assert.ok(run('M\te2e/fixtures.ts').specs.includes(spec('a11y')))
  assert.ok(run('M\te2e/fixtures.ts').specs.includes(spec('photobook')))
})

test('T-65-01 a changed spec is in specs and changedSpecs; a snapshot selects its spec', () => {
  const r = run('M\te2e/a11y.spec.ts\nA\te2e/home.spec.ts')
  assert.deepEqual(r.changedSpecs, [spec('a11y'), spec('home')])
  assert.deepEqual(r.specs, [...smoke, spec('a11y'), spec('home')].sort())
  assert.ok(
    run('M\te2e/map-board.spec.ts-snapshots/board-linux.png').specs.includes(
      spec('map-board'),
    ),
  )
})

test('T-65-01 packages/shared, the lockfile and an unknown path select all', () => {
  const every = files.filter((f) => /^e2e\/[^/]+\.spec\.ts$/.test(f)).sort()
  for (const line of [
    'M\tpackages/shared/src/x.ts',
    'M\tpnpm-lock.yaml',
    'M\tapps/web/src/weird/x.ts',
    'M\tapps/web/package.json',
    'M\t.github/workflows/ci.yml',
    'M\te2e/affected.json',
  ]) {
    const r = run(line)
    assert.equal(r.all, true, line)
    assert.deepEqual(r.specs, every, line)
    assert.match(r.reason, /^all: /)
  }
})

test('T-65-01 docs only selects smoke', () => {
  const r = run(
    'M\tdocs/A.md\nM\tapps/web/src/photobook/book.test.tsx\nM\tREADME.md',
  )
  assert.deepEqual(r.specs, [...smoke].sort())
  assert.equal(r.all, false)
})

test('T-65-01 a deleted spec is not selected', () => {
  const r = run('D\te2e/home.spec.ts')
  assert.deepEqual(r.specs, [...smoke].sort())
  assert.deepEqual(r.changedSpecs, [])
})

test('T-65-01 a rename uses both paths', () => {
  const r = run(
    'R090\tapps/web/src/weird/x.ts\tapps/web/src/photobook/Book.tsx',
  )
  assert.equal(r.all, true) // the old path is covered by nothing
  const s = run('R100\te2e/old.spec.ts\te2e/home.spec.ts')
  assert.deepEqual(s.changedSpecs, [spec('home')])
  const i = run('R100\tdeploy/old.yaml\tapps/web/src/photobook/x.ts')
  assert.equal(i.image, true)
})

test('T-65-01 deploy/ sets image, a source folder does not', () => {
  const r = run('M\tdeploy/compose.yaml')
  assert.equal(r.image, true)
  assert.deepEqual(r.specs, [...smoke].sort())
  for (const p of [
    'Dockerfile',
    '.dockerignore',
    'package.json',
    'pnpm-lock.yaml',
    'scripts/image-smoke.sh',
    'scripts/image-memory.sh',
    'scripts/image-restore.sh',
    'docs/SERVER_MOVE.md',
  ]) {
    assert.equal(run(`M\t${p}`).image, true, p)
  }
  assert.equal(run('M\tapps/web/src/photobook/Book.tsx').image, false)
})
