import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { after, before, test } from 'node:test'
import { fileURLToPath, URL } from 'node:url'
import { shouldPost } from './uptime.mjs'

const SHA = 'a'.repeat(39) + 'b'
const script = fileURLToPath(new URL('./uptime.mjs', import.meta.url))

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` }),
    )
  })
}

// Stubs share mutable state that each test resets.
const state = { healthCalls: 0, health: [], runs: [], posts: [] }
let site, github, discord

before(async () => {
  site = await listen((req, res) => {
    if (req.url === '/api/health') {
      const answer =
        state.health[Math.min(state.healthCalls++, state.health.length - 1)]
      res.writeHead(answer.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer.body ?? {}))
    } else if (req.url === '/REVISION') {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end(`${SHA}\n`)
    } else {
      res.writeHead(404).end()
    }
  })
  github = await listen((req, res) => {
    assert.match(
      req.url,
      /^\/repos\/o\/r\/actions\/workflows\/uptime\.yml\/runs\?status=completed/,
    )
    assert.equal(req.headers.authorization, 'Bearer tok')
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ workflow_runs: state.runs }))
  })
  discord = await listen((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      state.posts.push(JSON.parse(body))
      res.writeHead(204).end()
    })
  })
})

after(() => {
  for (const s of [site, github, discord]) s.server.close()
})

function run({ health, runs }) {
  Object.assign(state, { healthCalls: 0, health, runs, posts: [] })
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env: {
        PATH: process.env.PATH,
        WEB_ORIGIN: site.url,
        ADMIN_DISCORD_WEBHOOK_URL: `${discord.url}/hook/secret-token`,
        GITHUB_API_URL: github.url,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_TOKEN: 'tok',
        GITHUB_RUN_ID: '100',
        GITHUB_SERVER_URL: 'https://github.example',
        UPTIME_RETRY_MS: '10',
      },
    })
    let out = ''
    child.stdout.on('data', (c) => (out += c))
    child.stderr.on('data', (c) => (out += c))
    child.on('close', (code) => resolve({ code, out }))
  })
}

const down = [{ status: 500 }]
const up = [{ status: 200, body: { status: 'ok', db: 'ok' } }]
const done = (id, conclusion) => ({ id, conclusion })

test('T-49-06 failing health after a success posts once with status and commit', async () => {
  const r = await run({ health: down, runs: [done(99, 'success')] })
  assert.equal(r.code, 1)
  assert.equal(state.healthCalls, 3)
  assert.equal(state.posts.length, 1)
  const { content } = state.posts[0]
  assert.match(content, /HTTP 500/)
  assert.ok(content.includes(SHA))
  assert.ok(content.includes('https://github.example/o/r/actions/runs/100'))
  assert.ok(content.includes(site.url))
  assert.ok(!r.out.includes('secret-token'))
})

test('T-49-06 a second failing run posts nothing', async () => {
  const r = await run({
    health: down,
    runs: [done(99, 'failure'), done(98, 'success')],
  })
  assert.equal(r.code, 1)
  assert.equal(state.posts.length, 0)
})

test('T-49-06 a healthy site exits 0 and posts nothing', async () => {
  const r = await run({ health: up, runs: [done(99, 'success')] })
  assert.equal(r.code, 0)
  assert.equal(state.posts.length, 0)
})

test('T-49-06 after a green run the next failure posts again', async () => {
  const r = await run({
    health: down,
    runs: [done(99, 'success'), done(98, 'failure')],
  })
  assert.equal(r.code, 1)
  assert.equal(state.posts.length, 1)
})

test('T-49-06 a try that succeeds after a failure exits 0', async () => {
  const r = await run({
    health: [{ status: 500 }, ...up],
    runs: [done(99, 'success')],
  })
  assert.equal(r.code, 0)
  assert.equal(state.healthCalls, 2)
  assert.equal(state.posts.length, 0)
})

test('T-49-06 db not ok counts as down', async () => {
  const r = await run({
    health: [{ status: 200, body: { status: 'ok', db: 'down' } }],
    runs: [],
  })
  assert.equal(r.code, 1)
  assert.equal(state.posts.length, 1)
})

test('T-49-06 shouldPost skips the current run, ignores cancelled and skipped', () => {
  assert.equal(shouldPost([], 5), true)
  assert.equal(shouldPost([done(4, 'success')], 5), true)
  assert.equal(shouldPost([done(4, 'failure')], 5), false)
  // the current run is not the "previous" run
  assert.equal(shouldPost([done(5, 'failure'), done(4, 'success')], 5), true)
  assert.equal(shouldPost([done(5, 'success'), done(4, 'failure')], 5), false)
  // cancelled and skipped runs say nothing about the last alert
  assert.equal(shouldPost([done(4, 'cancelled'), done(3, 'failure')], 5), false)
  assert.equal(shouldPost([done(4, 'skipped'), done(3, 'success')], 5), true)
  assert.equal(shouldPost([done('4', 'failure')], 4), true)
})

test('T-49-06 uptime.yml runs every 15 minutes in production and reads actions', () => {
  const text = fs.readFileSync(
    fileURLToPath(new URL('../.github/workflows/uptime.yml', import.meta.url)),
    'utf8',
  )
  assert.match(
    text,
    /^on:\n(?: {2}.*\n)*? {2}schedule:\n\s+- cron: '\*\/15 \* \* \* \*'/m,
  )
  assert.match(text, /^on:\n(?: {2}.*\n)*? {2}workflow_dispatch:/m)
  assert.match(text, /environment: production/)
  assert.match(text, /actions: read/)
  assert.match(text, /node scripts\/uptime\.mjs/)
  assert.match(
    text,
    /ADMIN_DISCORD_WEBHOOK_URL: \$\{\{ secrets\.ADMIN_DISCORD_WEBHOOK_URL \}\}/,
  )
})
