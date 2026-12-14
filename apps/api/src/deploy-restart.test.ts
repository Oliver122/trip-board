import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { repoRoot } from './db/paths.js'

const exec = promisify(execFile)

describe('restart behavior', () => {
  it('T-44-02 the systemd unit restarts always and dev kills the other child', async () => {
    const { stdout: unit } = await exec(
      'bash',
      [join(repoRoot, 'scripts/deploy-files.sh'), 'unit'],
      { env: { ...process.env, DEPLOY_PATH: '/opt/trip-board' } },
    )
    expect(unit).toContain('Restart=always')
    expect(unit).not.toContain('Restart=on-failure')
    expect(unit).toContain('RestartSec=3')

    const pkg = JSON.parse(
      await readFile(join(repoRoot, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> }
    expect(pkg.scripts.dev).toContain('--kill-others')
  })
})
