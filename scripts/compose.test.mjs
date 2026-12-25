import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const text = fs.readFileSync(
  fileURLToPath(new URL('../deploy/compose.yaml', import.meta.url)),
  'utf8',
)

// No YAML parser in the repo: cut the text of each service (two-space key under
// `services:`), then look at its own top-level keys (four-space indent).
const block = text.match(/^services:\n((?: {2,}.*\n|\n)*)/m)[1]
const services = {}
for (const part of block.split(/^(?= {2}\w[\w-]*:\n)/m)) {
  const name = part.match(/^ {2}(\w[\w-]*):\n/)?.[1]
  if (name) services[name] = part
}
const key = (svc, k) => services[svc].match(new RegExp(`^ {4}${k}:(.*)`, 'm'))
const mem = (svc) => {
  const m = key(svc, 'mem_limit')?.[1]
    .trim()
    .match(/^(\d+)m$/)
  return m ? Number(m[1]) : undefined
}

const names = ['web', 'api', 'migrate', 'postgres', 'minio']
const longRunning = names.filter((n) => n !== 'migrate')

test('T-50-05 the file has the five services and the project name', () => {
  assert.deepEqual(Object.keys(services).sort(), [...names].sort())
  assert.match(text, /^name: trip-board$/m)
})

// The entries under one four-space key of a service, comments left out.
const entries = (svc, k) =>
  (
    services[svc].match(
      new RegExp(`^ {4}${k}:\\n((?: {6}.*\\n)*)`, 'm'),
    )?.[1] ?? ''
  )
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))

test('T-50-05 only web publishes ports: 80:8080 and 443:8443', () => {
  for (const n of names) {
    assert.equal(!!key(n, 'ports'), n === 'web', `${n} ports`)
  }
  assert.deepEqual(entries('web', 'ports'), ["- '80:8080'", "- '443:8443'"])
})

test('T-58-01 web mounts the certificate folder read-only and gets WEB_ORIGIN only', () => {
  assert.deepEqual(entries('web', 'volumes'), [
    '- /opt/trip-board/tls:/etc/nginx/tls:ro',
  ])
  assert.deepEqual(entries('web', 'environment'), [
    'WEB_ORIGIN: ${WEB_ORIGIN:?WEB_ORIGIN is not set}',
  ])
  assert.match(services.web, /^ {4}read_only: true$/m)
  assert.match(services.web, /^ {4}cap_drop: \[ALL\]$/m)
})

test('T-60-14 api gets DISCORD_BOT_TOKEN, optional, and web does not', () => {
  assert.match(
    services.api,
    /^ {6}DISCORD_BOT_TOKEN: \$\{DISCORD_BOT_TOKEN:-\}$/m,
  )
  assert.doesNotMatch(services.web, /DISCORD_BOT_TOKEN/)
})

