/* global fetch, setTimeout, Buffer */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { get as httpGet } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

// R-50-01: the web image's nginx config (deploy/nginx.conf, the port of the
// step 49 site). Runs the pinned nginx-unprivileged image the way compose does
// (read-only, /tmp tmpfs, 64 MB) with a stub API reachable as `api`.
const conf = fileURLToPath(new URL('../deploy/nginx.conf', import.meta.url))
const confDir = fileURLToPath(new URL('../deploy/nginx', import.meta.url))
const nginx =
  'nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e'
const node =
  'node:26-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f'
const sha = '0123456789abcdef0123456789abcdef01234567'
const firefox =
  'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'

const dockerOk = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
const skip = dockerOk ? false : process.env.CI ? false : 'docker is not usable'

// The stub logs "<method> <raw url> <body bytes>" as one line per request
// and answers STUB.
const stubSource = `
const http = require('node:http')
http.createServer((req, res) => {
  let bytes = 0
  req.on('data', (c) => { bytes += c.length })
  req.on('end', () => {
    console.log('REQ ' + JSON.stringify({ m: req.method, u: req.url, ua: req.headers['user-agent'], bytes }))
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('STUB')
  })
}).listen(4080)
`

let tmp
let network
let stub
let web
let base

function freePort() {
  return new Promise((resolve) => {
    const s = createNetServer()
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

function docker(args, options = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', ...options })
}

let seenBefore = 0
function newRequests() {
  const all = docker(['logs', stub])
    .split('\n')
    .filter((line) => line.startsWith('REQ '))
    .map((line) => JSON.parse(line.slice(4)))
  const fresh = all.slice(seenBefore)
  seenBefore = all.length
  return fresh
}

async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${base}/REVISION`)
      return
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  throw new Error(`nginx did not start: ${docker(['logs', web])}`)
}

before(
  async () => {
    if (skip) return
    // A failed pull must fail the test when CI is set, so do not swallow it.
    docker(['pull', '-q', nginx], { timeout: 180_000 })
    docker(['pull', '-q', node], { timeout: 180_000 })
    tmp = mkdtempSync(join(tmpdir(), 'web-nginx-'))
    const html = join(tmp, 'html')
    mkdirSync(join(html, 'assets'), { recursive: true })
    writeFileSync(join(html, 'index.html'), '<html>INDEX-FIXTURE</html>\n')
    writeFileSync(join(html, 'assets/app-abc.js'), 'console.log(1)\n')
    writeFileSync(join(html, 'assets/worker-abc.mjs'), 'console.log(2)\n')
    writeFileSync(join(html, 'assets/app-abc.css'), 'a{color:red}\n')
    writeFileSync(join(html, 'assets/font-abc.woff2'), 'wOF2')
    writeFileSync(join(html, 'REVISION'), `${sha}\n`)
    writeFileSync(join(tmp, 'stub.cjs'), stubSource)
    for (const dir of [tmp, html, join(html, 'assets')]) chmodSync(dir, 0o755)
    for (const file of [
      'index.html',
      'assets/app-abc.js',
      'assets/worker-abc.mjs',
      'assets/app-abc.css',
      'assets/font-abc.woff2',
      'REVISION',
    ])
      chmodSync(join(html, file), 0o644)
    chmodSync(join(tmp, 'stub.cjs'), 0o644)

    const id = `tb50-nginx-${process.pid}`
    network = `${id}-net`
    docker(['network', 'create', network])
    stub = docker([
      'run',
      '-d',
      '--rm',
      '--name',
      `${id}-api`,
      '--network',
      network,
      '--network-alias',
      'api',
      '-v',
      `${tmp}/stub.cjs:/stub.cjs:ro`,
      node,
      'node',
      '/stub.cjs',
    ]).trim()

    const hostPort = await freePort()
    base = `http://127.0.0.1:${hostPort}`
    const mounts = [
      '-v',
      `${conf}:/etc/nginx/conf.d/default.conf:ro`,
      '-v',
      `${confDir}:/etc/nginx/trip-board:ro`,
      '-v',
      `${html}:/usr/share/nginx/html:ro`,
    ]
    const hardening = [
      '--read-only',
      '--tmpfs',
      '/tmp',
      '--memory',
      '64m',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
    ]
    docker([
      'run',
      '--rm',
      '--network',
      network,
      ...mounts,
      nginx,
      'nginx',
      '-t',
    ])
    web = docker([
      'run',
      '-d',
      '--rm',
      '--name',
      `${id}-web`,
      '--network',
      network,
      '-p',
      `127.0.0.1:${hostPort}:8080`,
      ...hardening,
      ...mounts,
      nginx,
    ]).trim()
    await waitUp()
  },
  { timeout: 400_000 },
)

after(() => {
  for (const c of [web, stub])
    if (c) spawnSync('docker', ['kill', c], { stdio: 'ignore' })
  if (network)
    spawnSync('docker', ['network', 'rm', network], { stdio: 'ignore' })
  if (tmp) rmSync(tmp, { recursive: true, force: true })
})

const get = (path, headers = {}) => fetch(`${base}${path}`, { headers })

// Sends the path as written: fetch in Node 22 drops a trailing "?".
const rawStatus = (path) =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(base)
    httpGet({ hostname, port, path }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    }).on('error', reject)
  })

