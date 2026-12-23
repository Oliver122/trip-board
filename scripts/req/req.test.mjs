import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'
import { runCheck } from './check.mjs'
import { buildIndex } from './index.mjs'
import { loadModel, parseDepends } from './parse.mjs'

// Fixture T-IDs are spelled T\u002d9N-NN so this file's source never names an invented ID (R-48-05).
// Fixtures are written to a temp dir at test time (prettier would reformat committed
// markdown tables). Fixture steps use numbers 91-93 so their IDs never collide with real ones.

const REPO = fileURLToPath(new URL('../../', import.meta.url))
const CLI = fileURLToPath(new URL('./req.mjs', import.meta.url))
const HEAD =
  '| ID | Rule | Status | Since | Changed by | Tests |\n| --- | --- | --- | --- | --- | --- |'

function step(
  num,
  title,
  {
    depends = '—',
    core = '—',
    status = 'planned',
    changes = '',
    tests = '',
    fixes = null,
  } = {},
) {
  return `# Step ${num} — ${title}

**Goal:** fixture.
**Depends on:** ${depends}
**Result:** ${title} works
**Core:** ${core}
**Status:** ${status}${fixes === null ? '' : `\n**Fixes:** ${fixes}`}

## Requirements
| ID | Requirement |
| --- | --- |
| R-${num}-01 | thing |
${changes}
## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-${num}-01 | api | R-${num}-01 | an api test |
| T-${num}-02 | manual | R-${num}-01 | look at it |
${tests}`
}

function validFiles() {
  return {
    'requirements/91-alpha.md': step('91', 'Alpha', {
      core: 'C-SPOT-01, C-SPOT-02',
      status: 'integrated 2026-10-11',
      changes:
        '\n## Core changes\n| Core ID | Change | From |\n| --- | --- | --- |\n| C-SPOT-01 | add | R-91-01 |\n| C-SPOT-02 | add | R-91-01 |\n',
    }),
    'requirements/92-beta.md': step('92', 'Beta', {
      depends: '91 (alpha)',
      core: 'C-KIND-01',
      status: 'integrated 2026-10-11',
      changes:
        '\n## Core changes\n| Core ID | Change | From |\n| --- | --- | --- |\n| C-KIND-01 | add | R-92-01 |\n',
    }),
    'requirements/93-gamma.md': step('93', 'Gamma', {
      depends: '92 (steps 91 and 92 …)',
      changes:
        '\n## Core changes\n| Core ID | Change | From |\n| --- | --- | --- |\n| C-KIND-01 | modify | R-93-01 |\n',
    }),
    'requirements/core/spots.md': `# Core — Spots

Spots live here. See [kinds](./kinds.md).

${HEAD}
| C-SPOT-01 | Creates a spot, e.g. via the API. Second sentence. <!-- R-91-01 --> | active | 91 | — | T\u002d91-01, T\u002d91-02 |
| C-SPOT-02 | A rule without a test. | active | 91 | — | — |

## Known gaps

- C-SPOT-02: no test proves it.
`,
    'requirements/core/kinds.md': `# Core — Kinds

Kinds live here.

${HEAD}
| C-KIND-01 | A kind has a color. <!-- R-92-01 --> | active | 92 | — | T\u002d91-01 |
`,
    'apps/api/src/alpha.test.ts': "// T\u002d91-01\ntest('x', () => {})\n",
  }
}

function writeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'req-fixture-'))
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content)
  }
  return root
}

// mutate(files) edits the fixture; the INDEX is rebuilt afterwards unless `stale`.
async function fixture(mutate = () => {}, { stale = false } = {}) {
  const files = validFiles()
  let index = null
  if (stale) index = buildIndex(loadModel(writeTree(files)))
  mutate(files)
  const root = writeTree(files)
  fs.writeFileSync(
    path.join(root, 'requirements/INDEX.md'),
    index ?? buildIndex(loadModel(root)),
  )
  return root
}

const check = (root) => runCheck(loadModel(root))
const lineOf = (text, needle) =>
  text.split('\n').findIndex((l) => l.includes(needle)) + 1

