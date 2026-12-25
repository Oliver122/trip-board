import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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
  assert.match(
    j,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/,
  )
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
  assert.match(j, /needs: \[plan, pr-verified,/)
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

test('T-51-01 build job opens the production build in a browser after the start check', () => {
  const j = job('build')
  const at = (re) => {
    const i = j.search(re)
    assert.ok(i >= 0, `${re} not found in the build job`)
    return i
  }
  const order = [
    /ci-start-check\.sh/,
    /pnpm db:seed/,
    /playwright install --with-deps chromium/,
    /bash scripts\/ci-map-check\.sh/,
    /upload-artifact@/,
  ].map(at)
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  )
  assert.doesNotMatch(
    j.slice(at(/pnpm db:seed/)),
    /NODE_ENV=production bash scripts\/ci-map-check/,
  )
  const script = fs.readFileSync(
    fileURLToPath(new URL('./ci-map-check.sh', import.meta.url)),
    'utf8',
  )
  assert.match(
    script,
    /deploy\/nginx\.conf:\/etc\/nginx\/conf\.d\/default\.conf:ro/,
  )
  assert.match(script, /-e NODE_ENV=production/)
  assert.match(script, /--network-alias api/)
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

test('T-50-01 image job runs after static, and on a verified push when static is skipped (R-50-03)', () => {
  const j = job('image')
  assert.match(j, /needs: \[plan, pr-verified, static\]/)
  assert.match(j, /timeout-minutes: \d+/)
  const cond = j.match(/if: (.*)/)[1]
  assert.match(cond, /!cancelled\(\)/)
  assert.match(cond, /needs\.static\.result == 'success'/)
  assert.match(
    cond,
    /needs\.static\.result == 'skipped' && needs\.pr-verified\.outputs\.verified == 'true'/,
  )
  assert.match(j, /permissions:\n\s+contents: read\n\s+packages: write/)
  // packages: write belongs to this job only
  assert.equal(text.match(/packages: write/g).length, 1)
  assert.match(j, /target: api/)
  assert.match(j, /target: web/)
  assert.match(j, /scope=api/)
  assert.match(j, /scope=web/)
  assert.match(j, /REVISION=\$\{\{ github\.sha \}\}/)
  assert.match(j, /COMPOSE_SHA256=/)
})

test('T-50-01 nothing is pushed on pull requests and the push comes last, after scan and smoke', () => {
  const j = job('image')
  assert.doesNotMatch(j, /push: true/)
  const at = (needle) => j.indexOf(needle)
  const main =
    "github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && github.repository == 'Oliver122/trip-board'"
  for (const name of ['Log in to GHCR', 'Push the images']) {
    const step = j.slice(at(`name: ${name}`), at(`name: ${name}`) + 600)
    assert.ok(step.includes(main), `${name} is main-only`)
  }
  assert.ok(at('name: Gate the api image') < at('name: Log in to GHCR'))
  assert.ok(at('name: Gate the web image') < at('name: Log in to GHCR'))
  assert.ok(at('scripts/image-smoke.sh') < at('name: Log in to GHCR'))
  assert.ok(at('name: Log in to GHCR') < at('name: Push the images'))
  assert.match(j, /password: \$\{\{ github\.token \}\}/)
  assert.match(j, /manifest inspect "\$image:\$GITHUB_SHA"/)
})

test('T-50-01 a failed image push is tried three times, and :<sha> is pushed last', () => {
  const step = job('image').split('name: Push the images')[1]
  const script = step.split('run: |\n')[1].replace(/^ {10}/gm, '')
  // `fails` pushes fail before the first one works; `present` is on GHCR.
  const run = (fails, present = '') => {
    const stub = `
      fails=${fails}
      sleep() { :; }
      docker() {
        case "$1" in
          manifest) [ "$3" = "${present}" ] ;;
          push)
            echo "push $2"
            if [ "$fails" -gt 0 ]; then fails=$((fails - 1)); return 1; fi ;;
        esac
      }
    `
    const r = spawnSync('bash', ['-e', '-c', stub + script], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        API_IMAGE: 'api',
        WEB_IMAGE: 'web',
        GITHUB_SHA: 'abc',
      },
    })
    return { status: r.status, pushes: r.stdout.match(/^push .*$/gm) ?? [] }
  }
  const all = ['push api:main', 'push api:abc', 'push web:main', 'push web:abc']
  assert.deepEqual(run(0), { status: 0, pushes: all })
  assert.deepEqual(run(2), {
    status: 0,
    pushes: ['push api:main', 'push api:main', ...all],
  })
  assert.deepEqual(run(3), {
    status: 1,
    pushes: ['push api:main', 'push api:main', 'push api:main'],
  })
  assert.deepEqual(run(0, 'api:abc'), { status: 0, pushes: all.slice(2) })
})

