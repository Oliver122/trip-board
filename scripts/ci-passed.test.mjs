import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ciPassed } from './ci-passed.mjs'

const job = (result, outputs = {}) => ({ result, outputs })
const MAIN = 'refs/heads/main'
const DEV = 'refs/heads/dev'
const full = { plan: job('success', { mode: 'full', image: 'true' }) }
const quick = (image) => ({
  plan: job('success', { mode: 'affected', image: String(image) }),
})
const four = (result) => ({
  static: job(result),
  build: job(result),
  e2e: job(result),
  'e2e-report': job(result),
})

test('T-36-03 push, verified, four skipped passes', () => {
  const needs = {
    ...full,
    'pr-verified': job('success', { verified: 'true' }),
    ...four('skipped'),
  }
  assert.equal(ciPassed({ event: 'push', ref: MAIN, needs }).ok, true)
})

test('T-36-03 push, verified, pr-verified failed fails', () => {
  const needs = {
    ...full,
    'pr-verified': job('failure', { verified: 'true' }),
    ...four('skipped'),
  }
  assert.equal(ciPassed({ event: 'push', ref: MAIN, needs }).ok, false)
})

test('T-36-03 push, verified, a test job ran but failed fails', () => {
  const needs = {
    ...full,
    'pr-verified': job('success', { verified: 'true' }),
    ...four('skipped'),
    build: job('failure'),
  }
  assert.equal(ciPassed({ event: 'push', ref: MAIN, needs }).ok, false)
})

test('T-36-03 pull request with one skipped job fails', () => {
  const needs = {
    ...full,
    'pr-verified': job('skipped'),
    ...four('success'),
    build: job('skipped'),
  }
  const r = ciPassed({ event: 'pull_request', needs })
  assert.equal(r.ok, false)
  assert.deepEqual(r.bad, [['build', 'skipped']])
})

test('T-36-03 pull request with all success and a skipped pr-verified passes', () => {
  const needs = { ...full, 'pr-verified': job('skipped'), ...four('success') }
  assert.equal(ciPassed({ event: 'pull_request', needs }).ok, true)
})

test('T-36-03 push, not verified, all success passes', () => {
  const needs = {
    ...full,
    'pr-verified': job('success', { verified: 'false' }),
    ...four('success'),
  }
  assert.equal(ciPassed({ event: 'push', ref: MAIN, needs }).ok, true)
})

test('T-36-03 push, not verified, skipped tests fail', () => {
  const needs = {
    ...full,
    'pr-verified': job('success', { verified: 'false' }),
    ...four('skipped'),
  }
  assert.equal(ciPassed({ event: 'push', ref: MAIN, needs }).ok, false)
})

test('T-50-01 image must succeed on every event, also on a verified push', () => {
  const verified = {
    ...full,
    'pr-verified': job('success', { verified: 'true' }),
    ...four('skipped'),
  }
  assert.equal(
    ciPassed({
      event: 'push',
      ref: MAIN,
      needs: { ...verified, image: job('success') },
    }).ok,
    true,
  )
  for (const result of ['skipped', 'failure', 'cancelled']) {
    const r = ciPassed({
      event: 'push',
      ref: MAIN,
      needs: { ...verified, image: job(result) },
    })
    assert.equal(r.ok, false, result)
    assert.deepEqual(r.bad, [['image', result]])
  }
  const pr = { ...full, 'pr-verified': job('skipped'), ...four('success') }
  assert.equal(
    ciPassed({ event: 'pull_request', needs: { ...pr, image: job('success') } })
      .ok,
    true,
  )
  assert.equal(
    ciPassed({ event: 'pull_request', needs: { ...pr, image: job('skipped') } })
      .ok,
    false,
  )
})

const prRun = (extra) => ({
  'pr-verified': job('skipped'),
  ...four('success'),
  image: job('success'),
  ...extra,
})

test('T-65-05 a skipped image passes only in affected mode with image false', () => {
  const skipped = { image: job('skipped') }
  const ok = (plan, event = 'pull_request', ref = 'refs/pull/1/merge') =>
    ciPassed({ event, ref, needs: prRun({ ...plan, ...skipped }) }).ok
  assert.equal(ok(quick(false)), true)
  assert.equal(ok(quick(true)), false)
  assert.equal(ok(full), false)
  assert.equal(ok({ plan: job('success', { mode: 'affected' }) }), false)
  for (const result of ['failure', 'cancelled']) {
    const r = ciPassed({
      event: 'pull_request',
      needs: prRun({ ...quick(false), image: job(result) }),
    })
    assert.equal(r.ok, false, result)
  }
  assert.equal(
    ciPassed({ event: 'pull_request', needs: prRun(quick(false)) }).ok,
    true,
  )
})

test('T-65-05 a failed, skipped, cancelled or missing plan fails', () => {
  for (const result of ['failure', 'skipped', 'cancelled']) {
    const r = ciPassed({
      event: 'pull_request',
      needs: prRun({ plan: job(result, { mode: 'full', image: 'true' }) }),
    })
    assert.deepEqual(r.bad, [['plan', result]], result)
  }
  const { plan, ...rest } = prRun(full)
  assert.equal(plan.result, 'success')
  assert.equal(ciPassed({ event: 'pull_request', needs: rest }).ok, false)
})

test('T-65-05 a skipped pr-verified passes on a push to dev and fails on one to main', () => {
  const needs = {
    ...full,
    'pr-verified': job('skipped'),
    ...four('success'),
    image: job('success'),
  }
  assert.equal(ciPassed({ event: 'push', ref: DEV, needs }).ok, true)
  const r = ciPassed({ event: 'push', ref: MAIN, needs })
  assert.deepEqual(r.bad, [['pr-verified', 'skipped']])
  assert.equal(
    ciPassed({
      event: 'push',
      ref: DEV,
      needs: { ...needs, 'pr-verified': job('failure') },
    }).ok,
    false,
  )
  assert.equal(
    ciPassed({ event: 'workflow_dispatch', ref: MAIN, needs }).ok,
    true,
  )
})

test('T-65-05 a skipped static or e2e fails in both modes', () => {
  for (const plan of [full, quick(false)]) {
    for (const name of ['static', 'e2e', 'build', 'e2e-report']) {
      const r = ciPassed({
        event: 'pull_request',
        needs: prRun({ ...plan, [name]: job('skipped') }),
      })
      assert.deepEqual(r.bad, [[name, 'skipped']], name)
    }
  }
})
