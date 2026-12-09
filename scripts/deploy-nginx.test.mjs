/* global fetch, setTimeout */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./deploy-nginx.sh', import.meta.url))
const image = 'nginx:1.27-alpine'
const sha = '0123456789abcdef0123456789abcdef01234567'
const firefox =
  'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'

const dockerOk = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
const skip = dockerOk ? false : process.env.CI ? false : 'docker is not usable'

let tmp
let deployPath
let container
let stub
let base
const seen = []

function freePort() {
  return new Promise((resolve) => {
    const s = createNetServer()
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

function render(env) {
  return execFileSync('bash', [script], {
    env: { PATH: process.env.PATH, DEPLOY_PATH: deployPath, ...env },
    encoding: 'utf8',
  })
}

function docker(args, options = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', ...options })
}

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`${base}/REVISION`)
      return
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  throw new Error(`nginx did not start: ${docker(['logs', container])}`)
}

before(
  async () => {
    if (skip) return
    // A failed pull must fail the test when CI is set, so do not swallow it.
    docker(['pull', '-q', image], { timeout: 120_000 })
    tmp = mkdtempSync(join(tmpdir(), 'deploy-nginx-'))
    deployPath = join(tmp, 'trip-board')
    mkdirSync(join(deployPath, 'apps/web/dist/assets'), { recursive: true })
    writeFileSync(
      join(deployPath, 'apps/web/dist/index.html'),
      '<html>INDEX-FIXTURE</html>\n',
    )
    writeFileSync(
      join(deployPath, 'apps/web/dist/assets/app-abc.js'),
      'console.log(1)\n',
    )
    writeFileSync(join(deployPath, 'REVISION'), `${sha}\n`)
    for (const dir of [
      tmp,
      deployPath,
      join(deployPath, 'apps'),
      join(deployPath, 'apps/web'),
      join(deployPath, 'apps/web/dist'),
      join(deployPath, 'apps/web/dist/assets'),
    ])
      chmodSync(dir, 0o755)
    for (const file of [
      'apps/web/dist/index.html',
      'apps/web/dist/assets/app-abc.js',
      'REVISION',
    ])
      chmodSync(join(deployPath, file), 0o644)

    stub = createServer((req, res) => {
      seen.push({ path: req.url, ua: req.headers['user-agent'] })
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('STUB')
    })
    await new Promise((r) => stub.listen(0, '127.0.0.1', r))
    const apiPort = stub.address().port
    const listenPort = await freePort()
    base = `http://127.0.0.1:${listenPort}`

    const conf = join(tmp, 'default.conf')
    writeFileSync(
      conf,
      render({ API_PORT: String(apiPort), LISTEN_PORT: String(listenPort) }),
    )
    const mounts = [
      '-v',
      `${conf}:/etc/nginx/conf.d/default.conf:ro`,
      '-v',
      `${tmp}:${tmp}:ro`,
    ]
    docker(['run', '--rm', ...mounts, image, 'nginx', '-t'])
    container = docker([
      'run',
      '-d',
      '--rm',
      '--network',
      'host',
      ...mounts,
      image,
    ]).trim()
    await waitUp()
  },
  { timeout: 150_000 },
)

after(() => {
  if (container) spawnSync('docker', ['kill', container], { stdio: 'ignore' })
  stub?.close()
  if (tmp) rmSync(tmp, { recursive: true, force: true })
})

const get = (path, headers = {}) => fetch(`${base}${path}`, { headers })

test('T-49-03 the renderer is pure and needs DEPLOY_PATH', { skip }, () => {
  assert.equal(render({ API_PORT: '4080' }), render({ API_PORT: '4080' }))
  const result = spawnSync('bash', [script], {
    env: { PATH: process.env.PATH },
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /DEPLOY_PATH/)
})

test(
  'T-49-03 / and SPA paths give index.html with no-cache',
  { skip },
  async () => {
    for (const path of ['/', '/trips/x']) {
      const res = await get(path)
      assert.equal(res.status, 200, path)
      assert.match(await res.text(), /INDEX-FIXTURE/)
      assert.equal(res.headers.get('cache-control'), 'no-cache', path)
    }
  },
)

test(
  'T-49-03 /assets files are immutable, missing ones are 404',
  { skip },
  async () => {
    const res = await get('/assets/app-abc.js')
    assert.equal(res.status, 200)
    assert.equal(
      res.headers.get('cache-control'),
      'public, max-age=31536000, immutable',
    )
    assert.equal((await get('/assets/missing.js')).status, 404)
  },
)

test('T-49-03 /api reaches the API without the prefix', { skip }, async () => {
  seen.length = 0
  const health = await get('/api/health')
  assert.equal(await health.text(), 'STUB')
  const events = await get('/api/trips/t1/events')
  assert.equal(await events.text(), 'STUB')
  assert.deepEqual(
    seen.map((s) => s.path),
    ['/health', '/trips/t1/events'],
  )
})

test(
  'T-49-03 join preview: bots reach the API, browsers get index.html',
  { skip },
  async () => {
    seen.length = 0
    const bot = await get('/join/ABC-DEFG', { 'user-agent': 'Discordbot/2.0' })
    assert.equal(await bot.text(), 'STUB')
    assert.deepEqual(
      seen.map((s) => s.path),
      ['/join/ABC-DEFG'],
    )
    seen.length = 0
    const person = await get('/join/ABC-DEFG', { 'user-agent': firefox })
    assert.match(await person.text(), /INDEX-FIXTURE/)
    assert.equal(person.headers.get('cache-control'), 'no-cache')
    assert.equal(seen.length, 0)
  },
)

test('T-49-03 dev server paths and dotfiles answer 404', { skip }, async () => {
  for (const path of [
    '/@vite/client',
    '/@id/x',
    '/@fs/etc/passwd',
    '/@react-refresh',
    '/src/main.tsx',
    '/node_modules/vite/package.json',
    '/.env',
  ])
    assert.equal((await get(path)).status, 404, path)
})

test('T-49-03 /REVISION answers the sha as text/plain', { skip }, async () => {
  const res = await get('/REVISION')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /^text\/plain/)
  assert.equal((await res.text()).trim(), sha)
})
