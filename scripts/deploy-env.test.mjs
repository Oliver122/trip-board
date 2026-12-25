// Tests of scripts/write-deploy-env.sh (R-50-06, R-50-08).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./write-deploy-env.sh', import.meta.url))
const example = readFileSync(
  fileURLToPath(new URL('../.env.example', import.meta.url)),
  'utf8',
)
const exampleValue = (key) => new RegExp(`^${key}=(.*)$`, 'm').exec(example)[1]

const good = {
  WEB_ORIGIN: 'https://trip.example.com',
  DISCORD_CLIENT_ID: 'discord-id-4711',
  DISCORD_CLIENT_SECRET: 'sekret-discord-8f3a',
  AUTH_SECRET: 'sekret-auth-91cc',
  POSTGRES_PASSWORD: 'pg-sekret_1.2~3',
  API_DB_PASSWORD: 'api-sekret_4.5~6',
  MINIO_ROOT_PASSWORD: 'minio-sekret-77de',
  GHCR_READ_TOKEN: 'ghp_sekretToken0123',
}
const connection = {
  DEPLOY_HOST: 'example.invalid',
  DEPLOY_USER: 'deploy',
  DEPLOY_SSH_PRIVATE_KEY: 'sekret-private-key-body',
  DEPLOY_KNOWN_HOSTS: 'example.invalid ssh-ed25519 AAAAhostkey',
}

let work
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'tb-wde-'))
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

function run(env, args = []) {
  return spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: work, RUNNER_TEMP: work, ...env },
  })
}
const output = (r) => `${r.stdout}${r.stderr}`
const allValues = (env) => Object.values(env).filter((v) => v.length > 6)

test('T-50-06 a complete CI environment writes the key, known_hosts and server.env', () => {
  const r = run({ ...connection, ...good })
  assert.equal(r.status, 0, output(r))
  assert.equal(statSync(join(work, 'deploy_key')).mode & 0o777, 0o600)
  assert.equal(statSync(join(work, 'server.env')).mode & 0o777, 0o600)
  assert.equal(statSync(join(work, '.ssh/known_hosts')).mode & 0o777, 0o600)
  assert.match(readFileSync(join(work, 'deploy_key'), 'utf8'), /sekret-private/)
  const keys = readFileSync(join(work, 'server.env'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('=')[0])
  assert.deepEqual(keys.sort(), Object.keys(good).sort())
  for (const value of allValues({ ...connection, ...good })) {
    assert.ok(!output(r).includes(value), 'no value in the output')
  }
})

for (const key of Object.keys(good)) {
  test(`T-50-06 exits 1 naming ${key} when it is missing`, () => {
    const env = { ...connection, ...good }
    delete env[key]
    const r = run(env)
    assert.equal(r.status, 1)
    assert.match(r.stderr, new RegExp(`\\b${key}\\b`))
    for (const value of allValues(env)) assert.ok(!output(r).includes(value))
  })
}

test('T-50-06 exits 1 naming the connection key that is missing', () => {
  for (const key of Object.keys(connection)) {
    const env = { ...connection, ...good, [key]: '  ' }
    const r = run(env)
    assert.equal(r.status, 1, key)
    assert.match(r.stderr, new RegExp(`\\b${key}\\b`))
  }
})

for (const key of ['POSTGRES_PASSWORD', 'MINIO_ROOT_PASSWORD']) {
  test(`T-50-06 exits 1 naming ${key} when it equals the .env.example value`, () => {
    const dflt = exampleValue(key)
    assert.ok(dflt, '.env.example has a default')
    const r = run({ ...connection, ...good, [key]: dflt })
    assert.equal(r.status, 1)
    assert.match(r.stderr, new RegExp(`\\b${key}\\b`))
    assert.ok(!output(r).includes(dflt), 'the value is not printed')
  })
}

for (const key of ['POSTGRES_PASSWORD', 'API_DB_PASSWORD']) {
  test(`T-50-06 T-79-03 exits 1 when ${key} has a character that breaks a URL`, () => {
    for (const bad of [
      'a/b',
      'a@b',
      'a:b',
      'a b',
      'a#b',
      'a%40',
      'a?b',
      "a'b",
    ]) {
      const r = run({ ...connection, ...good, [key]: bad })
      assert.equal(r.status, 1, bad)
      assert.match(r.stderr, new RegExp(`\\b${key}\\b`))
    }
  })
}

test('T-79-03 a missing API_DB_PASSWORD is named, no value is printed and nothing is written', () => {
  const env = { ...connection, ...good, API_DB_PASSWORD: ' ' }
  const r = run(env)
  assert.equal(r.status, 1)
  assert.match(
    r.stderr,
    /Missing required production settings: API_DB_PASSWORD$/m,
  )
  for (const value of allValues(env)) assert.ok(!output(r).includes(value))
  assert.throws(() => statSync(join(work, 'server.env')))
  assert.throws(() => statSync(join(work, 'deploy_key')))
})

test('T-79-03 the API may not get the password of the owner', () => {
  const same = good.POSTGRES_PASSWORD
  const r = run({ ...connection, ...good, API_DB_PASSWORD: same })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /API_DB_PASSWORD must differ from POSTGRES_PASSWORD/)
  assert.ok(!output(r).includes(same))
})

test('T-50-06 exits 1 naming the key when a value contains a newline', () => {
  for (const key of [...Object.keys(good), 'ADMIN_DISCORD_IDS']) {
    if (/^(POSTGRES|API_DB)_PASSWORD$/.test(key)) continue
    const r = run({ ...connection, ...good, [key]: 'one\nCOMPOSE_FILE=/x' })
    assert.equal(r.status, 1, key)
    assert.match(r.stderr, new RegExp(`\\b${key}\\b`))
    assert.ok(!output(r).includes('COMPOSE_FILE'))
  }
})

