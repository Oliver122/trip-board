// Tests of deploy/trip-board-deploy with stub docker and sudo programs on PATH (R-50-08, R-69-01).
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { Buffer } from 'node:buffer'
import { URL, fileURLToPath } from 'node:url'

const script = fileURLToPath(
  new URL('../deploy/trip-board-deploy', import.meta.url),
)
const sha = (n) =>
  String(n)
    .repeat(40)
    .slice(0, 40)
    .replace(/./g, (c) => c)
const sha1 = 'a'.repeat(40)
const token = 'ghp_SECRETtoken0123456789'

const dockerStub = `#!/bin/sh
echo "docker $*" >> "$STUB_LOG"
case "$1" in
  login) cat > "$STUB_DIR/login-stdin"; echo "$DOCKER_CONFIG" > "$STUB_DIR/docker-config" ;;
  image)
    case "$2" in
      inspect) echo "$STUB_LABEL" ;;
      ls) cat "$STUB_IMAGES" ;;
      rm) [ "$STUB_FAIL" = imagerm ] && exit 1 ;;
    esac ;;
  volume) [ "$STUB_FAIL" = volumes ] && exit 1; echo other_volume; cat "$STUB_DIR/volumes" 2>/dev/null ;;
  compose)
    case " $* " in
      *" ps "*) [ "$STUB_FAIL" = stopped ] || echo pgcontainer ;;
      *" pg_dump "*)
        [ "$STUB_FAIL" = dumpempty ] && exit 0
        echo "a dump"
        [ "$STUB_FAIL" = dump ] && { echo "disk full" >&2; exit 1; } ;;
      *" pg_restore "*)
        cat > "$STUB_DIR/listed"
        [ "$STUB_FAIL" = dumpunreadable ] && { echo "not an archive" >&2; exit 1; } ;;
      *" run "*) [ "$STUB_FAIL" = migrate ] && { echo "migration broke" >&2; exit 1; } ;;
      *" up "*) [ "$STUB_FAIL" = up ] && exit 1 ;;
    esac ;;
esac
exit 0
`
// The real sudo resets the environment. This one runs the script as "root" through the test hook.
const sudoStub = `#!/bin/sh
echo "sudo $*" >> "$STUB_LOG"
TRIP_BOARD_EUID=0 exec "$@"
`

let work
let bin
let dir
let state
const compose = 'name: trip-board\nservices: {}\n'
const composeSha = createHash('sha256').update(compose).digest('hex')

function envFile(extra = '') {
  return [
    "WEB_ORIGIN='http://203.0.113.9'",
    "DISCORD_CLIENT_ID='id'",
    "DISCORD_CLIENT_SECRET='secret'",
    "AUTH_SECRET='auth'",
    "POSTGRES_PASSWORD='pg'",
    "MINIO_ROOT_PASSWORD='minio'",
    `GHCR_READ_TOKEN='${token}'`,
    '# a comment',
    '',
    extra,
  ]
    .filter((l, i, a) => l || i < a.length - 1)
    .join('\n')
    .concat('\n')
}

function makeTar(files, { link } = {}) {
  const src = mkdtempSync(join(work, 'src-'))
  for (const [name, body] of Object.entries(files)) {
    if (link === name) symlinkSync('/etc/passwd', join(src, name))
    else writeFileSync(join(src, name), body)
  }
  return execFileSync('tar', ['-cf', '-', '-C', src, ...Object.keys(files)])
}

const goodTar = (env = envFile(), yaml = compose) =>
  makeTar({ 'compose.yaml': yaml, '.env': env })

function images(shas) {
  const lines = ['postgres:16', 'ghcr.io/oliver122/trip-board-api:main']
  for (const s of shas) {
    lines.push(`ghcr.io/oliver122/trip-board-api:${s}`)
    lines.push(`ghcr.io/oliver122/trip-board-web:${s}`)
  }
  writeFileSync(join(work, 'images'), lines.join('\n') + '\n')
}