test('T-50-03 Trivy writes the table to the summary before the gate, and the gate ignores unfixed findings (R-50-04)', () => {
  const j = job('image')
  assert.match(j, /GITHUB_STEP_SUMMARY/)
  assert.match(
    j,
    /name: Write the findings to the job summary\n\s+if: \$\{\{ !cancelled\(\) \}\}/,
  )
  const gates = j.split('name: Gate the ').slice(1)
  assert.equal(gates.length, 2)
  for (const g of gates) {
    assert.match(g, /severity: HIGH,CRITICAL/)
    assert.match(g, /ignore-unfixed: true/)
    assert.match(g, /exit-code: '1'/)
  }
  assert.ok(
    j.indexOf('GITHUB_STEP_SUMMARY') < j.indexOf('name: Gate the api image'),
  )
})

test('T-50-04 the image job runs the smoke test on the built images', () => {
  const j = job('image')
  assert.match(j, /IMAGE_TAG: \$\{\{ github\.sha \}\}/)
  assert.match(j, /run: bash scripts\/image-smoke\.sh/)
  // 80 and 443 can be taken on a runner; compose.test.mjs checks the real ports.
  assert.match(j, /SMOKE_PORT: '18080'\n\s+SMOKE_TLS_PORT: '18443'/)
})

test('T-69-02 the image job restores a dump before the images are pushed', () => {
  const j = job('image')
  const at = j.indexOf('run: bash scripts/image-restore.sh')
  assert.ok(at > 0 && at < j.indexOf('name: Log in to GHCR'))
})

