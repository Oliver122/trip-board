import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  databaseName,
  isStepBucket,
  parseEnv,
  ports,
  readEnv,
  stepBucket,
  stepDatabase,
  stepEnv,
} from './env.mjs'

const root = path.resolve(fileURLToPath(import.meta.url), '../../..')

const SECRET = 'SAMPLE-secret-value-4711'
const MAIN = [
  '# Local settings',
  `DATABASE_URL=postgres://tripboard:${SECRET}@localhost:5432/tripboard`,
  'WEB_PORT=5180',
  'S3_ENDPOINT=http://localhost:9000',
  `S3_SECRET_KEY=${SECRET}-s3`,
  'WEB_ORIGIN=http://127.0.0.1:5180',
  'S3_BUCKET=tripboard',
  '',
  'EXTRA="keep me" # and this',
  '',
].join('\n')

const OWN = [
  'DATABASE_URL',
  'S3_BUCKET',
  'WEB_PORT',
  'API_PORT',
  'WEB_ORIGIN',
  'COMPOSE_PROJECT_NAME',
]

test('T-66-07 replaces exactly the six values and adds the missing ones', () => {
  const text = stepEnv(MAIN, '66')
  const before = parseEnv(MAIN)
  const after = parseEnv(text)
  assert.equal(
    after.DATABASE_URL,
    `postgres://tripboard:${SECRET}@localhost:5432/tripboard_s66`,
  )
  assert.equal(after.S3_BUCKET, 'tripboard-s66')
  assert.equal(after.WEB_PORT, '5266')
  assert.equal(after.API_PORT, '4266')
  assert.equal(after.WEB_ORIGIN, 'http://127.0.0.1:5266')
  assert.equal(after.COMPOSE_PROJECT_NAME, 'trip-board')
  for (const key of Object.keys(before))
    if (!OWN.includes(key)) assert.equal(after[key], before[key], key)
  assert.deepEqual(
    Object.keys(after).filter((key) => !Object.hasOwn(before, key)),
    ['API_PORT', 'COMPOSE_PROJECT_NAME'],
  )
})

test('T-66-07 keeps comments, blank lines, order and other lines unchanged', () => {
  const kept = (text) =>
    text
      .split('\n')
      .filter((line) => !OWN.some((k) => line.startsWith(`${k}=`)))
      .join('\n')
      .trimEnd()
  const lines = stepEnv(MAIN, '07').split('\n')
  assert.equal(kept(stepEnv(MAIN, '07')), kept(MAIN))
  assert.equal(lines[0], '# Local settings')
  assert.ok(lines.includes('EXTRA="keep me" # and this'))
  assert.ok(stepEnv(MAIN, '07').endsWith('\n'))
})

test('T-66-07 refuses a database or storage host that is not on this machine', () => {
  const remote = (key, url) =>
    MAIN.split('\n')
      .map((line) => (line.startsWith(`${key}=`) ? `${key}=${url}` : line))
      .join('\n')
  for (const [key, url] of [
    ['DATABASE_URL', `postgres://tripboard:${SECRET}@db.example.org:5432/x`],
    ['S3_ENDPOINT', 'https://s3.example.org'],
  ])
    assert.throws(
      () => stepEnv(remote(key, url), '66'),
      (error) => error.message.includes(key) && !error.message.includes(SECRET),
    )
})

test('T-66-07 no secret of a sample file is in what stepEnv throws', () => {
  const broken = MAIN.replace('localhost:5432', 'db.example.org:5432')
  try {
    stepEnv(broken, '66')
    assert.fail('should throw')
  } catch (error) {
    assert.ok(!String(error.stack).includes(SECRET))
  }
})

test('T-66-08 ports: the environment wins over .env, then 5180 and 4080', () => {
  assert.deepEqual(ports({}), { web: 5180, api: 4080 })
  assert.deepEqual(ports({ WEB_PORT: '', API_PORT: '' }, {}), {
    web: 5180,
    api: 4080,
  })
  const file = { WEB_PORT: '5266', API_PORT: '4266' }
  assert.deepEqual(ports({}, file), { web: 5266, api: 4266 })
  assert.deepEqual(ports({ WEB_PORT: '6000' }, file), { web: 6000, api: 4266 })
  assert.deepEqual(ports({ WEB_PORT: '6000', API_PORT: '7000' }, file), {
    web: 6000,
    api: 7000,
  })
})

test('T-66-08 a step .env gives its ports, and none gives today', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-env-'))
  try {
    assert.deepEqual(readEnv(dir), {})
    assert.deepEqual(ports({}, readEnv(dir)), { web: 5180, api: 4080 })
    fs.writeFileSync(path.join(dir, '.env'), stepEnv(MAIN, '66'))
    assert.deepEqual(ports({}, readEnv(dir)), { web: 5266, api: 4266 })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('T-66-08 bucket and database names of a step', () => {
  assert.equal(stepDatabase('66'), 'tripboard_s66')
  assert.equal(stepBucket('66'), 'tripboard-s66')
  assert.equal(
    databaseName(`postgres://u:p@localhost/tripboard_s66`),
    'tripboard_s66',
  )
  assert.ok(isStepBucket('tripboard-s66', '66'))
  assert.ok(isStepBucket('tripboard-test-tripboard-s66', '66'))
  assert.ok(!isStepBucket('tripboard-test', '66'))
  assert.ok(!isStepBucket('tripboard-test-tripboard-s67', '66'))
})

function* testFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* testFiles(file)
    else if (entry.name.endsWith('.test.ts')) yield file
  }
}

test('T-66-08 no fixed test bucket name is left outside testBucket()', () => {
  const found = []
  for (const file of testFiles(path.join(root, 'apps/api/src'))) {
    // The helper's own test talks about the names.
    if (file.endsWith('test-bucket.test.ts')) continue
    const text = fs
      .readFileSync(file, 'utf8')
      .replace(/testBucket\(\s*'[^']*'\s*\)/g, '')
    for (const match of text.matchAll(/'(tripboard-[a-z-]*test)'/g))
      found.push(`${path.relative(root, file)}: ${match[1]}`)
  }
  assert.deepEqual(found, [])
})

test('T-66-08 the guard sees the tests that write to MinIO', () => {
  const users = [...testFiles(path.join(root, 'apps/api/src'))].filter((file) =>
    fs.readFileSync(file, 'utf8').includes('testBucket('),
  )
  assert.ok(users.length >= 13, `only ${users.length} files use testBucket`)
})
