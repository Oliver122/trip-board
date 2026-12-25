// R-65-01 / R-65-02: which e2e specs a change can affect, from e2e/affected.json.
// Conservative: a path that nothing covers selects every spec.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { URL, fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

const isSpec = (f) =>
  /^e2e\/.*\.spec\.ts$/.test(f) &&
  !f.startsWith('e2e/ui-review/') &&
  !f.startsWith('e2e/production/')

// `**` crosses folders, `*` and `?` do not.
function globToRegExp(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        out += '(?:.*/)?'
        i += 2
      } else {
        out += '.*'
        i += 1
      }
    } else if (c === '*') out += '[^/]*'
    else if (c === '?') out += '[^/]'
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`)
}

const matcher = (patterns) => {
  const res = patterns.map(globToRegExp)
  return (file) => res.some((re) => re.test(file))
}

export function parseNameStatus(text) {
  const changes = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const parts = line.includes('\t')
      ? line.split('\t')
      : line.trim().split(/\s+/)
    const code = parts[0][0]
    if (code === 'R' || code === 'C') {
      const [, from, path] = parts
      changes.push(
        code === 'R' ? { status: 'R', path, from } : { status: 'A', path },
      )
    } else {
      const status = code === 'A' || code === 'D' ? code : 'M'
      changes.push({ status, path: parts[1] })
    }
  }
  return changes
}

const ALL_PREFIXES = [
  'packages/shared/',
  'apps/api/drizzle/',
  '.github/workflows/',
]
const ALL_FILES = new Set([
  'pnpm-lock.yaml',
  'playwright.config.ts',
  'scripts/ci-affected.mjs',
  'e2e/affected.json',
])
const baseName = (p) => p.slice(p.lastIndexOf('/') + 1)

// The image build context (.dockerignore allowlist) and its smoke script.
function isImagePath(p) {
  return (
    p === 'Dockerfile' ||
    p === '.dockerignore' ||
    p === 'pnpm-lock.yaml' ||
    p === 'pnpm-workspace.yaml' ||
    p === '.npmrc' ||
    p === 'scripts/image-smoke.sh' ||
    p === 'scripts/image-memory.sh' ||
    p === 'scripts/image-restore.sh' ||
    p === 'docs/SERVER_MOVE.md' || // image-restore.sh runs its restore block
    p.startsWith('deploy/') ||
    baseName(p) === 'package.json'
  )
}

const IMPORT_RE =
  /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)['"](\.{1,2}\/[^'"]*|\.{1,2})['"]/g

function resolveImport(from, spec, fileSet) {
  const base = posix.normalize(posix.join(posix.dirname(from), spec))
  const stripped = base.replace(/\.(?:m?js|tsx?)$/, '')
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.mjs`,
    `${stripped}.ts`,
    `${base}/index.ts`,
    `${base}/index.mjs`,
  ]) {
    if (fileSet.has(c)) return c
  }
  return null
}

// Every e2e code file mapped to the specs that import it, directly or via helpers.
function specsImporting(helpers, files, read) {
  const fileSet = new Set(files)
  const importers = new Map()
  for (const f of files) {
    if (!f.startsWith('e2e/') || !/\.(?:ts|mjs)$/.test(f)) continue
    let src
    try {
      src = read(f)
    } catch {
      continue
    }
    for (const m of src.matchAll(IMPORT_RE)) {
      const target = resolveImport(f, m[1], fileSet)
      if (!target) continue
      if (!importers.has(target)) importers.set(target, new Set())
      importers.get(target).add(f)
    }
  }
  const seen = new Set(helpers)
  const queue = [...helpers]
  const specs = new Set()
  while (queue.length) {
    for (const importer of importers.get(queue.pop()) ?? []) {
      if (seen.has(importer)) continue
      seen.add(importer)
      if (isSpec(importer)) specs.add(importer)
      else queue.push(importer)
    }
  }
  return specs
}

