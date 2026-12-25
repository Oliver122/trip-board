import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, URL } from 'node:url'

// R-51-01, R-51-03: the real script on small dist folders. Every fixture is
// valid except for the one thing its test is about.
const script = fileURLToPath(new URL('./check-bundle.mjs', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'check-bundle-'))
let count = 0

after(() => rmSync(root, { recursive: true, force: true }))

const base = {
  'index-1.js': 'console.log("app")',
  'TripMap-1.js': 'import("maplibre-gl");',
  'ImportDialog-1.js': 'console.log("dialog")',
  'BoardPage-1.js': 'console.log("board")',
  'SchedulePage-1.js': 'console.log("schedule")',
  'TripSettingsPage-1.js': 'console.log("settings")',
  'BigPictures-1.js': 'console.log("pictures")',
  'maplibre-gl-worker-1.js': '(function(){self.onmessage=function(){}})()',
}

// The map chunk must keep naming maplibre-gl, so fixtures only add to it.
const tripMap = (code) => `${base['TripMap-1.js']}\n${code}`

function run(changes, preloaded = []) {
  const dir = join(root, String(count++))
  const files = { ...base, ...changes }
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(
    join(dir, 'index.html'),
    [
      '<script type="module" src="/assets/index-1.js"></script>',
      ...preloaded.map(
        (name) => `<link rel="modulepreload" href="/assets/${name}">`,
      ),
    ].join('\n'),
  )
  for (const [name, content] of Object.entries(files)) {
    if (content !== null) writeFileSync(join(dir, 'assets', name), content)
  }
  const result = spawnSync('node', [script, dir], { encoding: 'utf8' })
  return { status: result.status, out: result.stdout + result.stderr }
}

test('T-51-03 a valid folder passes', () => {
  const { status, out } = run({})
  assert.equal(status, 0, out)
})

test('T-51-03 a worker importing a missing file names both files', () => {
  const { status, out } = run({
    'maplibre-gl-worker-1.js': 'import"./maplibre-gl-shared.mjs";',
  })
  assert.equal(status, 1)
  assert.match(out, /maplibre-gl-worker-1\.js/)
  assert.match(out, /maplibre-gl-shared\.mjs/)
})

test('T-51-03 a static import of a missing file names both files', () => {
  const { status, out } = run({
    'TripMap-1.js': tripMap(
      'import a from "./gone.js";export * from "./gone2.js";',
    ),
  })
  assert.equal(status, 1)
  assert.match(out, /Import of a file that is not in the build/)
  assert.match(out, /TripMap-1\.js imports \.\/gone\.js/)
  assert.match(out, /TripMap-1\.js imports \.\/gone2\.js/)
})

test('T-51-03 a missing dynamic import names both files', () => {
  for (const call of ['import("./x.js")', 'import(`./x.js`)']) {
    const { status, out } = run({ 'TripMap-1.js': tripMap(`${call};`) })
    assert.equal(status, 1, call)
    assert.match(out, /TripMap-1\.js imports \.\/x\.js/, call)
  }
})

test('T-51-03 imports whose target exists pass', () => {
  const { status, out } = run({
    'TripMap-1.js': tripMap(
      'import a from "./util-1.js";import("./ImportDialog-1.js")',
    ),
    'util-1.js': 'export default 1',
  })
  assert.equal(status, 0, out)
})

test('T-51-03 import-like text in a string, comment, template and regex passes', () => {
  const { status, out } = run({
    'TripMap-1.js': tripMap(
      [
        'const a = \'import "./nope.js"\'',
        '// import b from "./nope2.js"',
        '/* import("./nope3.js") */',
        'const c = `export * from "./nope4.js"`',
        'const d = /import\\("\\.\\/nope5\\.js"\\)/',
      ].join('\n'),
    ),
  })
  assert.equal(status, 0, out)
})

test('T-51-03 a worker with import(variable) passes', () => {
  const { status, out } = run({
    'maplibre-gl-worker-1.js': 'async function f(e){await import(e)}',
  })
  assert.equal(status, 0, out)
})

test('T-51-03 a worker that imports an existing file still fails', () => {
  const { status, out } = run({
    'maplibre-gl-worker-1.js': 'import "./util-1.js"',
    'util-1.js': 'export default 1',
  })
  assert.equal(status, 1)
  assert.match(out, /maplibre-gl-worker-1\.js imports another file/)
  assert.match(out, /\.\/util-1\.js/)
})

test('T-51-03 an .mjs worker fails', () => {
  const { status, out } = run({
    'maplibre-gl-worker-1.js': null,
    'maplibre-gl-worker-1.mjs': 'self.onmessage=function(){}',
  })
  assert.equal(status, 1)
  assert.match(out, /Unexpected \.mjs file/)
})

test('T-51-03 two worker files fail, and none fails', () => {
  const two = run({ 'maplibre-gl-worker-2.js': 'self.onmessage=function(){}' })
  assert.equal(two.status, 1)
  assert.match(two.out, /exactly one maplibre-gl-worker-\*\.js.*found 2/)
  const none = run({ 'maplibre-gl-worker-1.js': null })
  assert.equal(none.status, 1)
  assert.match(none.out, /exactly one maplibre-gl-worker-\*\.js.*found 0/)
})

test('T-74-01 a board, schedule, settings or import file in the first load fails and is named', () => {
  for (const name of [
    'BoardPage-1.js',
    'SchedulePage-1.js',
    'TripSettingsPage-1.js',
    'ImportDialog-1.js',
  ]) {
    const { status, out } = run({}, [name])
    assert.equal(status, 1, name)
    assert.match(out, /is part of the first load/, name)
    assert.ok(out.includes(name), out)
  }
})

test('T-74-01 a page without a file of its own fails', () => {
  for (const name of ['BoardPage', 'SchedulePage', 'TripSettingsPage']) {
    const { status, out } = run({ [`${name}-1.js`]: null })
    assert.equal(status, 1, name)
    assert.match(out, new RegExp(`Expected a separate chunk .*${name}-`))
  }
})

test('T-74-01 the good folder passes, also with another file preloaded', () => {
  const { status, out } = run({ 'util-1.js': 'export default 1' }, [
    'util-1.js',
  ])
  assert.equal(status, 0, out)
})

test('T-57-12 the big pictures without a file of their own, or in the first load, fail and are named', () => {
  const missing = run({ 'BigPictures-1.js': null })
  assert.equal(missing.status, 1)
  assert.match(missing.out, /Expected a separate chunk .*BigPictures-/)
  const early = run({}, ['BigPictures-1.js'])
  assert.equal(early.status, 1)
  assert.match(early.out, /is part of the first load: BigPictures-1\.js/)
})