test('T-30-01 valid fixture passes; duplicate/wrong-area/missing-column/malformed IDs fail with file:line', async () => {
  assert.deepEqual(await check(await fixture()), [])

  const dup = validFiles()
  dup['requirements/core/spots.md'] = dup['requirements/core/spots.md'].replace(
    '| C-SPOT-02 |',
    '| C-SPOT-01 |',
  )
  const dupRoot = await fixture((f) =>
    Object.assign(f, {
      'requirements/core/spots.md': dup['requirements/core/spots.md'],
    }),
  )
  const dupLine = lineOf(
    dup['requirements/core/spots.md'],
    'A rule without a test',
  )
  assert.ok(
    (await check(dupRoot)).some(
      (p) =>
        p.startsWith(`requirements/core/spots.md:${dupLine}: `) &&
        p.includes('duplicate core ID C-SPOT-01'),
    ),
  )

  let wrongText
  const wrongRoot = await fixture((f) => {
    wrongText =
      f['requirements/core/kinds.md'] +
      '| C-SPOT-03 | Wrong place. | active | 92 | — | T\u002d91-01 |\n'
    f['requirements/core/kinds.md'] = wrongText
  })
  const wrongLine = lineOf(wrongText, 'C-SPOT-03')
  assert.ok(
    (await check(wrongRoot)).some(
      (p) =>
        p.startsWith(`requirements/core/kinds.md:${wrongLine}: `) &&
        p.includes('wrong area file'),
    ),
  )

  let colText
  const colRoot = await fixture((f) => {
    colText = f['requirements/core/kinds.md'].replace(
      '| 92 | — | T\u002d91-01 |',
      '| 92 | T\u002d91-01 |',
    )
    f['requirements/core/kinds.md'] = colText
  })
  const colLine = lineOf(colText, 'C-KIND-01')
  assert.ok(
    (await check(colRoot)).some(
      (p) =>
        p.startsWith(`requirements/core/kinds.md:${colLine}: `) &&
        p.includes('5 columns'),
    ),
  )

  let badText
  const badRoot = await fixture((f) => {
    badText = f['requirements/core/spots.md'].replace(
      '| C-SPOT-02 |',
      '| C-SPOT-2 |',
    )
    f['requirements/core/spots.md'] = badText
  })
  const badLine = lineOf(badText, 'C-SPOT-2 ')
  assert.ok(
    (await check(badRoot)).some(
      (p) =>
        p.startsWith(`requirements/core/spots.md:${badLine}: `) &&
        p.includes('malformed core ID'),
    ),
  )
})

