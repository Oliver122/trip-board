// deploy/trip-board-backup and scripts/restore.sh (step 68). The first tests use stub
// docker and age programs, the last ones a throwaway Postgres and MinIO.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path) => readFileSync(`${root}${path}`, 'utf8')
const backupScript = `${root}deploy/trip-board-backup`
const restoreScript = `${root}scripts/restore.sh`

const now = Date.UTC(2026, 11, 23, 2, 30) / 1000
const hour = 3600

// Asynchronous, so that the webhook server in this process can answer.
function start(file, args, env) {
  return new Promise((resolve) => {
    execFile(
      'bash',
      [file, ...args],
      { env: { ...process.env, ...env }, encoding: 'utf8' },
      (error, stdout, stderr) =>
        resolve({ status: error ? error.code : 0, stdout, stderr }),
    )
  })
}

test('T-68-01 backup, restore and the stack use the same images', () => {
  const image = (text, name) =>
    text.match(new RegExp(`${name}:\\S+@sha256:\\w+`))?.[0]
  const restore = read('scripts/restore.sh')
  assert.equal(
    image(restore, 'postgres'),
    image(read('deploy/compose.yaml'), 'postgres'),
  )
  assert.equal(
    image(restore, 'rclone/rclone'),
    image(read('deploy/trip-board-backup'), 'rclone/rclone'),
  )
})

