// R-65-13: `pnpm test:changed [--e2e]` tests what changed against the merge base with origin/dev.
import { spawnSync, execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { URL, fileURLToPath, pathToFileURL } from 'node:url'
import { affected, parseNameStatus } from './ci-affected.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const HINT = 'origin/dev not found: run `git fetch` first.'

const baseName = (p) => p.slice(p.lastIndexOf('/') + 1)
const runsAll = (p) =>
  p.startsWith('packages/shared/') ||
  baseName(p) === 'package.json' ||
  p === 'pnpm-lock.yaml' ||
  /^vitest\.config\.[cm]?[jt]s$/.test(baseName(p))
const needsReq = (p) =>
  ['scripts/', 'requirements/', '.claude/', '.github/', 'deploy/'].some((d) =>
    p.startsWith(d),
  )

// R-74-05: what can change the size of the first page load.
const needsBuild = (p) =>
  p.startsWith('apps/web/') ||
  p.startsWith('packages/shared/') ||
  p === 'pnpm-lock.yaml'

// The local commands for the changed paths, as [command, ...args].
export function commandsFor({ paths, base }) {
  const commands = testsFor({ paths, base })
  if (paths.some(needsBuild)) {
    commands.push(
      ['pnpm', '--filter', '@tripboard/web', 'build'],
      ['pnpm', 'check:bundle'],
    )
  }
  return commands
}

function testsFor({ paths, base }) {
  if (paths.some(runsAll)) return [['pnpm', 'test']]
  const commands = []
  for (const [dir, pkg] of [
    ['apps/api/', '@tripboard/api'],
    ['apps/web/', '@tripboard/web'],
  ]) {
    if (paths.some((p) => p.startsWith(dir))) {
      commands.push([
        'pnpm',
        '--filter',
        pkg,
        'exec',
        'vitest',
        'run',
        '--changed',
        base,
      ])
    }
  }
  if (paths.some(needsReq)) commands.push(['pnpm', 'test:req'])
  return commands
}

// git and exec are injectable so a test needs neither a repository nor pnpm.
export function main({
  argv,
  git,
  exec,
  log = console.log,
  error = console.error,
  config = JSON.parse(readFileSync(`${root}e2e/affected.json`, 'utf8')),
  read,
}) {
  let base
  try {
    base = git(['merge-base', 'origin/dev', 'HEAD']).trim()
  } catch {
    error(HINT)
    return 1
  }
  const changes = parseNameStatus(git(['diff', '--name-status', '-M', base]))
  const untracked = git(['ls-files', '--others', '--exclude-standard'])
    .split('\n')
    .filter(Boolean)
  for (const path of untracked) changes.push({ status: 'A', path })
  const paths = changes.flatMap((c) => (c.from ? [c.path, c.from] : [c.path]))
  if (paths.length === 0) {
    log('Nothing changed against origin/dev.')
    return 0
  }

  for (const [cmd, ...args] of commandsFor({ paths, base })) {
    log(`$ ${[cmd, ...args].join(' ')}`)
    const status = exec(cmd, args)
    if (status !== 0) return status || 1
  }

  const files = git(['ls-files', '--cached', '--others', '--exclude-standard'])
    .split('\n')
    .filter(Boolean)
  const result = affected({ changes, files, config, ...(read ? { read } : {}) })
  log(`Affected specs (${result.reason}):`)
  for (const spec of result.specs) log(`  ${spec}`)
  if (!argv.includes('--e2e')) {
    log('Run them in Chromium with: pnpm test:changed --e2e')
    return 0
  }
  const args = ['test:e2e', '--project=chromium', ...result.specs]
  log(`$ pnpm ${args.join(' ')}`)
  return exec('pnpm', args) || 0
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const git = (args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 1 << 26,
    })
  const exec = (cmd, args) =>
    spawnSync(cmd, args, { cwd: root, stdio: 'inherit' }).status ?? 1
  process.exitCode = main({ argv: process.argv.slice(2), git, exec })
}