// R-79-01: the API never sees the owner's password.
test('T-79-02 only migrate logs in as the owner of the database', () => {
  const url = (svc) => services[svc].match(/^ {6}DATABASE_URL: (.*)$/m)?.[1]
  assert.match(url('api'), /^postgres:\/\/tripboard_api:\$\{API_DB_PASSWORD:\?/)
  assert.match(
    url('migrate'),
    /^postgres:\/\/tripboard:\$\{POSTGRES_PASSWORD:\?/,
  )
  assert.doesNotMatch(services.api, /POSTGRES_PASSWORD/)
  assert.doesNotMatch(services.web, /_PASSWORD/)
  assert.match(
    services.migrate,
    /^ {6}API_DB_PASSWORD: \$\{API_DB_PASSWORD:\?/m,
  )
})

// R-79-04. The stores name no network, so they stay on `default`: a renamed
// one would cut the running api off while `migrate` runs.
test('T-79-02 web shares a network with api only', () => {
  assert.match(text, /^networks:\n {2}front:\n {2}default:\n$/m)
  assert.equal(key('web', 'networks')[1].trim(), '[front]')
  assert.equal(key('api', 'networks')[1].trim(), '[front, default]')
  for (const n of ['migrate', 'postgres', 'minio']) {
    assert.equal(key(n, 'networks'), null, n)
  }
})

test('T-55-06 the api trusts exactly one proxy hop', () => {
  assert.match(services.api, /^ {6}TRUST_PROXY_HOPS: '1'$/m)
})

test('T-50-05 every service has restart, healthcheck and the journald driver', () => {
  for (const n of names) {
    const s = services[n]
    assert.ok(key(n, 'healthcheck'), `${n} healthcheck`)
    assert.ok(key(n, 'restart'), `${n} restart`)
    assert.match(s, /^ {4}logging: \*logging$/m, `${n} logging`)
  }
  assert.match(text, /^x-logging: &logging\n {2}driver: journald$/m)
  // migrate is one-shot (R-50-06): unless-stopped would run it again forever.
  assert.match(services.migrate, /^ {4}restart: 'no'$/m)
  assert.match(services.migrate, /healthcheck:\n {6}disable: true/)
  for (const n of longRunning) {
    assert.match(services[n], /^ {4}restart: unless-stopped$/m, n)
    assert.doesNotMatch(services[n], /disable: true/, `${n} real healthcheck`)
  }
})

test('T-50-05 api, web and migrate are locked down', () => {
  for (const n of ['api', 'web', 'migrate']) {
    const s = services[n]
    assert.match(s, /^ {4}read_only: true$/m, n)
    assert.match(s, /^ {4}cap_drop: \[ALL\]$/m, n)
    assert.match(s, /^ {4}security_opt: \['no-new-privileges:true'\]$/m, n)
    assert.match(s, /^ {4}tmpfs:\n {6}- \/tmp$/m, n)
    assert.match(s, /^ {4}pids_limit: 256$/m, n)
  }
  for (const n of ['postgres', 'minio']) {
    assert.match(services[n], /no-new-privileges:true/, n)
  }
})

test('T-50-05 memory limits are 384/64/256/192 and sum to at most 900 MB', () => {
  assert.deepEqual(
    [mem('api'), mem('web'), mem('postgres'), mem('minio')],
    [384, 64, 256, 192],
  )
  const sum = longRunning.reduce((total, n) => total + mem(n), 0)
  assert.ok(sum <= 900, `sum ${sum}`)
  // The one exception: migrate runs for seconds and has no limit.
  assert.equal(mem('migrate'), undefined)
  assert.match(services.migrate, /No memory limit/)
})

test('T-50-05 wiring: images, volumes, waits and no env_file', () => {
  assert.doesNotMatch(text, /env_file/)
  assert.doesNotMatch(text, /DEV_LOGIN/)
  assert.doesNotMatch(text, /internal: true/)
  for (const n of ['api', 'web', 'migrate']) {
    assert.match(
      services[n],
      /image: ghcr\.io\/oliver122\/trip-board-(api|web):\$\{IMAGE_TAG:\?/,
      n,
    )
  }
  assert.match(
    services.api,
    /migrate:\n\s+condition: service_completed_successfully/,
  )
  assert.match(services.api, /postgres:\n\s+condition: service_healthy/)
  assert.match(services.api, /minio:\n\s+condition: service_healthy/)
  assert.match(services.web, /api:\n\s+condition: service_healthy/)
  assert.match(services.migrate, /postgres:\n\s+condition: service_healthy/)
  // Same volume names as step 49, so no data moves (no custom `name:`).
  assert.match(
    text,
    /^volumes:\n {2}tripboard-postgres:\n {2}tripboard-minio:\n$/m,
  )
  assert.match(text, /@postgres:5432\/tripboard/)
  // R-59-09: MinIO is the default, another provider overrides both.
  assert.match(
    services.api,
    /S3_ENDPOINT: \$\{S3_ENDPOINT:-http:\/\/minio:9000\}/,
  )
  assert.match(
    services.api,
    /S3_SECRET_KEY: \$\{S3_SECRET_KEY:-\$\{MINIO_ROOT_PASSWORD:\?/,
  )
})
