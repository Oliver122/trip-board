import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'

// R-50-02: base images are pinned by digest. No YAML parser in the repo, so
// the Dockerfile and the Compose file are read as text.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const digest = /@sha256:[0-9a-f]{64}$/
const appImage = /^ghcr\.io\/oliver122\/trip-board-(api|web):/

function lines(text) {
  return text.split('\n').map((line) => line.replace(/\s+#.*$/, '').trim())
}

test('T-50-02 every FROM in the Dockerfile is pinned by digest', () => {
  const rows = lines(read('../Dockerfile'))
  const args = new Map()
  for (const row of rows) {
    const m = /^ARG\s+(\w+)=(\S+)$/.exec(row)
    if (m) args.set(m[1], m[2])
  }
  const stages = new Set()
  const bases = []
  for (const row of rows) {
    const m = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?$/i.exec(row)
    if (!m) continue
    // A stage that builds on an earlier stage needs no digest.
    if (!stages.has(m[1])) {
      const ref = m[1].replace(
        /\$\{(\w+)\}/g,
        (_, name) => args.get(name) ?? '',
      )
      bases.push(ref)
    }
    if (m[2]) stages.add(m[2])
  }
  assert.ok(bases.length >= 2, 'expected at least the node and nginx bases')
  for (const ref of bases) assert.match(ref, digest, ref)
  assert.ok(
    bases.some((ref) => ref.startsWith('node:26')),
    'node base',
  )
  assert.ok(
    bases.some((ref) => ref.startsWith('nginxinc/nginx-unprivileged:')),
    'nginx base',
  )
})

test('T-50-02 every image in deploy/compose.yaml but the app images is pinned', () => {
  const images = lines(read('../deploy/compose.yaml'))
    .map((row) => /^image:\s*(.+)$/.exec(row)?.[1])
    .filter(Boolean)
    .map((ref) => ref.replace(/^['"]|['"]$/g, ''))
  assert.ok(images.length >= 5, `expected five services, got ${images}`)
  const others = images.filter((ref) => !appImage.test(ref))
  assert.ok(
    others.some((ref) => ref.startsWith('postgres:')),
    'postgres',
  )
  assert.ok(
    others.some((ref) => ref.includes('minio')),
    'minio',
  )
  for (const ref of others) assert.match(ref, digest, ref)
  for (const ref of images.filter((r) => appImage.test(r)))
    assert.match(ref, /:\$\{IMAGE_TAG:\?/, ref)
})

function dependabot() {
  const text = read('../.github/dependabot.yml')
  const blocks = new Map()
  for (const block of text.split(/^ {2}- /m).slice(1))
    blocks.set(/package-ecosystem:\s*(\S+)/.exec(block)?.[1], block)
  return blocks
}

// The names below `groups:`, each with its settings.
function groups(block) {
  const body = /^ {4}groups:\n((?: {6}.*\n)+)/m.exec(block)?.[1] ?? ''
  const parts = body.split(/^ {6}(\S+):\n/m).slice(1)
  return Object.fromEntries(
    parts.flatMap((name, i) =>
      i % 2 ? [] : [[name, parts[i + 1].trim().split(/\n\s*/)]],
    ),
  )
}

test('T-50-02 T-80-01 dependabot checks every area monthly into dev, without Postgres majors', () => {
  const blocks = dependabot()
  assert.deepEqual(
    [...blocks.keys()],
    ['docker', 'docker-compose', 'github-actions', 'npm'],
  )
  for (const [eco, block] of blocks) {
    assert.match(block, /interval:\s*monthly/, `${eco} monthly`)
    assert.match(block, /^ {4}target-branch: dev$/m, `${eco} into dev`)
    if (eco !== 'npm')
      assert.deepEqual(groups(block), { [eco]: ["patterns: ['*']"] })
  }
  assert.match(
    blocks.get('docker-compose'),
    /dependency-name: postgres\n\s+update-types: \['version-update:semver-major'\]/,
  )
})

test('T-80-01 npm has one group for small updates and one for majors, without TypeScript majors', () => {
  const npm = dependabot().get('npm')
  assert.deepEqual(groups(npm), {
    'npm-small': ["patterns: ['*']", "update-types: ['minor', 'patch']"],
    'npm-major': ["patterns: ['*']", "update-types: ['major']"],
  })
  const ignored = npm.slice(npm.indexOf('    ignore:\n'))
  assert.deepEqual(ignored.match(/dependency-name: \S+/g), [
    'dependency-name: typescript',
  ])
  assert.match(
    ignored,
    /Remove this exception when(?:.*\n\s+#)+ of typescript-eslint allows version 7.*\n\s+- dependency-name: typescript\n\s+update-types: \['version-update:semver-major'\]/,
  )
})