function run({ args = [sha1], input = goodTar(), env = {}, label } = {}) {
  return spawnSync('bash', [script, ...args], {
    input,
    encoding: 'buffer',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: work,
      TRIP_BOARD_DIR: dir,
      TRIP_BOARD_STATE: state,
      STUB_LOG: join(work, 'calls'),
      STUB_DIR: work,
      STUB_IMAGES: join(work, 'images'),
      STUB_LABEL: label ?? composeSha,
      STUB_FAIL: '',
      ...env,
    },
  })
}

const text = (r) => `${r.stdout}${r.stderr}`
const calls = () =>
  existsSync(join(work, 'calls'))
    ? readFileSync(join(work, 'calls'), 'utf8').trim().split('\n')
    : []
const snapshot = () =>
  existsSync(dir)
    ? readdirSync(dir)
        .sort()
        .map((n) => `${n}:${readFileSync(join(dir, n), 'utf8')}`)
        .join('|')
    : ''

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'tb-deploy-'))
  bin = join(work, 'bin')
  dir = join(work, 'opt')
  state = join(work, 'state')
  mkdirSync(bin)
  writeFileSync(join(bin, 'docker'), dockerStub)
  writeFileSync(join(bin, 'sudo'), sudoStub)
  chmodSync(join(bin, 'docker'), 0o755)
  chmodSync(join(bin, 'sudo'), 0o755)
  images([])
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

function seedInstalled() {
  mkdirSync(dir)
  writeFileSync(join(dir, 'compose.yaml'), 'old compose\n')
  writeFileSync(join(dir, '.env'), "GHCR_READ_TOKEN='old'\n")
  writeFileSync(join(dir, 'IMAGE_TAG'), `IMAGE_TAG=${'0'.repeat(40)}\n`)
}

test('T-50-07 a full SHA runs login, pull, migrate, up and prune in that order', () => {
  const r = run()
  assert.equal(r.status, 0, text(r))
  const log = calls()
  const index = (re) => log.findIndex((l) => re.test(l))
  const order = [
    /^sudo .* a{40}$/,
    /^docker login ghcr\.io .*--password-stdin/,
    /^docker pull .*trip-board-api:a{40}$/,
    /^docker pull .*trip-board-web:a{40}$/,
    /^docker image inspect /,
    /^docker compose -p trip-board .* run --rm migrate$/,
    /^docker compose -p trip-board .* up -d --remove-orphans$/,
    /^docker image ls /,
  ]
  const at = order.map(index)
  assert.ok(
    at.every((i) => i >= 0),
    `all steps ran: ${log.join('\n')}`,
  )
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    'in order',
  )
  for (const l of log.filter((x) => x.includes('docker compose'))) {
    assert.match(l, /-f \S+compose\.yaml/)
    assert.match(l, /--project-directory \S+/)
    assert.match(l, /--env-file \S+\.env --env-file \S+IMAGE_TAG/)
  }
  assert.equal(
    readFileSync(join(dir, 'IMAGE_TAG'), 'utf8'),
    `IMAGE_TAG=${sha1}\n`,
  )
  assert.equal(readFileSync(join(dir, 'compose.yaml'), 'utf8'), compose)
  assert.equal(statSync(join(dir, '.env')).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(dir).sort(), [
    '.env',
    'IMAGE_TAG',
    'compose.yaml',
  ])
  assert.equal(readFileSync(join(state, 'deployed'), 'utf8'), `${sha1}\n`)
})

