// Tests of scripts/deploy.sh: the dry run and the tar stream sent to the server (R-50-08).
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    // GITHUB_SHA: deploy.sh prefers it, and in CI it names a commit that the
    // throwaway repository does not have.
    ([key]) =>
      !key.startsWith('GIT_') &&
      !key.startsWith('DEPLOY_') &&
      key !== 'GITHUB_SHA',
  ),
)
const gitEnv = {
  ...cleanEnv,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' }).trim()

const compose = 'name: trip-board\nservices: {}\n'
const secrets = {
  DISCORD_CLIENT_SECRET: 'sekret-discord-8f3a',
  AUTH_SECRET: 'sekret-auth-91cc',
  POSTGRES_PASSWORD: 'sekret-pg-12ab',
  API_DB_PASSWORD: 'sekret-api-34cd',
  MINIO_ROOT_PASSWORD: 'sekret-minio-77de',
  GHCR_READ_TOKEN: 'ghp_sekretToken0123',
}

let dir
let bin
let sha
let envFile

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tb-deploy-sh-'))
  git(dir, 'init', '-q', '-b', 'main')
  mkdirSync(join(dir, 'scripts'))
  mkdirSync(join(dir, 'deploy'))
  for (const name of ['deploy.sh', 'write-deploy-env.sh']) {
    copyFileSync(join(root, 'scripts', name), join(dir, 'scripts', name))
  }
  copyFileSync(join(root, '.env.example'), join(dir, '.env.example'))
  writeFileSync(join(dir, 'deploy/compose.yaml'), compose)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'Initial commit')
  sha = git(dir, 'rev-parse', 'HEAD')
  // The compose.yaml of a later working-tree edit must not be sent: the commit's one is.
  writeFileSync(join(dir, 'deploy/compose.yaml'), 'edited but not committed\n')

  bin = join(dir, 'bin')
  mkdirSync(bin)
  writeFileSync(
    join(bin, 'ssh'),
    `#!/bin/sh
echo "$@" > "${dir}/ssh-args"
mkdir -p "${dir}/received"
tar -xf - -C "${dir}/received"
`,
  )
  chmodSync(join(bin, 'ssh'), 0o755)

  envFile = join(dir, 'deploy.env')
  writeFileSync(
    envFile,
    [
      'DEPLOY_HOST=example.invalid',
      'DEPLOY_USER=deploy',
      'DEPLOY_SSH_KEY=/keys/laptop',
      'WEB_ORIGIN=http://203.0.113.9',
      'DISCORD_CLIENT_ID=id',
      ...Object.entries(secrets).map(([k, v]) => `${k}=${v}`),
    ].join('\n') + '\n',
  )
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const run = (args, env = {}) =>
  spawnSync('bash', [join(dir, 'scripts/deploy.sh'), ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...gitEnv,
      PATH: `${bin}:${process.env.PATH}`,
      DEPLOY_ENV: envFile,
      ...env,
    },
  })

test('T-50-07 deploy.sh --dry-run prints the command and redacted key names without ssh', () => {
  const r = run(['--dry-run'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(
    r.stdout,
    new RegExp(
      `ssh .*-o BatchMode=yes .*deploy@example\\.invalid "trip-board-deploy ${sha}"`,
    ),
  )
  assert.match(r.stdout, /StrictHostKeyChecking=accept-new/)
  assert.match(r.stdout, /^AUTH_SECRET=<redacted>$/m)
  assert.match(r.stdout, /^GHCR_READ_TOKEN=<redacted>$/m)
  assert.match(r.stdout, /compose\.yaml/)
  for (const value of Object.values(secrets)) {
    assert.ok(!r.stdout.includes(value), 'no secret value in the output')
    assert.ok(!r.stderr.includes(value))
  }
  assert.throws(() => readFileSync(join(dir, 'ssh-args')), 'ssh was not called')
})

test('T-50-07 deploy.sh sends compose.yaml of the commit and .env in one ssh call', () => {
  const r = run([])
  assert.equal(r.status, 0, r.stderr)
  const args = readFileSync(join(dir, 'ssh-args'), 'utf8').trim()
  assert.match(args, /-o BatchMode=yes/)
  assert.match(args, /-o StrictHostKeyChecking=accept-new/)
  assert.match(args, /-i \/keys\/laptop/)
  assert.ok(
    args.endsWith(`deploy@example.invalid trip-board-deploy ${sha}`),
    args,
  )
  const received = join(dir, 'received')
  assert.deepEqual(readdirSync(received).sort(), ['.env', 'compose.yaml'])
  assert.equal(readFileSync(join(received, 'compose.yaml'), 'utf8'), compose)
  const sentEnv = readFileSync(join(received, '.env'), 'utf8')
  assert.match(sentEnv, /^GHCR_READ_TOKEN='ghp_sekretToken0123'$/m)
  assert.doesNotMatch(sentEnv, /DEPLOY_|DEV_LOGIN/)
  assert.doesNotMatch(r.stdout + r.stderr, /sekret/)
})

test('T-50-07 deploy.sh in CI uses server.env, the CI key and strict host key checking', () => {
  const temp = join(dir, 'runner')
  mkdirSync(temp)
  writeFileSync(join(temp, 'server.env'), "AUTH_SECRET='from-ci'\n")
  const r = run([], {
    RUNNER_TEMP: temp,
    GITHUB_SHA: sha,
    DEPLOY_HOST: 'ci.invalid',
    DEPLOY_USER: 'deploy',
    DEPLOY_ENV: join(dir, 'does-not-exist'),
  })
  assert.equal(r.status, 0, r.stderr)
  const args = readFileSync(join(dir, 'ssh-args'), 'utf8')
  assert.match(args, /-o StrictHostKeyChecking=yes/)
  assert.ok(args.includes(`-i ${temp}/deploy_key`))
  assert.equal(
    readFileSync(join(dir, 'received/.env'), 'utf8'),
    "AUTH_SECRET='from-ci'\n",
  )
})

test('T-50-07 deploy.sh refuses a bad SHA, a missing deploy.env and a failing ssh', () => {
  for (const bad of ['main', 'abc123', 'A'.repeat(40)]) {
    const r = run([bad])
    assert.equal(r.status, 1, bad)
  }
  assert.equal(run([], { DEPLOY_ENV: join(dir, 'nope') }).status, 1)
  writeFileSync(join(bin, 'ssh'), '#!/bin/sh\ncat >/dev/null\nexit 7\n')
  const failed = run([])
  assert.notEqual(failed.status, 0, 'a failing deploy command fails the script')
  const warn = run(['--dry-run'])
  assert.match(warn.stderr, /not on origin\/main|no origin\/main/)
})
