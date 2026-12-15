import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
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
  execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' })

const secrets = {
  DISCORD_CLIENT_SECRET: 'sekret-discord-8f3a',
  AUTH_SECRET: 'sekret-auth-91cc',
  S3_SECRET_KEY: 'sekret-s3-77de',
  DATABASE_URL: 'postgres://u:sekret-db-12ab@localhost/db',
}

function render(kind) {
  const run = () =>
    execFileSync('bash', [join(root, 'scripts/deploy-files.sh'), kind], {
      env: { ...cleanEnv, DEPLOY_PATH: '/opt/trip-board' },
      encoding: 'utf8',
    })
  const first = run()
  assert.equal(run(), first, `${kind} render is byte-identical`)
  return first
}

test('T-49-02 deploy.sh --dry-run lists dist in the archive and prints a prod install without ssh', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tb-deploy-'))
  try {
    git(dir, 'init', '-q', '-b', 'main')
    mkdirSync(join(dir, 'scripts'))
    for (const name of ['deploy.sh', 'deploy-archive.sh', 'deploy-files.sh']) {
      copyFileSync(join(root, 'scripts', name), join(dir, 'scripts', name))
    }
    writeFileSync(join(dir, '.gitignore'), 'dist\ndeploy.env\n')
    writeFileSync(join(dir, 'app.txt'), 'one\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'Initial commit')

    const bin = join(dir, '..', `${dir.split('/').pop()}-bin`)
    mkdirSync(bin)
    writeFileSync(
      join(bin, 'pnpm'),
      `#!/bin/sh
[ "$1" = build ] || exit 1
mkdir -p apps/web/dist apps/api/dist
echo '<html></html>' > apps/web/dist/index.html
echo 'export {}' > apps/api/dist/server.mjs
`,
    )
    writeFileSync(
      join(bin, 'ssh'),
      '#!/bin/sh\necho "ssh called" >&2\nexit 99\n',
    )
    chmodSync(join(bin, 'pnpm'), 0o755)
    chmodSync(join(bin, 'ssh'), 0o755)

    const envFile = join(dir, 'deploy.env')
    writeFileSync(
      envFile,
      [
        'DEPLOY_HOST=example.invalid',
        'DEPLOY_USER=root',
        'DEPLOY_PATH=/opt/trip-board',
        'WEB_ORIGIN=http://203.0.113.9',
        ...Object.entries(secrets).map(([k, v]) => `${k}=${v}`),
      ].join('\n') + '\n',
    )

    const result = spawnSync(
      'bash',
      [join(dir, 'scripts/deploy.sh'), '--dry-run'],
      {
        cwd: dir,
        env: {
          ...gitEnv,
          PATH: `${bin}:${process.env.PATH}`,
          DEPLOY_ENV: envFile,
        },
        encoding: 'utf8',
      },
    )
    rmSync(bin, { recursive: true, force: true })
    assert.equal(result.status, 0, result.stderr)
    const out = result.stdout
    assert.doesNotMatch(result.stderr, /ssh called/)
    assert.match(out, /^(\.\/)?apps\/web\/dist\/index\.html$/m)
    assert.match(out, /^(\.\/)?apps\/api\/dist\/server\.mjs$/m)
    assert.match(out, /^(\.\/)?REVISION$/m)
    assert.ok(out.includes('pnpm install --prod --frozen-lockfile'))
    assert.ok(out.includes('node apps/api/dist/cli.mjs migrate'))
    // useradd, nologin and nginx are in /usr/sbin on openSUSE and Debian
    const remotePath = /^export PATH="([^"]+)"$/m.exec(out)?.[1] ?? ''
    assert.ok(remotePath.split(':').includes('/usr/sbin'), remotePath)
    for (const line of out.split('\n')) {
      assert.doesNotMatch(line, /pnpm (dev|db:migrate)|\btsx\b|\bvite\b/)
    }
    assert.match(out, /AUTH_SECRET=<redacted>/)
    for (const value of Object.values(secrets)) {
      assert.ok(!out.includes(value), 'no secret value in the output')
      assert.ok(!result.stderr.includes(value))
    }
    assert.ok(
      out.includes('systemctl restart trip-board'),
      'remote script is printed',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T-49-05 the unit, journald and logrotate files are deterministic and hardened', (t) => {
  const unit = render('unit')
  const lines = unit.split('\n')
  for (const line of [
    'User=tripboard',
    'Group=tripboard',
    'WorkingDirectory=/opt/trip-board',
    'Environment=NODE_ENV=production',
    'ExecStart=/usr/local/bin/node apps/api/dist/server.mjs',
    'Restart=always',
    'RestartSec=3',
    'NoNewPrivileges=yes',
    'ProtectSystem=strict',
    'ProtectHome=yes',
    'PrivateTmp=yes',
    'ProtectKernelTunables=yes',
    'ProtectControlGroups=yes',
    'RestrictSUIDSGID=yes',
    'CapabilityBoundingSet=',
    'UMask=0077',
  ]) {
    assert.ok(lines.includes(line), `unit has ${line}`)
  }
  assert.doesNotMatch(unit, /MemoryDenyWriteExecute/)
  assert.doesNotMatch(unit, /pnpm|tsx|vite/)

  const journald = render('journald').split('\n')
  for (const line of [
    'Storage=persistent',
    'SystemMaxUse=1G',
    'MaxRetentionSec=30day',
  ]) {
    assert.ok(journald.includes(line), `journald has ${line}`)
  }

  const logrotate = render('logrotate')
  assert.match(logrotate, /^\s*daily$/m)
  assert.match(logrotate, /^\s*rotate 30$/m)

  const dir = mkdtempSync(join(tmpdir(), 'tb-unit-'))
  try {
    const file = join(dir, 'trip-board.service')
    writeFileSync(file, unit)
    const analyze = spawnSync(
      'systemd-analyze',
      ['security', '--offline=true', file],
      { encoding: 'utf8' },
    )
    const score = /exposure level for [^:]+: ([\d.]+)/.exec(analyze.stdout)
    if (analyze.status !== 0 || !score) {
      t.skip('systemd-analyze security --offline is not available')
      return
    }
    assert.ok(Number(score[1]) <= 4.0, `exposure ${score[1]} is at most 4.0`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