test('T-50-07 the allowed request forms and every refused one', () => {
  const ok = run({
    args: [],
    env: { SSH_ORIGINAL_COMMAND: `trip-board-deploy ${sha1}` },
  })
  assert.equal(ok.status, 0, text(ok))
  const bare = run({ args: [], env: { SSH_ORIGINAL_COMMAND: sha1 } })
  assert.equal(bare.status, 0, text(bare))
  rmSync(join(work, 'calls'))

  const bad = [
    { args: ['main'] },
    { args: ['abc1234'] },
    { args: ['A'.repeat(40)] },
    { args: ['a'.repeat(39)] },
    { args: ['a'.repeat(41)] },
    { args: ['; rm -rf /'] },
    { args: [`${sha1}; id`] },
    { args: [`${sha1}\n`] },
    { args: ['\u001b[31mx\u0007'] },
    { args: [sha1, sha1] },
    { args: [] },
    { args: [], env: { SSH_ORIGINAL_COMMAND: 'ls' } },
    { args: [], env: { SSH_ORIGINAL_COMMAND: `${sha1} extra` } },
    { args: [], env: { SSH_ORIGINAL_COMMAND: `trip-board-deploy ${sha1};id` } },
    { args: [], env: { SSH_ORIGINAL_COMMAND: `trip-board-deploy  ${sha1}` } },
  ]
  for (const b of bad) {
    const r = run(b)
    assert.equal(r.status, 1, `${JSON.stringify(b)}: ${text(r)}`)
    assert.ok(
      ![...text(r)].some((c) => c.charCodeAt(0) < 32 && c.charCodeAt(0) !== 10),
      'no raw control characters',
    )
  }
  assert.deepEqual(calls(), [], 'no docker or sudo call for a refused request')
})

test('T-50-07 a failing migrate stops before up, names migrate and changes nothing', () => {
  seedInstalled()
  const before = snapshot()
  const r = run({ env: { STUB_FAIL: 'migrate' } })
  assert.notEqual(r.status, 0)
  assert.match(text(r), /step 'migrate' failed/)
  assert.ok(!calls().some((l) => /\bup\b/.test(l)), 'no up call')
  assert.equal(snapshot(), before)
  assert.ok(!existsSync(join(state, 'deployed')))
})

test('T-50-07 a failing up names start', () => {
  const r = run({ env: { STUB_FAIL: 'up' } })
  assert.notEqual(r.status, 0)
  assert.match(text(r), /step 'start' failed/)
})

test('T-50-07 a compose.yaml that differs from the image label stops before migrate', () => {
  seedInstalled()
  const before = snapshot()
  const r = run({ label: 'f'.repeat(64) })
  assert.notEqual(r.status, 0)
  assert.match(text(r), /step 'verify'|compose\.yaml does not match/)
  assert.ok(
    !calls().some((l) => /compose/.test(l) && /\brun\b/.test(l)),
    'no migrate',
  )
  assert.equal(snapshot(), before)
  const none = run({ label: '' })
  assert.notEqual(none.status, 0, 'an image without the label is refused')
})

test('T-50-07 a link, an extra file or a wrong name in the tar is refused', () => {
  seedInstalled()
  const before = snapshot()
  const cases = {
    symlink: makeTar(
      { 'compose.yaml': compose, '.env': envFile() },
      { link: 'compose.yaml' },
    ),
    extra: makeTar({ 'compose.yaml': compose, '.env': envFile(), 'x.sh': 'x' }),
    missing: makeTar({ 'compose.yaml': compose }),
    garbage: Buffer.from('this is not a tar file'.repeat(40)),
  }
  for (const [name, input] of Object.entries(cases)) {
    const r = run({ input })
    assert.notEqual(r.status, 0, name)
    assert.equal(snapshot(), before, name)
  }
  const big = run({ input: Buffer.alloc(1024 * 1024 + 10, 0x61) })
  assert.notEqual(big.status, 0)
  assert.match(text(big), /larger than 1 MB/)
  assert.deepEqual(
    calls().filter((l) => l.startsWith('docker')),
    [],
  )
})

