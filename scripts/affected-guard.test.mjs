import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import { guard } from './ci-affected.mjs'

const root = new URL('..', import.meta.url).pathname
const realConfig = JSON.parse(readFileSync(`${root}e2e/affected.json`, 'utf8'))
const realFiles = execFileSync('git', ['ls-files'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean)

test('T-65-02 the guard passes on the real tree', () => {
  assert.deepEqual(guard({ files: realFiles, config: realConfig }), [])
})

const files = [
  'e2e/a.spec.ts',
  'e2e/b.spec.ts',
  'e2e/ui-review/c.spec.ts',
  'apps/web/src/foo/x.ts',
  'apps/web/src/foo/x.test.ts',
  'apps/api/src/bar/y.ts',
]
const good = {
  smoke: ['e2e/a.spec.ts'],
  entries: [
    { paths: ['apps/web/src/foo/**'], specs: ['e2e/a.spec.ts'] },
    { paths: ['apps/api/src/bar/**'], specs: ['e2e/b.spec.ts'] },
  ],
  noSpecs: ['**/*.test.ts'],
}

test('T-65-02 a fixture config with every part in place has no problems', () => {
  assert.deepEqual(guard({ files, config: good }), [])
})

test('T-65-02 names a spec that is in no entry', () => {
  const config = {
    ...good,
    entries: [good.entries[0], { ...good.entries[1], specs: [] }],
  }
  const problems = guard({ files, config })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /e2e\/b\.spec\.ts/)
})

test('T-65-02 names an entry for a missing spec', () => {
  const config = {
    ...good,
    entries: [
      { ...good.entries[0], specs: ['e2e/a.spec.ts', 'e2e/gone.spec.ts'] },
      good.entries[1],
    ],
  }
  assert.match(guard({ files, config }).join('\n'), /e2e\/gone\.spec\.ts/)
})

test('T-65-02 names a pattern without files', () => {
  const config = {
    ...good,
    entries: [
      ...good.entries,
      { paths: ['apps/web/src/nothing/**'], specs: ['e2e/a.spec.ts'] },
    ],
  }
  assert.match(
    guard({ files, config }).join('\n'),
    /apps\/web\/src\/nothing\/\*\*/,
  )
})

test('T-65-02 names a source folder without an entry', () => {
  const config = { ...good, entries: [good.entries[0]], smoke: [] }
  const text = guard({ files, config }).join('\n')
  assert.match(text, /apps\/api\/src\/bar/)
  assert.doesNotMatch(text, /apps\/web\/src\/foo/)
})