test('T-22-03 DEV_LOGIN and unknown keys are never written', () => {
  const r = run({
    ...connection,
    ...good,
    DEV_LOGIN: '1',
    DATABASE_URL: 'postgres://x',
  })
  assert.equal(r.status, 0, output(r))
  const written = readFileSync(join(work, 'server.env'), 'utf8')
  assert.doesNotMatch(written, /DEV_LOGIN|DATABASE_URL/)
  // R-59-09: unset S3 provider settings are left out, so MinIO stays.
  assert.doesNotMatch(written, /S3_SECRET_KEY|S3_ENDPOINT/)
})

test('R-59-09 the S3 provider settings are written, and the server accepts them', () => {
  const provider = {
    S3_ENDPOINT: 'https://s3.example.org',
    S3_SECRET_KEY: 'sekret-s3-5512',
  }
  const out = join(work, 'server.env')
  const r = run({ ...good, ...provider }, ['--server-env', out])
  assert.equal(r.status, 0, output(r))
  assert.ok(!output(r).includes(provider.S3_SECRET_KEY))
  const written = readFileSync(out, 'utf8')
  assert.match(written, /^S3_ENDPOINT='https:\/\/s3\.example\.org'$/m)
  assert.match(written, /^S3_SECRET_KEY='sekret-s3-5512'$/m)
  const server = readFileSync(
    fileURLToPath(new URL('../deploy/trip-board-deploy', import.meta.url)),
    'utf8',
  )
  const allowed = /^allowed="([^"]*)"$/m.exec(server)[1].split(/\s+/)
  for (const key of Object.keys(provider)) assert.ok(allowed.includes(key), key)
})

test('T-60-14 the bot token is written and the server accepts it', () => {
  const token = 'sekret-bot-token-7781'
  const out = join(work, 'server.env')
  const r = run({ ...good, DISCORD_BOT_TOKEN: token }, ['--server-env', out])
  assert.equal(r.status, 0, output(r))
  assert.ok(!output(r).includes(token))
  assert.match(
    readFileSync(out, 'utf8'),
    /^DISCORD_BOT_TOKEN='sekret-bot-token-7781'$/m,
  )
  const server = readFileSync(
    fileURLToPath(new URL('../deploy/trip-board-deploy', import.meta.url)),
    'utf8',
  )
  const allowed = /^allowed="([^"]*)"$/m.exec(server)[1].split(/\s+/)
  assert.ok(allowed.includes('DISCORD_BOT_TOKEN'))
  const ci = readFileSync(
    fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
    'utf8',
  )
  assert.ok(ci.includes('DISCORD_BOT_TOKEN: ${{ secrets.DISCORD_BOT_TOKEN }}'))
})

test('T-50-06 --server-env writes only the server .env and needs no connection settings', () => {
  const out = join(work, 'out.env')
  const r = run(good, ['--server-env', out])
  assert.equal(r.status, 0, output(r))
  assert.equal(statSync(out).mode & 0o777, 0o600)
  assert.match(
    readFileSync(out, 'utf8'),
    /^WEB_ORIGIN='https:\/\/trip\.example\.com'$/m,
  )
  assert.throws(() => statSync(join(work, 'deploy_key')))
  const missing = { ...good }
  delete missing.AUTH_SECRET
  const m = run(missing, ['--server-env', out])
  assert.equal(m.status, 1)
  assert.match(m.stderr, /AUTH_SECRET/)
  assert.equal(run(good, ['--server-env']).status, 1)
})

const dockerOk =
  spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' }).status === 0
const skip = dockerOk
  ? false
  : process.env.CI
    ? false
    : 'docker compose is not usable'

test('T-50-06 docker compose reads every value back exactly', { skip }, () => {
  const tricky = {
    ...good,
    AUTH_SECRET: 'a$b ${HOME} #not-a-comment "dq" back\\slash $$ x',
    DISCORD_CLIENT_SECRET: "it's got 'single' quotes and $dollar",
    ADMIN_DISCORD_IDS: '1, 2 ,3',
    NOMINATIM_USER_AGENT: 'TripBoard/0.1 (me@example.com) #1 \\n',
    ADMIN_DISCORD_WEBHOOK_URL:
      'https://discord.test/api/webhooks/1/a-b_c?x=1&y=$z',
    S3_BUCKET: '"""',
    S3_REGION: "'",
    COMMONS_BASE_URL: '\\',
    S3_ACCESS_KEY: '${UNSET:-fallback}',
  }
  const out = join(work, 'server.env')
  const r = run(tricky, ['--server-env', out])
  assert.equal(r.status, 0, output(r))
  const keys = Object.keys(tricky)
  writeFileSync(
    join(work, 'compose.yaml'),
    [
      'services:',
      '  probe:',
      '    image: scratch',
      '    environment:',
      ...keys.map((k) => `      ${k}: \${${k}:?missing}`),
      '',
    ].join('\n'),
  )
  const config = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      'tb50-w3-roundtrip',
      '-f',
      join(work, 'compose.yaml'),
      '--project-directory',
      work,
      '--env-file',
      out,
      'config',
      '--format',
      'json',
    ],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: work } },
  )
  assert.equal(config.status, 0, config.stderr)
  const env = JSON.parse(config.stdout).services.probe.environment
  // `config` prints every literal dollar sign twice.
  for (const key of keys)
    assert.equal(env[key].replaceAll('$$', '$'), tricky[key], key)
})