test('T-50-07 a .env with a key or a line outside the contract is refused', () => {
  seedInstalled()
  const before = snapshot()
  for (const extra of [
    'COMPOSE_FILE=/etc/evil.yaml',
    'DOCKER_HOST=tcp://evil:2375',
    `IMAGE_TAG=${'b'.repeat(40)}`,
    'DATABASE_URL=postgres://x',
    'not a key value line',
    'AUTH_SECRET="$HOME"',
    'AUTH_SECRET="two\nCOMPOSE_FILE=/x"',
    'lower=case',
  ]) {
    const r = run({ input: goodTar(envFile(extra)) })
    assert.notEqual(r.status, 0, extra)
    assert.equal(snapshot(), before, extra)
  }
  assert.deepEqual(
    calls().filter((l) => l.startsWith('docker')),
    [],
  )
  const quoted = envFile(
    [
      'AUTH_SECRET="a \\"b\\" \\\\ \\$c"',
      'S3_BUCKET="it\'s"',
      'S3_REGION=eu-west-1',
    ].join('\n'),
  )
  assert.equal(run({ input: goodTar(quoted) }).status, 0)
})

test('T-79-03 a missing API_DB_PASSWORD is named and nothing is pulled or installed', () => {
  seedInstalled()
  const before = snapshot()
  const yaml = `${compose}# \${API_DB_PASSWORD:?API_DB_PASSWORD is not set}\n`
  const label = createHash('sha256').update(yaml).digest('hex')
  for (const extra of ['', "API_DB_PASSWORD=''", 'API_DB_PASSWORD=']) {
    const r = run({ input: goodTar(envFile(extra), yaml), label })
    assert.notEqual(r.status, 0, extra)
    assert.match(text(r), /API_DB_PASSWORD is missing/)
    assert.equal(snapshot(), before, extra)
  }
  assert.deepEqual(
    calls().filter((l) => l.startsWith('docker')),
    [],
  )
  // A commit from before step 79 does not use the key and still deploys.
  assert.equal(run().status, 0)
  const set = goodTar(envFile("API_DB_PASSWORD='api'"), yaml)
  assert.equal(run({ input: set, label }).status, 0)
})

test('T-50-07 empty stdin keeps the installed files and still deploys the SHA', () => {
  mkdirSync(dir)
  writeFileSync(join(dir, 'compose.yaml'), compose)
  writeFileSync(join(dir, '.env'), envFile())
  writeFileSync(join(dir, 'IMAGE_TAG'), `IMAGE_TAG=${'0'.repeat(40)}\n`)
  const r = run({ input: Buffer.alloc(0) })
  assert.equal(r.status, 0, text(r))
  assert.equal(readFileSync(join(dir, 'compose.yaml'), 'utf8'), compose)
  assert.equal(readFileSync(join(dir, '.env'), 'utf8'), envFile())
  assert.equal(
    readFileSync(join(dir, 'IMAGE_TAG'), 'utf8'),
    `IMAGE_TAG=${sha1}\n`,
  )
  assert.ok(calls().some((l) => /run --rm migrate/.test(l)))

  rmSync(dir, { recursive: true })
  const none = run({ input: Buffer.alloc(0) })
  assert.notEqual(none.status, 0, 'nothing installed and nothing uploaded')
})

test('T-50-07 the token goes through stdin only and no login stays on disk', () => {
  const r = run()
  assert.equal(r.status, 0, text(r))
  assert.ok(!calls().join('\n').includes(token), 'not in any argument')
  assert.ok(!text(r).includes(token), 'not in the output')
  assert.equal(readFileSync(join(work, 'login-stdin'), 'utf8'), token)
  const config = readFileSync(join(work, 'docker-config'), 'utf8').trim()
  assert.ok(
    config && !existsSync(config),
    'the temporary DOCKER_CONFIG is removed',
  )
  const failed = run({ env: { STUB_FAIL: 'migrate' } })
  assert.ok(!text(failed).includes(token))
  assert.ok(
    !existsSync(readFileSync(join(work, 'docker-config'), 'utf8').trim()),
  )
})

