import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

// T-58-06 (R-58-08): the guide says what it must, and the key of the origin
// certificate has no way into GitHub, Compose, an env file or the repository.
const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path) => readFileSync(`${root}${path}`, 'utf8')
const guide = read('docs/HTTPS.md')

test('T-58-06 the guide names the folder, both files, both settings and the callback', () => {
  for (const text of [
    '/opt/trip-board/tls',
    'origin.pem',
    'origin.key',
    'Authenticated Origin Pulls',
    'Full (strict)',
    'https://trips.olivers-homelab2.cc/api/auth/discord/callback',
  ]) {
    assert.ok(guide.includes(text), text)
  }
})

test('T-58-06 the parts come in order, WEB_ORIGIN last', () => {
  const headings = guide.match(/^## .*$/gm)
  const order = [
    /What changes/,
    /origin certificate/,
    /Copy both files/,
    /Cloudflare settings/,
    /Discord redirect/,
    /`WEB_ORIGIN`/,
    /Going back/,
    /Replace the certificate/,
    /Known limit/,
  ]
  assert.equal(headings.length, order.length, headings.join('\n'))
  order.forEach((pattern, i) => assert.match(headings[i], pattern))
  // Each part that changes something ends with a check.
  const parts = guide.split(/^## /m).slice(1, -1)
  for (const part of parts) {
    assert.match(part, /\*\*Check/, part.split('\n')[0])
  }
})

// The `environment:` blocks of the Compose file, with their entries.
function environmentBlocks(text) {
  const blocks = []
  const lines = text.split('\n')
  lines.forEach((line, start) => {
    const indent = line.match(/^( *)environment:/)?.[1].length
    if (indent === undefined) return
    const block = [line]
    for (const next of lines.slice(start + 1)) {
      if (next.trim() && next.search(/\S/) <= indent) break
      block.push(next)
    }
    blocks.push(block.join('\n'))
  })
  return blocks
}

const keySetting = /origin\.key|TLS_KEY|ORIGIN_KEY|BEGIN [A-Z ]*PRIVATE KEY/i

test('T-58-06 no workflow, Compose environment or env file knows the key', () => {
  const blocks = environmentBlocks(read('deploy/compose.yaml'))
  assert.ok(blocks.length >= 4, `found ${blocks.length} environment blocks`)
  const places = {
    '.env.example': read('.env.example'),
    'deploy.env.example': read('deploy.env.example'),
    'scripts/write-deploy-env.sh': read('scripts/write-deploy-env.sh'),
    'deploy/compose.yaml environment': blocks.join('\n'),
  }
  for (const file of readdirSync(`${root}.github/workflows`)) {
    places[file] = read(`.github/workflows/${file}`)
  }
  for (const [place, text] of Object.entries(places)) {
    assert.doesNotMatch(text, keySetting, place)
  }
})

test('T-58-06 the only certificate or key file in the repository is the CA', () => {
  // A whole PEM block: a line that only names the BEGIN marker (a check, a fake
  // in a test) is not one.
  const pem =
    /-----BEGIN ([A-Z ]*(?:CERTIFICATE|PRIVATE KEY))-----\r?\n(?:[A-Za-z0-9+/=]{16,}\r?\n)+/
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  )
    .split('\0')
    .filter(Boolean)
  const found = files.filter((file) => {
    const stat = lstatSync(`${root}${file}`, { throwIfNoEntry: false })
    return stat?.isFile() && pem.test(read(file))
  })
  assert.deepEqual(found, ['deploy/nginx/cloudflare-origin-pull-ca.pem'])
  assert.doesNotMatch(read(found[0]), /PRIVATE KEY/)
})