describe('with stub programs', () => {
  const secrets = {
    S3_ACCESS_KEY: 'photo-key-id',
    S3_SECRET_KEY: 'photo-SECRET',
    BACKUP_S3_ACCESS_KEY: 'backup-key-id',
    BACKUP_S3_SECRET_KEY: 'backup-SECRET',
  }
  // Fails in the part named by STUB_FAIL and prints a secret, as a real program might.
  const dockerStub = `#!/bin/sh
echo "$*" >> "$STUB_DIR/calls"
fail() { echo "error with $STUB_SECRET" >&2; exit 1; }
case " $* " in
  *" config "*) [ "$STUB_FAIL" = config ] && fail; cat "$STUB_DIR/config.json" ;;
  *" pg_dump "*) echo PGDUMP; [ "$STUB_FAIL" = dump ] && fail ;;
  *" copyto "*) [ "$STUB_FAIL" = upload ] && fail ;;
  *" sync "*) [ "$STUB_FAIL" = photos ] && fail ;;
esac
exit 0
`
  const ageStub = `#!/bin/sh
while [ $# -gt 1 ]; do shift; done
cat > "$1"
`
  let work
  let hook
  let messages

  beforeEach(async () => {
    work = mkdtempSync(join(tmpdir(), 'backup-'))
    mkdirSync(join(work, 'bin'))
    for (const [name, text] of [
      ['docker', dockerStub],
      ['age', ageStub],
    ]) {
      writeFileSync(join(work, 'bin', name), text)
      chmodSync(join(work, 'bin', name), 0o755)
    }
    messages = []
    hook = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        messages.push(JSON.parse(body).content)
        response.writeHead(204).end()
      })
    })
    await new Promise((resolve) => hook.listen(0, '127.0.0.1', resolve))
    writeFileSync(
      join(work, 'config.json'),
      JSON.stringify({
        services: {
          api: {
            environment: {
              S3_ENDPOINT: 'http://minio:9000',
              S3_REGION: 'us-east-1',
              S3_BUCKET: 'photos',
              S3_ACCESS_KEY: secrets.S3_ACCESS_KEY,
              S3_SECRET_KEY: secrets.S3_SECRET_KEY,
              WEB_ORIGIN: 'https://trips.example',
              ADMIN_DISCORD_WEBHOOK_URL: `http://127.0.0.1:${hook.address().port}/hook-TOKEN`,
            },
          },
        },
      }),
    )
    writeFileSync(
      join(work, 'backup.env'),
      `BACKUP_AGE_RECIPIENT=age1test
BACKUP_S3_ENDPOINT=https://s3.example
BACKUP_S3_REGION=eu
BACKUP_S3_BUCKET=vault
BACKUP_S3_ACCESS_KEY=${secrets.BACKUP_S3_ACCESS_KEY}
BACKUP_S3_SECRET_KEY=${secrets.BACKUP_S3_SECRET_KEY}
`,
      { mode: 0o600 },
    )
  })

  afterEach(async () => {
    await new Promise((resolve) => hook.close(resolve))
    rmSync(work, { recursive: true, force: true })
  })

  const backup = (command, { at = now, fail = '' } = {}) =>
    start(backupScript, [command], {
      PATH: `${join(work, 'bin')}:${process.env.PATH}`,
      TRIP_BOARD_DIR: work,
      TRIP_BOARD_BACKUP_STATE: join(work, 'state'),
      TRIP_BOARD_BACKUP_CONFIG: join(work, 'backup.env'),
      TRIP_BOARD_NOW: String(at),
      STUB_DIR: work,
      STUB_FAIL: fail,
      STUB_SECRET: secrets.BACKUP_S3_SECRET_KEY,
    })
  const calls = () => readFileSync(join(work, 'calls'), 'utf8')
  const uploads = () =>
    [...calls().matchAll(/copyto \S+ dst:(\S+)/g)].map((m) => m[1])

  function assertNoSecret(text) {
    for (const secret of [...Object.values(secrets), 'hook-TOKEN']) {
      assert.ok(!text.includes(secret), `holds ${secret}`)
    }
  }

  test('T-68-02 a good run sends no message and passes no key as an argument', async () => {
    const result = await backup('run')
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(messages, [])
    assertNoSecret(calls())
    assert.deepEqual(readdirSync(join(work, 'state')).sort(), [
      'last-monthly',
      'last-success',
      'last-weekly',
      'lock',
    ])
  })

  test('T-68-02 each night uploads a daily, and one weekly and monthly per period', async () => {
    const file = 'tripboard-20261223T023000Z.dump.age'
    await backup('run')
    assert.deepEqual(uploads(), [
      `vault/db/daily/${file}`,
      `vault/db/weekly/${file}`,
      `vault/db/monthly/${file}`,
    ])
    const nights = async (from, to) => {
      rmSync(join(work, 'calls'))
      for (let day = from; day <= to; day++) {
        await backup('run', { at: now + day * 24 * hour })
      }
      return uploads().map((path) => path.split('/')[2])
    }
    // Thursday to Sunday, then Monday 28 December, then to Friday 1 January.
    assert.deepEqual(await nights(1, 4), ['daily', 'daily', 'daily', 'daily'])
    assert.deepEqual(await nights(5, 5), ['daily', 'weekly'])
    assert.deepEqual(await nights(9, 9), ['daily', 'monthly'])
  })

  for (const [fail, part] of [
    ['dump', 'database dump'],
    ['upload', 'database upload'],
    ['photos', 'photo copy'],
  ]) {
    test(`T-68-02 a failed ${part} sends one message that names it and holds no secret`, async () => {
      const result = await backup('run', { fail })
      assert.equal(result.status, 1)
      assert.equal(messages.length, 1)
      assert.match(messages[0], new RegExp(`Failed part: ${part}$`, 'm'))
      assertNoSecret(messages[0])
      assert.equal(existsSync(join(work, 'state', 'last-success')), false)
      if (fail === 'dump') {
        assert.deepEqual(uploads(), [], 'a broken dump is never uploaded')
      }
      if (fail !== 'photos') {
        assert.match(calls(), / sync /, 'the photos are copied all the same')
      }
    })
  }

  test('T-68-02 settings that are incomplete or open to others fail the run with a message', async () => {
    chmodSync(join(work, 'backup.env'), 0o644)
    assert.equal((await backup('run')).status, 1)
    chmodSync(join(work, 'backup.env'), 0o600)
    writeFileSync(join(work, 'backup.env'), 'BACKUP_AGE_RECIPIENT=age1test\n')
    assert.equal((await backup('run')).status, 1)
    assert.equal(messages.length, 2)
    for (const message of messages) {
      assert.match(message, /Failed part: reading the settings$/m)
    }
  })

  test('T-68-02 a last success 37 hours old sends one message, 35 hours old none', async () => {
    await backup('run')
    assert.equal((await backup('check', { at: now + 35 * hour })).status, 0)
    assert.deepEqual(messages, [])
    assert.equal((await backup('check', { at: now + 37 * hour })).status, 0)
    assert.equal(messages.length, 1)
    assert.match(messages[0], /Last good backup: 2026-12-23 02:30 UTC/)
    assertNoSecret(messages[0])
    await backup('check', { at: now + 38 * hour })
    assert.equal(messages.length, 1, 'one message per gap')
    // The next gap is reported again.
    await backup('run', { at: now + 40 * hour })
    await backup('check', { at: now + 77 * hour })
    assert.equal(messages.length, 2)
  })

  test('T-68-02 a server that never had a good backup is reported 36 hours after the setup', async () => {
    utimesSync(join(work, 'backup.env'), now, now)
    await backup('check', { at: now + 35 * hour })
    assert.equal(messages.length, 0)
    await backup('check', { at: now + 37 * hour })
    assert.equal(messages.length, 1)
    assert.match(messages[0], /no good backup since the setup/)
  })

  test('T-68-02 without the settings file nothing happens', async () => {
    rmSync(join(work, 'backup.env'))
    for (const command of ['run', 'check']) {
      assert.equal((await backup(command)).status, 0)
    }
    assert.deepEqual(messages, [])
    assert.equal(existsSync(join(work, 'calls')), false)
  })
})