test(
  'T-49-03 / and SPA paths give index.html with no-cache (R-50-01)',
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
  'T-49-03 /assets files are immutable, missing ones are 404 (R-50-01)',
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

test(
  'T-51-02 .mjs under /assets is JavaScript and immutable, .js .css .woff2 keep their types (R-51-02)',
  { skip },
  async () => {
    const immutable = 'public, max-age=31536000, immutable'
    const expected = {
      '/assets/worker-abc.mjs': /^application\/javascript/,
      '/assets/app-abc.js': /^application\/javascript/,
      '/assets/app-abc.css': /^text\/css/,
      '/assets/font-abc.woff2': /^font\/woff2/,
    }
    for (const [path, type] of Object.entries(expected)) {
      const res = await get(path)
      assert.equal(res.status, 200, path)
      assert.match(res.headers.get('content-type'), type, path)
      assert.equal(res.headers.get('cache-control'), immutable, path)
    }
    assert.equal((await get('/assets/missing.mjs')).status, 404)
    assert.equal((await get('/assets/.hidden.mjs')).status, 404)
  },
)

test(
  'T-49-03 /api reaches the API without the prefix (R-50-01)',
  { skip },
  async () => {
    newRequests()
    const health = await get('/api/health')
    assert.equal(await health.text(), 'STUB')
    const events = await get('/api/trips/t1/events')
    assert.equal(await events.text(), 'STUB')
    assert.deepEqual(
      newRequests().map((s) => s.u),
      ['/health', '/trips/t1/events'],
    )
  },
)

test(
  'T-49-03 join preview: bots reach the API, browsers get index.html (R-50-01)',
  { skip },
  async () => {
    newRequests()
    const bot = await get('/join/ABC-DEFG', { 'user-agent': 'Discordbot/2.0' })
    assert.equal(await bot.text(), 'STUB')
    assert.deepEqual(
      newRequests().map((s) => s.u),
      ['/join/ABC-DEFG'],
    )
    const person = await get('/join/ABC-DEFG', { 'user-agent': firefox })
    assert.match(await person.text(), /INDEX-FIXTURE/)
    assert.equal(person.headers.get('cache-control'), 'no-cache')
    assert.equal(newRequests().length, 0)
  },
)

test(
  'T-49-03 dev server paths and dotfiles answer 404 (R-50-01)',
  { skip },
  async () => {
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
  },
)

test(
  'T-49-03 /REVISION answers the sha as text/plain (R-50-01)',
  { skip },
  async () => {
    const res = await get('/REVISION')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /^text\/plain/)
    assert.equal((await res.text()).trim(), sha)
  },
)

test(
  'T-49-03 the config sends no server version (R-50-01)',
  { skip },
  async () => {
    const res = await get('/')
    assert.equal(res.headers.get('server'), 'nginx')
  },
)

test(
  'T-50-01 the query string and encoded characters reach the API unchanged',
  { skip },
  async () => {
    newRequests()
    const paths = [
      '/api/places?q=Z%C3%BCrich&limit=5',
      '/api/files/a%20b%2Fc.png?x=1&y=%26',
      '/api/trips/%E2%9C%93?',
    ]
    for (const path of paths) assert.equal(await rawStatus(path), 200, path)
    assert.deepEqual(
      newRequests().map((s) => s.u),
      paths.map((p) => p.replace(/^\/api/, '')),
    )
  },
)