test('T-50-07 the sixth deploy prunes the oldest SHA only and keeps tags like main', () => {
  const shas = ['1', '2', '3', '4', '5', '6'].map((c) => c.repeat(40))
  for (const [i, s] of shas.entries()) {
    images(shas.slice(0, i + 1))
    const r = run({ args: [s] })
    assert.equal(r.status, 0, text(r))
    const removed = calls().filter((l) => l.startsWith('docker image rm'))
    if (i < 5) assert.deepEqual(removed, [], `deploy ${i + 1} removes nothing`)
  }
  const removed = calls().filter((l) => l.startsWith('docker image rm'))
  assert.deepEqual(removed, [
    `docker image rm ghcr.io/oliver122/trip-board-api:${shas[0]}`,
    `docker image rm ghcr.io/oliver122/trip-board-web:${shas[0]}`,
  ])
  assert.equal(
    readFileSync(join(state, 'deployed'), 'utf8'),
    shas.slice(1).join('\n') + '\n',
  )
  assert.ok(
    !calls().some((l) => /system prune|volume (rm|prune)|\bprune\b/.test(l)),
  )
  // Re-deploying an old SHA moves it to the end instead of repeating it.
  run({ args: [shas[3]] })
  assert.equal(
    readFileSync(join(state, 'deployed'), 'utf8'),
    [...shas.slice(1, 3), ...shas.slice(4), shas[3]].join('\n') + '\n',
  )
})

test('T-50-07 a failing prune is reported but the deploy still succeeds', () => {
  images([sha(1), sha(2), sha(3), sha(4), sha(5), sha(6)])
  for (const c of '123456')
    run({ args: [c.repeat(40)], env: { STUB_FAIL: 'imagerm' } })
  const r = run({ args: ['7'.repeat(40)], env: { STUB_FAIL: 'imagerm' } })
  assert.equal(r.status, 0, text(r))
  assert.match(text(r), /step 'prune' failed/)
})

test('T-50-07 the installed path ignores the TRIP_BOARD_* overrides', () => {
  const body = readFileSync(script, 'utf8')
  const guard = body.indexOf('if [[ $self == "$installed" ]]')
  const overrides = body.indexOf('TRIP_BOARD_DIR')
  assert.ok(guard > 0 && overrides > guard)
  assert.match(body.slice(guard, overrides), /dir=\/opt\/trip-board/)
  assert.match(body.slice(guard, overrides), /euid=\$EUID/)
})

test('T-50-07 the .env that write-deploy-env.sh writes passes the key check', () => {
  const out = join(work, 'written.env')
  const writer = fileURLToPath(
    new URL('./write-deploy-env.sh', import.meta.url),
  )
  const made = spawnSync('bash', [writer, '--server-env', out], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      WEB_ORIGIN: 'https://trip.example.com',
      DISCORD_CLIENT_ID: 'id',
      DISCORD_CLIENT_SECRET: 'it\'s $x \\ "q" #h',
      AUTH_SECRET: 'a b ${HOME} $$',
      POSTGRES_PASSWORD: 'pg-secret',
      API_DB_PASSWORD: 'api-secret',
      MINIO_ROOT_PASSWORD: 'minio-secret',
      GHCR_READ_TOKEN: token,
      ADMIN_DISCORD_IDS: '1,2',
      // T-60-14
      DISCORD_BOT_TOKEN: 'bot.token-value_1',
    },
  })
  assert.equal(made.status, 0, made.stderr)
  const r = run({ input: goodTar(readFileSync(out, 'utf8')) })
  assert.equal(r.status, 0, text(r))
  assert.equal(readFileSync(join(work, 'login-stdin'), 'utf8'), token)
})

const oldSha = '0'.repeat(40)
const dumpsDir = () => join(state, 'dumps')
const dumps = () =>
  existsSync(dumpsDir()) ? readdirSync(dumpsDir()).sort() : []
/** A server that already runs a commit and has the database volume. */
function seedDatabase() {
  seedInstalled()
  writeFileSync(join(work, 'volumes'), 'trip-board_tripboard-postgres\n')
}