test('T-30-02 INDEX has the graph, steps table, rules with located files, coverage; deterministic', async () => {
  assert.deepEqual(parseDepends('23 (steps 24 and 25 …)'), ['23'])
  assert.deepEqual(
    parseDepends(
      '08 (quotas), 13 (members). Activity events have been written since step 04.',
    ),
    ['08', '13'],
  )
  assert.deepEqual(
    parseDepends('04 (role guard). Can be built any time after 04.'),
    ['04'],
  )
  assert.deepEqual(parseDepends('—'), [])

  const root = await fixture()
  const model = loadModel(root)
  const a = buildIndex(model)
  const b = buildIndex(loadModel(root))
  assert.equal(a, b)

  assert.match(a, /^Generated by `pnpm req:build` — do not edit\n/)
  assert.match(a, /```mermaid\nflowchart LR/)
  assert.ok(a.includes('S91 --> S92'))
  assert.ok(a.includes('S92 --> S93'))
  assert.ok(
    !a.includes('S91 --> S93'),
    'text in brackets after 92 must be ignored',
  )
  assert.match(a, /\[Alpha\]\(\.\/91-alpha\.md\)/)
  assert.match(a, /integrated 2026-10-11/)
  assert.match(
    a,
    /\| 93\s+\|.*\| planned\s+\|\s*C-KIND-01/,
    'planned step lists its core change IDs',
  )
  assert.match(
    a,
    /C-SPOT-01.*Creates a spot, e\.g\. via the API\. .*`apps\/api\/src\/alpha\.test\.ts`/,
  )
  assert.ok(!a.includes('Second sentence'), 'only the first sentence is shown')
  assert.ok(!a.includes('<!--'))
  assert.match(a, /\*\*Total\*\*\s+\|\s*3\s+\|\s*3\s+\|\s*0\s+\|\s*1\s+\|/)
  assert.match(a, /not located \(non-manual\): \*\*0\*\*/)
})

test('T-88-01 INDEX tables have no padding, stay complete and keep the repository index under 250 kB', async () => {
  for (const root of [await fixture(), REPO]) {
    const index = buildIndex(loadModel(root))
    assert.equal(index, buildIndex(loadModel(root)), 'two builds differ')
    const rows = index.split('\n').filter((l) => l.startsWith('|'))
    assert.ok(rows.length > 0)
    assert.deepEqual(
      rows.filter((l) => / {2}/.test(l) || /-{4,}/.test(l)),
      [],
      'padded table rows',
    )
    for (const part of [
      '## Step graph',
      '```mermaid\nflowchart LR',
      '## Steps',
      '## Core rules',
      '| ID | Rule | Status | Since | Changed by | Tests | Located in |',
      '## Coverage',
      '| **Total** |',
    ])
      assert.ok(index.includes(part), `INDEX lacks ${part}`)
  }
  const model = loadModel(REPO)
  const index = buildIndex(model)
  for (const s of model.steps) assert.ok(index.includes(`](./${s.slug})`))
  for (const r of model.rules) assert.ok(index.includes(`\n| ${r.id} | `))
  // 250 kB for the 68 steps of step 88; every later step may add 5 kB.
  const limit = 250_000 + 5_000 * Math.max(0, model.steps.length - 68)
  const bytes = Buffer.byteLength(index)
  assert.ok(bytes < limit, `INDEX.md is ${bytes} bytes, limit ${limit}`)
})

