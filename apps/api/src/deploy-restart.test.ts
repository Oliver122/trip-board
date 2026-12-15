import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { repoRoot } from './db/paths.js'

// The text of one top-level service block of the Compose file.
function service(compose: string, name: string): string {
  const start = compose.search(new RegExp(`^  ${name}:\\s*$`, 'm'))
  expect(start, `service ${name}`).toBeGreaterThan(-1)
  const rest = compose.slice(start + 1)
  const next = rest.search(/^ {2}[a-z][\w-]*:\s*$/m)
  return next === -1 ? rest : rest.slice(0, next)
}

describe('restart behavior', () => {
  it('T-44-02 the Compose file restarts api and web unless stopped and dev kills the other child', async () => {
    const compose = await readFile(
      join(repoRoot, 'deploy/compose.yaml'),
      'utf8',
    )
    for (const name of ['api', 'web']) {
      expect(service(compose, name)).toMatch(
        /^ {4}restart:\s*['"]?unless-stopped['"]?\s*$/m,
      )
    }

    const pkg = JSON.parse(
      await readFile(join(repoRoot, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> }
    expect(pkg.scripts.dev).toContain('--kill-others')
  })
})
