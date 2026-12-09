import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./deploy-health.sh', import.meta.url))
const devPaths = ['/@vite/client', '/src/main.tsx', '/@id/__x00__']

let server
let origin
let tmp
const answers = new Map()

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'deploy-health-'))
  server = createServer((req, res) => {
    const path = req.url ?? ''
    if (path === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: 'ok', db: 'ok' }))
      return
    }
    res.writeHead(answers.get(path) ?? 404)
    res.end('x')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})

after(() => {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
})

function run(env) {
  return new Promise((resolve) => {
    const child = spawn('bash', [script], {
      env: {
        PATH: process.env.PATH,
        WEB_ORIGIN: origin,
        RUNNER_TEMP: tmp,
        ...env,
      },
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('close', (code) => resolve({ code, stderr }))
  })
}

test('T-49-04 exits 0 when health is ok and the three dev paths answer 404', async () => {
  answers.clear()
  const summary = join(tmp, 'summary.md')
  const result = await run({ GITHUB_STEP_SUMMARY: summary })
  assert.equal(result.code, 0, result.stderr)
  const text = readFileSync(summary, 'utf8')
  for (const path of devPaths) assert.ok(text.includes(path), path)
})

test('T-49-04 exits 1 naming /@vite/client when it answers 200', async () => {
  answers.set('/@vite/client', 200)
  const result = await run({})
  assert.equal(result.code, 1)
  assert.match(result.stderr, /\/@vite\/client answered 200, expected 404/)
  assert.doesNotMatch(result.stderr, /\/src\/main\.tsx/)
})