test(
  'T-50-01 a 30 MB upload passes through a read-only 64 MB container',
  { skip },
  async () => {
    newRequests()
    const body = Buffer.alloc(30 * 1024 * 1024, 7)
    const res = await fetch(`${base}/api/x`, { method: 'POST', body })
    assert.equal(res.status, 200)
    const [seen] = newRequests()
    assert.equal(seen.m, 'POST')
    assert.equal(seen.bytes, body.length)
    assert.equal(
      docker(['inspect', '--format', '{{.State.OOMKilled}}', web]).trim(),
      'false',
    )
    const tooBig = await fetch(`${base}/api/x`, {
      method: 'POST',
      body: Buffer.alloc(56 * 1024 * 1024, 7),
    })
    assert.equal(tooBig.status, 413)
  },
)

test(
  'T-50-01 nginx starts while api is down and answers 502 for /api',
  { skip },
  async () => {
    const id = `tb50-nginx-down-${process.pid}`
    const port = await freePort()
    const html = join(tmp, 'html')
    // Its own network: no container is called `api` there.
    const lonely = `${id}-net`
    docker(['network', 'create', lonely])
    try {
      docker([
        'run',
        '-d',
        '--rm',
        '--name',
        id,
        '--network',
        lonely,
        '-p',
        `127.0.0.1:${port}:8080`,
        '-v',
        `${conf}:/etc/nginx/conf.d/default.conf:ro`,
        '-v',
        `${confDir}:/etc/nginx/trip-board:ro`,
        '-v',
        `${html}:/usr/share/nginx/html:ro`,
        nginx,
      ])
      let res
      for (let i = 0; i < 50 && !res; i++) {
        res = await fetch(`http://127.0.0.1:${port}/REVISION`).catch(() => null)
        if (!res) await new Promise((r) => setTimeout(r, 100))
      }
      assert.equal(res?.status, 200)
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/x`)).status, 502)
    } finally {
      spawnSync('docker', ['kill', id], { stdio: 'ignore' })
      spawnSync('docker', ['network', 'rm', lonely], { stdio: 'ignore' })
    }
  },
)

test(
  'T-63-06 pages and files carry the security headers once, API replies none of nginx (R-63-06)',
  { skip },
  async () => {
    const html = readFileSync(
      new URL('../apps/web/index.html', import.meta.url),
      'utf8',
    )
    const inline = /<script>([\s\S]*?)<\/script>/.exec(html)[1]
    const hash = createHash('sha256').update(inline).digest('base64')
    const images = 'https://upload.wikimedia.org https://cdn.discordapp.com'
    const tiles = 'https://tiles.openfreemap.org'
    const policy = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      `script-src 'self' 'sha256-${hash}'`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' blob: data: ${tiles} ${images}`,
      `connect-src 'self' ${tiles} ${images}`,
      `font-src 'self' ${tiles}`,
      "worker-src 'self' blob:",
    ].join('; ')
    const person = { 'user-agent': firefox }
    for (const path of [
      '/',
      '/trips/x',
      '/join/ABC-DEFG',
      '/join/ABC-DEFGHJKM',
      '/assets/app-abc.js',
      '/assets/worker-abc.mjs',
      '/REVISION',
    ]) {
      const res = await get(path, person)
      // A header sent twice would read "a, b".
      assert.equal(res.headers.get('content-security-policy'), policy, path)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path)
      assert.equal(
        res.headers.get('referrer-policy'),
        'strict-origin-when-cross-origin',
        path,
      )
    }
    for (const [path, headers] of [
      ['/api/health', person],
      ['/api/trips/t1/events', person],
      ['/join/ABC-DEFGHJKM', { 'user-agent': 'Discordbot/2.0' }],
    ]) {
      const res = await get(path, headers)
      assert.equal(await res.text(), 'STUB', path)
      assert.equal(res.headers.get('content-security-policy'), null, path)
      assert.equal(res.headers.get('x-content-type-options'), null, path)
    }
    newRequests()
  },
)
