import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const text = fs.readFileSync(
  fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
  'utf8',
)

// The text of a top-level job: from "  name:" to the next two-space key.
function job(name) {
  const m = text.match(new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)*)`, 'm'))
  assert.ok(m, `job ${name} not found`)
  return m[1]
}

test('T-36-02 workflow_dispatch is a trigger', () => {
  assert.match(text, /^on:\n(?: {2}.*\n)*? {2}workflow_dispatch:/m)
})

test('T-36-02 pr-verified runs only on push, reads actions, exposes verified', () => {
  const j = job('pr-verified')
  assert.match(j, /if: github\.event_name == 'push'/)
  assert.match(j, /actions: read/)
  assert.match(j, /outputs:\n\s+verified:/)
})

test("T-36-02 test jobs skip when verified == 'true' and run on dispatch", () => {
  for (const name of ['static', 'build', 'e2e', 'e2e-report']) {
    const j = job(name)
    assert.match(j, /needs\.pr-verified\.outputs\.verified != 'true'/, name)
    assert.match(j, /needs: .*pr-verified/, name)
    // a skipped pr-verified (pull request, dispatch) must not skip the job
    assert.match(j, /!cancelled\(\)/, name)
  }
})

test('T-36-02 ci-passed needs pr-verified and uploads tested-tree on pull requests only', () => {
  const j = job('ci-passed')
  assert.match(j, /needs: \[pr-verified,/)
  assert.match(j, /EVENT_NAME: \$\{\{ github\.event_name \}\}/)
  const upload = j.slice(j.indexOf('upload-artifact'))
  assert.match(upload, /name: tested-tree-/)
  assert.match(upload, /success\(\) && github\.event_name == 'pull_request'/)
  assert.match(upload, /retention-days: 30/)
})

test('T-36-02 deploy keeps main-only conditions and runs after dispatch', () => {
  const j = job('deploy')
  assert.match(j, /needs: ci-passed/)
  assert.match(j, /github\.ref == 'refs\/heads\/main'/)
  assert.match(j, /github\.event_name == 'workflow_dispatch'/)
  assert.match(j, /github\.repository == 'Oliver122\/trip-board'/)
  // success() also counts the test jobs skipped after pr-verified, which
  // skipped every verified deploy; only ci-passed's own result may decide.
  assert.match(j, /!cancelled\(\) && needs\.ci-passed\.result == 'success'/)
  assert.doesNotMatch(j, /if: \$\{\{ success\(\)/)
})

test('e2e runs every shard once: two for chromium, three for firefox, four for webkit (C-OPS-21)', () => {
  const shards = {}
  for (const [, project, , shard] of job('e2e').matchAll(
    /- project: (\w+)\n\s+browser: (\w+)\n(?:\s+shard: (\S+)\n)?/g,
  )) {
    ;(shards[project] ??= []).push(shard ?? 'all')
  }
  assert.deepEqual(shards, {
    chromium: ['1/2', '2/2'],
    firefox: ['1/3', '2/3', '3/3'],
    webkit: ['1/4', '2/4', '3/4', '4/4'],
    mobile: ['all'],
  })
})

test('T-39-02 build job checks that no locale copy is built', () => {
  assert.match(job('build'), /run: test ! -e apps\/web\/dist\/locales/)
})

test('T-36-02 pull_request has no branch filter (R-35-11)', () => {
  assert.match(text, /^ {2}pull_request:\n(?! {4})/m)
})

test('T-48-08 static runs pnpm deadcode right after pnpm typecheck (R-48-07)', () => {
  const j = job('static')
  assert.match(j, /- run: pnpm typecheck\n\s+- run: pnpm deadcode\n/)
})

test('T-48-03 Playwright fails flaky tests and forbids .only in CI (R-48-02)', () => {
  const cfg = fs.readFileSync(
    fileURLToPath(new URL('../playwright.config.ts', import.meta.url)),
    'utf8',
  )
  assert.match(cfg, /forbidOnly: !!process\.env\.CI/)
  assert.match(cfg, /failOnFlakyTests: !!process\.env\.CI/)
})

test('T-49-01 build job migrates with the built CLI and checks the production start', () => {
  const j = job('build')
  assert.match(j, /image: postgres:16/)
  assert.match(j, /name: Start MinIO/)
  assert.ok(
    j.indexOf('run: pnpm build') < j.indexOf('dist/cli.mjs migrate'),
    'migrate runs after the build',
  )
  assert.match(j, /run: node apps\/api\/dist\/cli\.mjs migrate/)
  assert.match(j, /ci-start-check\.sh/)
  assert.match(j, /WEB_ORIGIN: http:\/\/127\.0\.0\.1:5180/)
  const script = fs.readFileSync(
    fileURLToPath(new URL('./ci-start-check.sh', import.meta.url)),
    'utf8',
  )
  assert.match(script, /pnpm start/)
  assert.match(script, /\/health/)
  assert.match(script, /vite\|tsx\|esbuild/)
})

test('T-49-01 deploy job installs dependencies before the Deploy step (R-49-01)', () => {
  const j = job('deploy')
  const at = (needle) => j.indexOf(needle)
  assert.ok(at('pnpm/action-setup@v5') > -1)
  assert.match(
    j,
    /actions\/setup-node@v5\n\s+with:\n\s+node-version: 22\n\s+cache: pnpm/,
  )
  assert.ok(at('pnpm install --frozen-lockfile') > -1)
  assert.ok(at('pnpm install --frozen-lockfile') < at('name: Deploy\n'))
})