test('T-69-01 a deploy dumps the database between verify and migrate', () => {
  seedDatabase()
  const r = run()
  assert.equal(r.status, 0, text(r))
  const log = calls()
  const at = [
    /^docker image inspect /,
    /exec -T postgres pg_dump -U tripboard -Fc tripboard$/,
    /exec -T postgres pg_restore --list$/,
    / run --rm migrate$/,
    / up -d --remove-orphans$/,
  ].map((re) => log.findIndex((l) => re.test(l)))
  assert.ok(
    at.every((i) => i >= 0),
    log.join('\n'),
  )
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    'in order',
  )
  assert.ok(
    !log.some((l) => /--wait/.test(l)),
    'a running Postgres is left alone',
  )
  const [name, ...rest] = dumps()
  assert.deepEqual(rest, [])
  assert.match(name, /^\d{8}T\d{6}Z-0{40}\.dump$/)
  const file = join(dumpsDir(), name)
  assert.equal(readFileSync(file, 'utf8'), 'a dump\n')
  assert.equal(readFileSync(join(work, 'listed'), 'utf8'), 'a dump\n')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(statSync(dumpsDir()).mode & 0o777, 0o700)
})

test('T-69-01 a failing, empty or unreadable dump stops before migrate and changes nothing', () => {
  seedDatabase()
  const before = snapshot()
  for (const fail of ['volumes', 'dump', 'dumpempty', 'dumpunreadable']) {
    rmSync(join(work, 'calls'), { force: true })
    const r = run({ env: { STUB_FAIL: fail } })
    assert.notEqual(r.status, 0, fail)
    assert.match(text(r), /step 'dump' failed/, fail)
    assert.ok(!calls().some((l) => / (run|up) /.test(l)), `${fail}: no migrate`)
    assert.equal(snapshot(), before, fail)
    assert.deepEqual(dumps(), [], `${fail}: no half dump stays`)
  }
})

test('T-69-01 a new server has nothing to dump and goes on', () => {
  const r = run()
  assert.equal(r.status, 0, text(r))
  assert.match(text(r), /nothing to dump/)
  assert.ok(!calls().some((l) => /pg_dump/.test(l)))
  assert.ok(calls().some((l) => /run --rm migrate$/.test(l)))
  assert.deepEqual(dumps(), [])
})

test('T-69-01 a stopped Postgres is started for the dump, an unknown commit is "none"', () => {
  seedDatabase()
  rmSync(join(dir, 'IMAGE_TAG'))
  const r = run({ env: { STUB_FAIL: 'stopped' } })
  assert.equal(r.status, 0, text(r))
  const log = calls()
  const start = log.findIndex((l) => / up -d --wait postgres$/.test(l))
  assert.ok(start >= 0 && start < log.findIndex((l) => /pg_dump/.test(l)))
  assert.match(dumps()[0], /Z-none\.dump$/)
})

test('T-69-01 a sixth dump removes the oldest, only after the new version runs', () => {
  seedDatabase()
  mkdirSync(dumpsDir(), { recursive: true })
  const old = [1, 2, 3, 4, 5].map((d) => `2026010${d}T000000Z-${oldSha}.dump`)
  for (const name of old) writeFileSync(join(dumpsDir(), name), 'old')
  writeFileSync(join(dumpsDir(), '.killed.dump.partial'), 'half')

  for (const fail of ['migrate', 'up']) {
    // Failed deploys may pile up dumps of their own; none of the old ones goes.
    const r = run({ env: { STUB_FAIL: fail } })
    assert.notEqual(r.status, 0, fail)
    assert.deepEqual(dumps().slice(0, 5), old, fail)
  }
  for (const name of dumps().slice(5)) rmSync(join(dumpsDir(), name))

  // Old images that cannot be removed do not keep old dumps.
  images([sha(1)])
  const r = run({ env: { STUB_FAIL: 'imagerm' } })
  assert.equal(r.status, 0, text(r))
  assert.equal(dumps().length, 5)
  assert.deepEqual(dumps().slice(0, 4), old.slice(1))
})
