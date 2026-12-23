import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plan } from './ci-plan.mjs'

const specList = (n) =>
  Array.from({ length: n }, (_, i) => `e2e/spec-${i}.spec.ts`)
const picked = (n, changed = [], image = false) => ({
  specs: specList(n),
  changedSpecs: changed,
  image,
  all: false,
  reason: `${n} specs`,
})
const pr = (baseRef, result) =>
  plan({ event: 'pull_request', baseRef, select: () => result })
const shape = (result) =>
  result.matrix.include.map(
    ({ project, shard, specs }) =>
      `${project}${shard ? ` ${shard}` : ''}${specs ? ` [${specs.split(' ').length}]` : ''}`,
  )

const TEN = [
  ['chromium', 'chromium', '1/2'],
  ['chromium', 'chromium', '2/2'],
  ['firefox', 'firefox', '1/3'],
  ['firefox', 'firefox', '2/3'],
  ['firefox', 'firefox', '3/3'],
  ['webkit', 'webkit', '1/4'],
  ['webkit', 'webkit', '2/4'],
  ['webkit', 'webkit', '3/4'],
  ['webkit', 'webkit', '4/4'],
  ['mobile', 'chromium', undefined],
]

function assertFull(result) {
  assert.equal(result.mode, 'full')
  assert.equal(result.image, true)
  assert.deepEqual(
    result.matrix.include.map((j) => [j.project, j.browser, j.shard]),
    TEN,
  )
  for (const j of result.matrix.include) assert.equal(j.specs, '')
}

test('T-65-03 a pull request to dev with 3 specs runs chromium once and mobile', () => {
  const r = pr('dev', picked(3))
  assert.equal(r.mode, 'affected')
  assert.deepEqual(shape(r), ['chromium [3]', 'mobile [3]'])
  assert.equal(r.matrix.include[0].specs, specList(3).join(' '))
  assert.equal(r.image, false)
  assert.match(r.reason, /dev/)
})

test('T-65-03 up to 15 specs are one chromium job, 16 are three shards', () => {
  assert.deepEqual(shape(pr('dev', picked(15))), [
    'chromium [15]',
    'mobile [15]',
  ])
  assert.deepEqual(shape(pr('dev', picked(16))), [
    'chromium 1/3 [16]',
    'chromium 2/3 [16]',
    'chromium 3/3 [16]',
    'mobile [16]',
  ])
})

test('T-65-03 a changed spec also runs in firefox and webkit, alone', () => {
  const changed = [specList(3)[1]]
  const r = pr('dev', picked(3, changed))
  assert.deepEqual(shape(r), [
    'chromium [3]',
    'mobile [3]',
    'firefox [1]',
    'webkit [1]',
  ])
  const firefox = r.matrix.include.find((j) => j.project === 'firefox')
  assert.deepEqual(
    [firefox.browser, firefox.shard, firefox.specs],
    ['firefox', undefined, changed[0]],
  )
  assert.deepEqual(shape(pr('dev', picked(16, changed))).slice(-2), [
    'firefox [1]',
    'webkit [1]',
  ])
})

test('T-65-03 image follows what the change selected', () => {
  assert.equal(pr('dev', picked(3, [], true)).image, true)
})

test('T-65-03 a stacked pull request is affected too', () => {
  const r = pr('step-12-photos', picked(3))
  assert.equal(r.mode, 'affected')
  assert.match(r.reason, /step-12-photos/)
})

test('T-65-03 a pull request to main, a push, and a manual run run everything', () => {
  let called = 0
  const select = () => (called++, picked(3))
  assertFull(plan({ event: 'pull_request', baseRef: 'main', select }))
  assertFull(plan({ event: 'push', baseRef: '', select }))
  assertFull(plan({ event: 'workflow_dispatch', baseRef: '', select }))
  assert.equal(called, 0)
})

test('T-65-03 a failed comparison runs everything and says why', () => {
  const r = plan({
    event: 'pull_request',
    baseRef: 'dev',
    select: () => {
      throw new Error('fatal: no merge base')
    },
  })
  assertFull(r)
  assert.match(r.reason, /comparison failed.*no merge base/)
  assertFull(pr('dev', picked(0)))
})

test('T-65-03 the full matrix keeps the project, browser and shard of the ten jobs of C-OPS-21', () => {
  assert.equal(
    plan({ event: 'push', select: () => null }).matrix.include.length,
    10,
  )
})