export function affected({
  changes,
  files,
  config,
  read = (f) => readFileSync(`${root}${f}`, 'utf8'),
}) {
  const fileSet = new Set(files)
  const isNoSpec = matcher(config.noSpecs ?? [])
  const entries = config.entries.map((e) => ({
    ...e,
    match: matcher(e.paths),
  }))
  const specs = new Set(config.smoke)
  const changedSpecs = new Set()
  const helpers = new Set()
  const hitEntries = new Set()
  let all = null
  let image = false
  let count = 0

  const markAll = (why) => {
    all ??= why
  }

  for (const change of changes) {
    const paths = [change.path]
    if (change.status === 'R' && change.from) paths.push(change.from)
    for (const path of paths) {
      count++
      if (isImagePath(path)) image = true
      // The new side of an add, change or rename; a deleted spec selects nothing.
      const isNewSide = change.status !== 'D' && path === change.path
      if (isSpec(path)) {
        if (isNewSide && fileSet.has(path)) {
          specs.add(path)
          changedSpecs.add(path)
        }
        continue
      }
      if (isNoSpec(path)) continue
      if (
        ALL_FILES.has(path) ||
        baseName(path) === 'package.json' ||
        ALL_PREFIXES.some((p) => path.startsWith(p))
      ) {
        markAll(path)
        continue
      }
      const snapshot = path.match(/^(e2e\/.+\.spec\.ts)-snapshots\//)
      if (snapshot) {
        if (fileSet.has(snapshot[1])) specs.add(snapshot[1])
        continue
      }
      if (path.startsWith('e2e/') && /\.(?:ts|mjs)$/.test(path)) {
        helpers.add(path)
        continue
      }
      const hits = entries.filter((e) => e.match(path))
      if (hits.length === 0) {
        markAll(`${path} (no entry covers it)`)
        continue
      }
      for (const entry of hits) {
        hitEntries.add(entry)
        if (entry.all) markAll(path)
        for (const s of entry.specs ?? []) specs.add(s)
      }
    }
  }

  if (helpers.size) {
    for (const s of specsImporting([...helpers], files, read)) specs.add(s)
  }

  let list
  let reason
  if (all) {
    list = files.filter(isSpec)
    reason = `all: ${all}`
  } else {
    list = [...specs].filter((s) => fileSet.has(s))
    reason = `${count} paths matched ${hitEntries.size} entries`
  }
  return {
    specs: [...new Set(list)].sort(),
    changedSpecs: [...changedSpecs].sort(),
    image,
    all: Boolean(all),
    reason,
  }
}

// R-65-02: problems of the config against the tree, one string each.
export function guard({ files, config }) {
  const problems = []
  const fileSet = new Set(files)
  const specFiles = files.filter(isSpec)
  const named = new Set()
  for (const entry of config.entries) {
    for (const s of entry.specs ?? []) {
      named.add(s)
      if (!fileSet.has(s))
        problems.push(`entry ${entry.paths[0]} names missing spec ${s}`)
    }
    for (const p of entry.paths) {
      if (!files.some(matcher([p])))
        problems.push(`pattern ${p} matches no file`)
    }
  }
  for (const s of config.smoke ?? []) {
    if (!fileSet.has(s)) problems.push(`smoke names missing spec ${s}`)
  }
  for (const s of specFiles) {
    if (!named.has(s)) problems.push(`spec ${s} is in no entry`)
  }
  const isNoSpec = matcher(config.noSpecs ?? [])
  const covered = matcher(config.entries.flatMap((e) => e.paths))
  const folders = new Map()
  for (const f of files) {
    const m = f.match(/^(apps\/(?:web|api)\/src\/[^/]+)\/./)
    if (!m || isNoSpec(f)) continue
    if (!folders.has(m[1])) folders.set(m[1], [])
    folders.get(m[1]).push(f)
  }
  for (const [folder, inside] of folders) {
    if (!inside.some(covered)) problems.push(`folder ${folder} has no entry`)
  }
  return problems
}

function main(argv) {
  const baseIdx = argv.indexOf('--base')
  const git = (args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    })
  const text =
    baseIdx >= 0
      ? git(['diff', '--name-status', '-M', argv[baseIdx + 1], 'HEAD'])
      : readFileSync(0, 'utf8')
  const files = git(['ls-files']).split('\n').filter(Boolean)
  const config = JSON.parse(readFileSync(`${root}e2e/affected.json`, 'utf8'))
  console.log(
    JSON.stringify(affected({ changes: parseNameStatus(text), files, config })),
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2))
}