const usable = (command, args) =>
  spawnSync(command, args, { stdio: 'ignore' }).status === 0
const skip = process.env.CI
  ? false
  : !usable('docker', ['info'])
    ? 'docker is not usable'
    : !usable('age', ['--version'])
      ? 'age is not installed'
      : false

describe('with a throwaway Postgres and MinIO', { skip }, () => {
  const project = `tb68-backup-${process.pid}`
  const network = `${project}_default`
  const password = 'throwaway-pass'
  const url = (database, host) =>
    `postgres://tripboard:${password}@${host}/${database}`
  let work
  let backupKey

  const compose = (...args) =>
    execFileSync('docker', ['compose', '-p', project, ...args], {
      cwd: work,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  const sql = (database, text) =>
    compose(
      ...['exec', '-T', 'postgres', 'psql', '-U', 'tripboard', '-XAt'],
      ...['-v', 'ON_ERROR_STOP=1', '-d', database, '-c', text],
    ).trim()
  const mc = (...args) => compose('exec', '-T', 'minio', 'mc', ...args).trim()
  const files = (...args) =>
    mc('ls', '--recursive', '--json', ...args)
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  const counts = (database) =>
    sql(
      database,
      `SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM trips),
        (SELECT count(*) FROM spots), (SELECT count(*) FROM plan_entries),
        (SELECT count(*) FROM spot_comments), (SELECT count(*) FROM images)`,
    ).split('|')

  const backup = (at = now) =>
    start(backupScript, ['run'], {
      TRIP_BOARD_DIR: work,
      TRIP_BOARD_BACKUP_STATE: join(work, 'state'),
      TRIP_BOARD_BACKUP_CONFIG: join(work, 'backup.env'),
      TRIP_BOARD_PROJECT: project,
      TRIP_BOARD_NOW: String(at),
    })
  const vault = {
    BACKUP_S3_ENDPOINT: 'http://minio:9000',
    BACKUP_S3_REGION: 'us-east-1',
    BACKUP_S3_BUCKET: 'vault',
    BACKUP_S3_ACCESS_KEY: 'tripboard',
    BACKUP_S3_SECRET_KEY: password,
  }
  const restore = (name, database, env = {}) =>
    start(restoreScript, [name], {
      ...vault,
      RESTORE_NETWORK: network,
      DATABASE_URL: url(database, 'postgres:5432'),
      AGE_KEY_FILE: backupKey,
      ...env,
    })

  before(
    () => {
      work = mkdtempSync(join(tmpdir(), 'backup-stack-'))
      const images = read('deploy/compose.yaml')
      const image = (name) =>
        images.match(new RegExp(`image: (\\S*${name}[:@]\\S+)`))[1]
      // The part of deploy/compose.yaml that the backup reads: api is never started.
      writeFileSync(
        join(work, 'compose.yaml'),
        `services:
  api:
    image: unused
    environment:
      S3_ENDPOINT: http://minio:9000
      S3_REGION: us-east-1
      S3_BUCKET: photos
      S3_ACCESS_KEY: tripboard
      S3_SECRET_KEY: ${password}
      WEB_ORIGIN: http://127.0.0.1
  postgres:
    image: ${image('postgres')}
    environment:
      POSTGRES_USER: tripboard
      POSTGRES_PASSWORD: ${password}
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U tripboard']
      interval: 1s
      retries: 60
    ports: ['127.0.0.1::5432']
  minio:
    image: ${image('minio')}
    command: ['server', '/data']
    environment:
      MINIO_ROOT_USER: tripboard
      MINIO_ROOT_PASSWORD: ${password}
    healthcheck:
      test: ['CMD', 'mc', 'ready', 'local']
      interval: 1s
      retries: 60
    ports: ['127.0.0.1::9000']
`,
      )
      writeFileSync(join(work, '.env'), '')
      writeFileSync(join(work, 'IMAGE_TAG'), '')
      compose('up', '-d', '--wait', 'postgres', 'minio')
      mc(
        'alias',
        'set',
        'local',
        'http://127.0.0.1:9000',
        'tripboard',
        password,
      )
      mc('mb', 'local/photos')
      // Like the real bucket: versions are kept and locked.
      mc('mb', '--with-lock', 'local/vault')
      mc('retention', 'set', '--default', 'COMPLIANCE', '7d', 'local/vault')

      const env = {
        ...process.env,
        DATABASE_URL: url(
          'tripboard',
          compose('port', 'postgres', '5432').trim(),
        ),
        S3_ENDPOINT: `http://${compose('port', 'minio', '9000').trim()}`,
        S3_BUCKET: 'photos',
        S3_REGION: 'us-east-1',
        S3_ACCESS_KEY: 'tripboard',
        S3_SECRET_KEY: password,
      }
      for (const script of ['db:migrate', 'db:seed']) {
        execFileSync('pnpm', [script], { cwd: root, env, stdio: 'pipe' })
      }

      // The seed has no comments.
      sql(
        'tripboard',
        `INSERT INTO spot_comments (trip_id, spot_id, author_id, body)
          SELECT s.trip_id, s.id, u.id, 'Restore me' FROM spots s, users u`,
      )

      backupKey = join(work, 'backup.key')
      execFileSync('age-keygen', ['-o', backupKey], { stdio: 'pipe' })
      const recipient = execFileSync('age-keygen', ['-y', backupKey], {
        encoding: 'utf8',
      }).trim()
      writeFileSync(
        join(work, 'backup.env'),
        Object.entries({ BACKUP_AGE_RECIPIENT: recipient, ...vault })
          .map(([key, value]) => `${key}='${value}'\n`)
          .join(''),
        { mode: 0o600 },
      )
    },
    { timeout: 300_000 },
  )

  after(() => {
    if (!work) return
    spawnSync(
      'docker',
      ['compose', '-p', project, 'down', '-v', '--remove-orphans'],
      { cwd: work, stdio: 'ignore' },
    )
    rmSync(work, { recursive: true, force: true })
  })

  test('T-68-01 a backup restores into an empty database with the same row counts', async () => {
    const made = await backup()
    assert.equal(made.status, 0, made.stderr)
    const expected = counts('tripboard')
    assert.ok(
      expected.every((n) => Number(n) > 0),
      `the seed fills every counted table: ${expected}`,
    )

    sql('tripboard', 'CREATE DATABASE restored')
    const result = await restore('latest', 'restored')
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.deepEqual(counts('restored'), expected)
    const names = [
      'users',
      'trips',
      'spots',
      'plan entries',
      'comments',
      'images',
    ]
    names.forEach((name, i) => {
      assert.match(
        result.stdout,
        new RegExp(`^  ${name} +${expected[i]}$`, 'm'),
      )
    })
    assert.match(result.stdout, /without a file in the photo copy: 0$/m)
  })

  test('T-68-01 a restore into a database with tables is refused', async () => {
    const before = counts('restored')
    const result = await restore('latest', 'restored')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /the database is not empty/)
    assert.deepEqual(counts('restored'), before)
  })

  test('T-68-01 the uploaded file cannot be read without the private key', async () => {
    const [{ key }] = files('local/vault/db/daily')
    const file = join(work, 'uploaded.age')
    writeFileSync(
      file,
      execFileSync(
        'docker',
        ['compose', '-p', project, 'exec', '-T', 'minio'].concat([
          'mc',
          'cat',
          `local/vault/db/daily/${key}`,
        ]),
        { cwd: work, maxBuffer: 256 * 1024 * 1024 },
      ),
    )
    assert.ok(statSync(file).size > 1000)
    const text = readFileSync(file, 'latin1')
    assert.match(text, /^age-encryption\.org\/v1/)
    assert.ok(!text.includes('PGDMP'), 'no readable dump inside')

    const otherKey = join(work, 'other.key')
    execFileSync('age-keygen', ['-o', otherKey], { stdio: 'pipe' })
    sql('tripboard', 'CREATE DATABASE locked')
    const refused = await restore(file, 'locked', { AGE_KEY_FILE: otherKey })
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /cannot be decrypted with this key/)
    const opened = await restore(file, 'locked')
    assert.equal(opened.status, 0, opened.stderr)
  })

  test('T-68-02 a photo deleted at the source stays in the copy, and a lost one is counted', async () => {
    const photo = sql('tripboard', 'SELECT storage_key FROM images LIMIT 1')
    mc('rm', `local/photos/${photo}`)
    const made = await backup(now + 24 * hour)
    assert.equal(made.status, 0, made.stderr)
    const versions = files('--versions', `local/vault/${photo}`)
    assert.deepEqual(
      versions.map((v) => v.isDeleteMarker ?? false).sort(),
      [false, true],
      'a delete marker on top of the kept photo',
    )

    sql('tripboard', 'CREATE DATABASE later')
    const result = await restore('latest', 'later')
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /20261224T023000Z/)
    assert.match(result.stdout, /photo copy: 0$/m, 'the kept photo counts')

    sql(
      'tripboard',
      `UPDATE images SET storage_key = 'trips/x/lost.webp' WHERE storage_key = '${photo}'`,
    )
    await backup(now + 48 * hour)
    sql('tripboard', 'CREATE DATABASE lost')
    assert.match(
      (await restore('latest', 'lost')).stdout,
      /without a file in the photo copy: 1$/m,
    )
  })

  test('T-68-01 a database backup that the bucket has hidden is listed and restores', async () => {
    const file = 'tripboard-20261223T023000Z.dump.age'
    mc('rm', `local/vault/db/daily/${file}`)
    const list = await start(restoreScript, ['--list'], {
      ...vault,
      RESTORE_NETWORK: network,
    })
    assert.equal(list.status, 0, list.stderr)
    const hidden = list.stdout
      .split('\n')
      .find((line) => /^daily\/tripboard-20261223T023000Z.*-v\d/.test(line))
    assert.ok(hidden, list.stdout)
    sql('tripboard', 'CREATE DATABASE hidden')
    const result = await restore(hidden, 'hidden')
    assert.equal(result.status, 0, result.stderr)
  })
})