test('T-30-03 each rule violation fails --check; a manual T-ID without a tag passes', async () => {
  const has = async (root, needle) => {
    const problems = await check(root)
    assert.ok(
      problems.some((p) => p.includes(needle)),
      `expected "${needle}" in:\n${problems.join('\n')}`,
    )
  }
  const changes = (rows) =>
    `\n## Core changes\n| Core ID | Change | From |\n| --- | --- | --- |\n${rows}\n`

  await has(
    await fixture(
      (f) =>
        (f['requirements/core/kinds.md'] = f[
          'requirements/core/kinds.md'
        ].replace('has a color', 'has a shape')),
      { stale: true },
    ),
    'INDEX.md: is stale',
  )
  await has(
    await fixture(
      (f) =>
        (f['requirements/93-gamma.md'] = step('93', 'Gamma', {
          depends: '92',
          changes: changes('| C-KIND-09 | modify | R-93-01 |'),
        })),
    ),
    'modify C-KIND-09 but it does not exist',
  )
  await has(
    await fixture(
      (f) =>
        (f['requirements/93-gamma.md'] = step('93', 'Gamma', {
          depends: '92',
          changes: changes('| C-KIND-01 | add | R-93-01 |'),
        })),
    ),
    'add C-KIND-01 but it already exists',
  )
  await has(
    await fixture(
      (f) =>
        (f['requirements/93-gamma.md'] = step('93', 'Gamma', {
          depends: '92',
          status: 'integrated 2026-10-12',
          changes: changes('| C-KIND-01 | modify | R-93-01 |'),
        })),
    ),
    'step 93 is integrated but is not in Changed by of C-KIND-01',
  )
  await has(
    await fixture(
      (f) =>
        (f['requirements/core/kinds.md'] = f[
          'requirements/core/kinds.md'
        ].replace('T\u002d91-01', 'T\u002d91-77')),
    ),
    'T\u002d91-77 is not a Definition of Done row',
  )
  await has(
    await fixture(
      (f) =>
        (f['requirements/core/spots.md'] = f[
          'requirements/core/spots.md'
        ].replace('- C-SPOT-02: no test proves it.\n', '')),
    ),
    'C-SPOT-02: active rule has no tests and is not listed under Known gaps',
  )
  await has(
    await fixture((f) => delete f['apps/api/src/alpha.test.ts']),
    'T\u002d91-01 (api) is not located',
  )

  // the manual fixture test is cited by C-SPOT-01 and has no tag anywhere: valid fixture still passes
  assert.deepEqual(await check(await fixture()), [])

  const bad = await fixture((f) => delete f['apps/api/src/alpha.test.ts'])
  const run = spawnSync(process.execPath, [CLI, '--check', '--root', bad], {
    encoding: 'utf8',
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /requirements\/core\/.*\.md:\d+: /)
  const ok = spawnSync(
    process.execPath,
    [CLI, '--check', '--root', await fixture()],
    { encoding: 'utf8' },
  )
  assert.equal(ok.status, 0, ok.stderr)
})

test('T-30-04 every R-ID of steps 00-29 is mapped in core or _unmapped; steps 00-29 have Core, Status, Result', () => {
  const model = loadModel(REPO)
  const old = model.steps.filter((s) => s.num < '30')
  assert.equal(old.length, 30, 'expected steps 00-29')
  const unmapped = new Set(model.unmapped.map((u) => u.rid))
  const missing = []
  for (const s of old) {
    for (const rid of s.rids) {
      const mapped = model.rules.some(
        (r) =>
          r.rids.includes(rid) &&
          (r.since === s.num || r.changedBy.includes(s.num)),
      )
      if (!mapped && !unmapped.has(rid)) missing.push(rid)
    }
  }
  const shown =
    missing.slice(0, 60).join(' ') +
    (missing.length > 60 ? ` … (+${missing.length - 60} more)` : '')
  assert.equal(
    missing.length,
    0,
    `${missing.length} R-IDs are in no core rule (Since/Changed by + source comment) and not in _unmapped.md: ${shown}`,
  )

  const lacking = old.flatMap((s) =>
    [
      s.coreRaw === null && `${s.file}: missing **Core:**`,
      s.statusRaw === null && `${s.file}: missing **Status:**`,
      s.result === null && `${s.file}: missing **Result:**`,
    ].filter(Boolean),
  )
  assert.deepEqual(lacking, [])
})

test('T-30-05 req:check exits 0 on the repo and no non-manual T-ID is unlocated', async () => {
  const run = spawnSync(process.execPath, [CLI, '--check'], {
    encoding: 'utf8',
    cwd: REPO,
  })
  assert.equal(run.status, 0, `req:check failed:\n${run.stderr}`)
  const index = buildIndex(loadModel(REPO))
  assert.match(index, /not located \(non-manual\): \*\*0\*\*/)
})

test('T-30-09 README links INDEX.md without graph or "23 small steps"; index lists steps 24 and 25 with dependencies', async () => {
  const readme = fs.readFileSync(
    path.join(REPO, 'requirements/README.md'),
    'utf8',
  )
  assert.match(readme, /\]\(\.\/INDEX\.md\)/)
  assert.ok(
    !readme.includes('```mermaid'),
    'README must not contain a mermaid block',
  )
  assert.ok(!readme.includes('23 small steps'))
  const model = loadModel(REPO)
  const index = buildIndex(model)
  assert.deepEqual(model.stepByNum.get('24')?.depends, ['07', '13', '17', '19'])
  assert.deepEqual(model.stepByNum.get('25')?.depends, ['07'])
  for (const e of [
    'S07 --> S24',
    'S13 --> S24',
    'S17 --> S24',
    'S19 --> S24',
    'S07 --> S25',
  ])
    assert.ok(index.includes(e), `INDEX misses ${e}`)
  assert.match(index, /\[[^\]]*\]\(\.\/24-spot-discussions\.md\)/)
  assert.match(
    index,
    /\[[^\]]*\]\(\.\/25-spot-switching-and-right-click-add\.md\)/,
  )
})