test('T-50-01 third-party actions of the image job are pinned by commit SHA', () => {
  const uses = [...job('image').matchAll(/uses: (\S+)(.*)/g)]
  assert.ok(uses.length >= 5)
  for (const [, ref, rest] of uses) {
    if (ref.startsWith('actions/')) continue
    assert.match(ref, /@[0-9a-f]{40}$/, ref)
    assert.match(rest, /# v\d/, ref)
  }
})

test('T-50-01 ci-passed needs the image job', () => {
  assert.match(job('ci-passed'), /needs: \[plan, pr-verified, static, image,/)
})

test('T-50-03 deploy job installs no node tooling and runs the image deploy (R-50-08)', () => {
  const j = job('deploy')
  const at = (needle) => j.indexOf(needle)
  assert.doesNotMatch(j, /pnpm|setup-node/)
  assert.ok(at('write-deploy-env.sh') < at('deploy.sh "$GITHUB_SHA"'))
  assert.ok(at('deploy.sh "$GITHUB_SHA"') < at('deploy-health.sh'))
  assert.match(j, /POSTGRES_PASSWORD: \$\{\{ secrets\.POSTGRES_PASSWORD \}\}/)
  // R-79-05
  assert.match(j, /API_DB_PASSWORD: \$\{\{ secrets\.API_DB_PASSWORD \}\}/)
  assert.match(
    j,
    /MINIO_ROOT_PASSWORD: \$\{\{ secrets\.MINIO_ROOT_PASSWORD \}\}/,
  )
  assert.match(j, /GHCR_READ_TOKEN: \$\{\{ secrets\.GHCR_READ_TOKEN \}\}/)
  assert.doesNotMatch(j, /DATABASE_URL|WEB_PORT|API_PORT|DEPLOY_PATH/)
  // R-59-09: another S3 provider is chosen with these two.
  assert.match(j, /S3_ENDPOINT: \$\{\{ vars\.S3_ENDPOINT \}\}/)
  assert.match(j, /S3_SECRET_KEY: \$\{\{ secrets\.S3_SECRET_KEY \}\}/)
  assert.match(
    j,
    /if: always\(\)\n\s+run: rm -f "\$RUNNER_TEMP\/server\.env" "\$RUNNER_TEMP\/deploy_key"/,
  )
})

test('T-65-04 the triggers include dev and main pushes', () => {
  assert.match(text, /^ {2}push:\n {4}branches: \[main, dev\]$/m)
})

test('T-65-04 plan is the first job and e2e takes its matrix from it', () => {
  assert.match(text, /^jobs:\n(?: {2}#.*\n)*? {2}plan:\n/m)
  const j = job('plan')
  assert.match(j, /fetch-depth: 0/)
  assert.match(j, /run: node scripts\/ci-plan\.mjs/)
  assert.match(j, /matrix: \$\{\{ steps\.plan\.outputs\.matrix \}\}/)
  const e2e = job('e2e')
  assert.match(
    e2e,
    /matrix: \$\{\{ fromJson\(needs\.plan\.outputs\.matrix\) \}\}/,
  )
  assert.match(e2e, /needs: \[plan, /)
  assert.match(e2e, /--pass-with-no-tests \$SPECS/)
  assert.doesNotMatch(e2e, /- project: /)
})

test('T-65-04 static and build do not depend on the mode, image does', () => {
  for (const name of ['static', 'build']) {
    assert.doesNotMatch(job(name), /needs\.plan|mode/, name)
  }
  const image = job('image')
  assert.match(image, /needs: \[plan, /)
  assert.match(image, /needs\.plan\.outputs\.image == 'true'/)
})

test('T-65-04 image push, login and deploy are limited to main', () => {
  const image = job('image')
  const guarded = [
    ...image.matchAll(/- name: (Log in to GHCR|Push the images)\n\s+if: (.*)/g),
  ]
  assert.equal(guarded.length, 2)
  for (const [, , cond] of guarded) {
    assert.match(cond, /github\.ref == 'refs\/heads\/main'/)
  }
  assert.match(job('deploy'), /github\.ref == 'refs\/heads\/main'/)
})

test('T-65-04 tested-tree is uploaded only by a pull request run in full mode', () => {
  const j = job('ci-passed')
  const steps = j.slice(j.indexOf('Record the tested tree'))
  const conds = [...steps.matchAll(/if: (\$\{\{ success\(\).*\}\})/g)]
  assert.equal(conds.length, 2)
  for (const [, cond] of conds) {
    assert.match(cond, /github\.event_name == 'pull_request'/)
    assert.match(cond, /needs\.plan\.outputs\.mode == 'full'/)
  }
  assert.match(j, /REF: \$\{\{ github\.ref \}\}/)
})

test('T-65-04 a push run is never cancelled, a pull request run is', () => {
  assert.match(
    text,
    /^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m,
  )
})

test('T-65-04 every Dependabot entry has target-branch dev (R-65-07)', () => {
  const file = fs.readFileSync(
    fileURLToPath(new URL('../.github/dependabot.yml', import.meta.url)),
    'utf8',
  )
  const entries = file.split(/^ {2}- package-ecosystem: /m).slice(1)
  assert.equal(entries.length, 4)
  for (const entry of entries) {
    assert.match(entry, /^ {4}target-branch: dev$/m, entry.split('\n')[0])
  }
})
