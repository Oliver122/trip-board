import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import ts from 'typescript'

const dist = process.argv[2] ?? 'apps/web/dist'
const budget = 250 * 1024
const html = readFileSync(join(dist, 'index.html'), 'utf8')
const initial = new Set()

for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)) {
  initial.add(match[1].slice(1))
}

if (initial.size === 0) {
  console.error(`No JavaScript found in ${dist}/index.html`)
  process.exit(1)
}

let total = 0
for (const relative of initial) {
  const file = join(dist, relative)
  const bytes = gzipSync(readFileSync(file)).length
  total += bytes
  const source = readFileSync(file, 'utf8')
  if (source.includes('maplibre')) {
    console.error(`Map library is in the first-route bundle: ${relative}`)
    process.exit(1)
  }
}

const assets = readdirSync(join(dist, 'assets'))

// Import specifiers of a script, from its syntax tree: text that only looks
// like an import (string, comment, template, regex) is not a node of that kind.
function importsOf(file) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  )
  const found = []
  const stack = [source]
  while (stack.length > 0) {
    const node = stack.pop()
    let specifier
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    ) {
      specifier = node.moduleSpecifier
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      specifier = node.arguments[0]
    }
    if (specifier) {
      const literal =
        ts.isStringLiteral(specifier) ||
        ts.isNoSubstitutionTemplateLiteral(specifier)
      found.push(literal ? specifier.text : null)
    }
    // A truthy return would stop forEachChild after the first child.
    node.forEachChild((child) => {
      stack.push(child)
    })
  }
  return found
}

const scripts = assets.filter((name) => /\.m?js$/.test(name))
const imports = new Map(
  scripts.map((name) => [name, importsOf(join(dist, 'assets', name))]),
)

const mjs = assets.filter((name) => name.endsWith('.mjs'))
if (mjs.length > 0) {
  console.error(
    `Unexpected .mjs file in ${dist}/assets (nginx may not serve it as JavaScript): ${mjs.join(', ')}`,
  )
  process.exit(1)
}
const workers = assets.filter((name) =>
  /^maplibre-gl-worker-.*\.js$/.test(name),
)
if (workers.length !== 1) {
  console.error(
    `Expected exactly one maplibre-gl-worker-*.js in ${dist}/assets, found ${workers.length}${workers.length ? `: ${workers.join(', ')}` : ''}`,
  )
  process.exit(1)
}
// The worker loads importScripts-style code with import(variable), which has
// no literal target, so only literal specifiers count here.
const workerImports = imports.get(workers[0]).filter((s) => s !== null)
if (workerImports.length > 0) {
  console.error(
    `Map worker ${workers[0]} imports another file (${workerImports.join(', ')}), it must be one self-contained script`,
  )
  process.exit(1)
}

const missing = []
for (const [name, specifiers] of imports) {
  for (const specifier of specifiers) {
    if (!specifier?.startsWith('./') && !specifier?.startsWith('../')) continue
    const target = resolve(dirname(join(dist, 'assets', name)), specifier)
    if (!existsSync(target)) missing.push(`${name} imports ${specifier}`)
  }
}
if (missing.length > 0) {
  console.error(
    `Import of a file that is not in the build:\n${missing.join('\n')}`,
  )
  process.exit(1)
}

// The map itself and the parts of it that load on demand.
const mapChunks = scripts.filter(
  (name) =>
    !workers.includes(name) &&
    readFileSync(join(dist, 'assets', name), 'utf8').includes('maplibre-gl'),
)
if (mapChunks.length === 0) {
  console.error('Expected a separate chunk that loads maplibre-gl')
  process.exit(1)
}
const preloaded = mapChunks.find((name) => initial.has(`assets/${name}`))
if (preloaded) {
  console.error(`Map chunk is preloaded on the first route: ${preloaded}`)
  process.exit(1)
}

// Files that load on demand. One that is missing was built into another file,
// most likely the first one (R-74-02).
for (const [name, what] of [
  ['ImportDialog', 'the Google Maps import dialog'],
  ['BoardPage', 'the board'],
  ['SchedulePage', 'the schedule'],
  ['TripSettingsPage', 'the trip settings'],
  ['BigPictures', 'the big pictures of the photobook'],
]) {
  const chunks = scripts.filter((file) => file.startsWith(`${name}-`))
  if (chunks.length === 0) {
    console.error(`Expected a separate chunk for ${what} (${name}-*.js)`)
    process.exit(1)
  }
  const early = chunks.find((file) => initial.has(`assets/${file}`))
  if (early) {
    console.error(`The file of ${what} is part of the first load: ${early}`)
    process.exit(1)
  }
}

if (total > budget) {
  console.error(
    `First-route JS is ${total} bytes gzip, above the ${budget} byte budget`,
  )
  process.exit(1)
}

const sizes = mapChunks.map(
  (name) => `${name} (${statSync(join(dist, 'assets', name)).size} bytes)`,
)
console.log(
  `First-route JS ${total} bytes gzip (budget ${budget}). Lazy map chunks: ${sizes.join(', ')}.`,
)