test('T-88-03 **Fixes:** names existing issues, which an integrated step has marked as fixed', async () => {
  const OVERVIEW = 'docs/SYSTEM_OVERVIEW.md'
  const issues = (first) =>
    `# Overview\n\n## Issues\n\n| ID   | Severity | Category | Issue |\n| ---- | --- | --- | --- |\n| I-04 | medium | security | ${first} |\n| I-05 | medium | security | fixed in step 93: no headers |\n`
  const run = async (fixes, status, first, overview = true) =>
    check(
      await fixture((f) => {
        if (overview) f[OVERVIEW] = issues(first)
        f['requirements/93-gamma.md'] = step('93', 'Gamma', {
          depends: '92',
          status,
          fixes,
        })
      }),
    )
  const done = 'integrated 2026-10-12'
  const at = 'requirements/93-gamma.md:8: **Fixes:** '

  assert.deepEqual(await run('I-04, I-05', 'planned', 'short codes'), [])
  assert.deepEqual(
    await run('I-04, I-05', done, 'fixed in step 93: short codes'),
    [],
  )
  assert.deepEqual(await run('—', done, 'short codes'), [])

  for (const status of ['planned', done])
    assert.deepEqual(await run('I-05, I-77', status, 'short codes'), [
      `${at}I-77 is not an issue in ${OVERVIEW}`,
    ])
  assert.deepEqual(await run('I-05', 'planned', '', false), [
    `${at}I-05 is not an issue in ${OVERVIEW}`,
  ])
  for (const open of ['short codes', 'fixed in step 92: short codes'])
    assert.deepEqual(await run('I-04, I-05', done, open), [
      `${at}step 93 is integrated but I-04 does not start with "fixed in step 93" in ${OVERVIEW}`,
    ])
})

// T-48-05: untagged test files, the untagged-tests.json list and unknown / removed-only T-IDs.
test('T-48-05 an untagged test file, the untagged list and unknown or removed-only T-IDs', async () => {
  const has = async (root, needle) => {
    const problems = await check(root)
    assert.ok(
      problems.some((p) => p.includes(needle)),
      `expected "${needle}" in:\n${problems.join('\n')}`,
    )
  }
  const LIST = 'scripts/req/untagged-tests.json'
  const list = (...entries) => JSON.stringify(entries)
  const setup = {
    path: 'apps/api/src/setup.test.ts',
    reason: 'setup check',
  }
  const untagged = (f) =>
    (f['apps/api/src/setup.test.ts'] = "test('no id', () => {})\n")

  await has(
    await fixture(untagged),
    'apps/api/src/setup.test.ts:1: test file names no T-ID',
  )
  assert.deepEqual(
    await check(
      await fixture((f) => {
        untagged(f)
        f[LIST] = list(setup)
      }),
    ),
    [],
  )
  await has(
    await fixture((f) => {
      f['apps/api/src/setup.test.ts'] = "// T\u002d91-01\ntest('x', () => {})\n"
      f[LIST] = list(setup)
    }),
    `${LIST}: apps/api/src/setup.test.ts is listed but now names T\u002d91-01`,
  )
  await has(
    await fixture((f) => (f[LIST] = list(setup))),
    `${LIST}: apps/api/src/setup.test.ts is listed but is not a test file`,
  )
  await has(
    await fixture((f) => {
      untagged(f)
      f[LIST] = list({ path: setup.path, reason: '' })
    }),
    'has no reason',
  )
  await has(
    await fixture((f) => {
      untagged(f)
      f[LIST] = list(setup, setup)
    }),
    'is listed twice',
  )
  await has(
    await fixture(
      (f) =>
        (f['apps/api/src/alpha.test.ts'] =
          "// T\u002d91-01\n// T\u002d99-01\ntest('x', () => {})\n"),
    ),
    'apps/api/src/alpha.test.ts:2: unknown T-ID T\u002d99-01',
  )
  // C-KIND-01 is the only rule naming T\u002d92-01, and it is removed; step 92 is integrated.
  const removedOnly = (f) => {
    f['requirements/core/kinds.md'] = f['requirements/core/kinds.md'].replace(
      '| active | 92 | — | T\u002d91-01 |',
      '| removed | 92 | — | T\u002d92-01 |',
    )
    f['apps/api/src/beta.test.ts'] = "// T\u002d92-01\ntest('x', () => {})\n"
  }
  await has(
    await fixture(removedOnly),
    'apps/api/src/beta.test.ts:1: T\u002d92-01 only proves removed rules',
  )
})
