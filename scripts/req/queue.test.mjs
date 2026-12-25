import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  buildQueue,
  checkState,
  mergeJson,
  resolveMechanical,
} from './queue.mjs'

// Without inherited GIT_* variables, so the fixture never touches this repo.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
)

const pr = (number, headRefName, extra = {}) => ({
  number,
  headRefName,
  title: headRefName,
  url: `https://example.test/${number}`,
  baseRefName: 'main',
  isDraft: false,
  isCrossRepository: false,
  author: { login: 'me' },
  ...extra,
})

function plan(prs, { only = [], depends = {}, dev = [], merged = [] } = {}) {
  const { queue, held } = buildQueue(prs, {
    owner: 'me',
    only,
    dependsOf: (p) => depends[p.number] ?? [],
    onDev: (step) => dev.includes(step),
    baseMerged: (branch) => merged.includes(branch),
  })
  return {
    order: queue.map((q) => q.pr),
    held: Object.fromEntries(held.map((h) => [h.pr, h.reason])),
  }
}

test('T-54-01 order follows bases and step dependencies, ties by number', () => {
  const prs = [
    pr(4, 'step-91-a'),
    pr(3, 'step-92-b'),
    pr(2, 'task-c', { baseRefName: 'step-91-a' }),
    pr(1, 'step-93-d'),
    pr(5, 'step-94-e', { baseRefName: 'step-80-old' }),
    pr(6, 'step-95-f', { baseRefName: 'dev' }),
  ]
  const { order, held } = plan(prs, {
    depends: { 1: ['92', '50'] },
    dev: ['50'],
    merged: ['step-80-old'],
  })
  assert.deepEqual(order, [3, 1, 4, 2, 5, 6])
  assert.deepEqual(held, {})
})

test('T-54-01 pull requests that must not be merged are held', () => {
  const { order, held } = plan(
    [
      pr(1, 'step-91-a', { isDraft: true }),
      pr(2, 'step-92-b', { baseRefName: 'step-91-a' }),
      pr(3, 'step-93-c', { isCrossRepository: true }),
      pr(4, 'step-94-d', { author: { login: 'other' } }),
      pr(5, 'step-95-e', { baseRefName: 'gone' }),
      pr(6, 'step-96-f'),
      pr(7, 'step-97-g'),
      pr(8, 'step-98-h'),
      pr(9, 'dependabot/npm'),
      pr(10, 'task-ok'),
    ],
    { depends: { 6: ['70'], 7: ['98'], 8: ['97'] } },
  )
  assert.deepEqual(order, [10])
  assert.match(held[1], /draft/)
  assert.match(held[2], /waits for #1/)
  assert.match(held[3], /fork/)
  assert.match(held[4], /author/)
  assert.match(held[5], /base gone/)
  assert.match(held[6], /step 70, which is not on dev/)
  assert.match(held[7], /waits for #8/)
  assert.match(held[8], /waits for #7/)
  assert.equal(held[9], undefined)
})

test('T-80-02 a Dependabot pull request is never queued on its own', () => {
  const author = { is_bot: true, login: 'app/dependabot' }
  const prs = [
    pr(1, 'dependabot/npm_and_yarn/npm-small-1', { author }),
    pr(2, 'step-91-a'),
  ]
  assert.deepEqual(plan(prs), { order: [2], held: {} })
})

test('T-65-06 a release candidate is never queued and is held when asked for', () => {
  const prs = [
    pr(1, 'step-91-a'),
    pr(2, 'rc-2026-12-23'),
    pr(3, 'rc-2026-12-24-2', { baseRefName: 'main' }),
  ]
  assert.deepEqual(plan(prs), { order: [1], held: {} })
  const { order, held } = plan(prs, { only: ['#2', '#3', '#1'] })
  assert.deepEqual(order, [1])
  assert.deepEqual(held, {
    2: 'is a release candidate',
    3: 'is a release candidate',
  })
})

test('T-54-01 arguments limit the queue', () => {
  const prs = [pr(1, 'step-91-a'), pr(2, 'fix-b'), pr(3, 'step-93-c')]
  assert.deepEqual(plan(prs, { only: ['93', '#2'] }).order, [2, 3])
})

test('T-54-02 locale keys merge three ways', () => {
  const base = { nav: { a: 'A', b: 'B', gone: 'x' }, same: '1' }
  const ours = { nav: { a: 'A2', b: 'B', gone: 'x', c: 'C' }, same: '1' }
  const theirs = { nav: { a: 'A', b: 'B2', d: 'D' }, same: '1' }
  assert.deepEqual(mergeJson(base, ours, theirs), {
    value: { nav: { a: 'A2', b: 'B2', c: 'C', d: 'D' }, same: '1' },
    conflicts: [],
  })
  assert.deepEqual(
    mergeJson({ n: { a: '1' } }, { n: { a: '2' } }, { n: { a: '3' } })
      .conflicts,
    ['n.a'],
  )
  // Deleted on one side, changed on the other.
  assert.deepEqual(mergeJson({ a: '1' }, {}, { a: '2' }).conflicts, ['a'])
})

test('T-54-03 resolve settles the mechanical conflicts only', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'req-queue-'))
  const git = (...args) =>
    spawnSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args],
      { cwd, env, encoding: 'utf8' },
    )
  const en = 'apps/web/src/locales/en/common.json'
  const de = 'apps/web/src/locales/de/common.json'
  const commit = (files) => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
      fs.writeFileSync(path.join(cwd, file), text)
      git('add', '--', file)
    }
    assert.equal(git('commit', '-m', 'x').status, 0)
  }
  const json = (o) => `${JSON.stringify(o, null, 2)}\n`
  const files = (name) => ({
    'requirements/INDEX.md': `${name}\n`,
    [en]: json({ z: 'last', [name]: name }),
    [de]: json({ z: name }),
    'code.ts': `${name}\n`,
  })
  try {
    git('init', '-b', 'main')
    commit({ ...files('base'), [en]: json({ z: 'last' }) })
    git('checkout', '-b', 'feature')
    commit(files('feature'))
    git('checkout', 'main')
    commit(files('main'))
    git('checkout', 'feature')
    assert.notEqual(git('merge', 'main').status, 0)

    const { resolved, remaining } = resolveMechanical(cwd)
    assert.deepEqual(resolved.sort(), [en, 'requirements/INDEX.md'])
    assert.deepEqual(remaining, [
      { file: de, keys: ['z'] },
      { file: 'code.ts' },
    ])
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cwd, en), 'utf8')), {
      z: 'last',
      main: 'main',
      feature: 'feature',
    })
    assert.deepEqual(
      git('diff', '--name-only', '--diff-filter=U').stdout.trim().split('\n'),
      [de, 'code.ts'],
    )
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
})

test('T-54-04 a check is green only when its latest run succeeded', () => {
  const done = (conclusion, hour) => ({
    status: 'completed',
    conclusion,
    started_at: `2026-01-01T${hour}:00:00Z`,
    completed_at: `2026-01-01T${hour}:30:00Z`,
  })
  const state = (runs, after) => checkState(runs, after).state
  assert.equal(state([]), 'pending')
  assert.equal(
    state([{ status: 'in_progress', started_at: '2026-01-01T10:00:00Z' }]),
    'pending',
  )
  assert.equal(state([done('success', '10')]), 'green')
  assert.equal(state([done('failure', '10')]), 'red')
  assert.equal(state([done('skipped', '10')]), 'red')
  assert.equal(state([done('failure', '10'), done('success', '11')]), 'green')
  assert.equal(
    state([done('failure', '10')], '2026-01-01T10:45:00Z'),
    'pending',
  )
})
