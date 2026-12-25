import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { repoRoot } from './db/paths.js'

const exec = promisify(execFile)

describe('deploy env', () => {
  it('T-22-03 never writes DEV_LOGIN into the server env, and the Compose file does not mention it', async () => {
    const example = await readFile(join(repoRoot, '.env.example'), 'utf8')
    expect(example).toMatch(/^DEV_LOGIN=0$/m)
    expect(example).toMatch(/DEV_LOGIN=1/)

    const compose = await readFile(
      join(repoRoot, 'deploy/compose.yaml'),
      'utf8',
    )
    expect(compose).not.toContain('DEV_LOGIN')

    const dir = await mkdtemp(join(tmpdir(), 'tb-env-'))
    try {
      const out = join(dir, 'server.env')
      await exec(
        'bash',
        [join(repoRoot, 'scripts/write-deploy-env.sh'), '--server-env', out],
        {
          env: {
            PATH: process.env.PATH,
            DEV_LOGIN: '1',
            WEB_ORIGIN: 'https://trip.example.com',
            DISCORD_CLIENT_ID: 'id',
            DISCORD_CLIENT_SECRET: 'secret',
            AUTH_SECRET: 'auth',
            POSTGRES_PASSWORD: 'pg-secret',
            API_DB_PASSWORD: 'api-secret',
            MINIO_ROOT_PASSWORD: 'minio-secret',
            GHCR_READ_TOKEN: 'token',
          },
        },
      )
      const written = await readFile(out, 'utf8')
      expect(written).not.toMatch(/DEV_LOGIN/)
      expect(written).toMatch(/^WEB_ORIGIN='https:\/\/trip\.example\.com'$/m)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('T-60-14 writes DISCORD_BOT_TOKEN into the server env when it is set', async () => {
    for (const name of ['.env.example', 'deploy.env.example']) {
      const example = await readFile(join(repoRoot, name), 'utf8')
      expect(example).toMatch(/^DISCORD_BOT_TOKEN=$/m)
    }
    const dir = await mkdtemp(join(tmpdir(), 'tb-env-'))
    try {
      const out = join(dir, 'server.env')
      await exec(
        'bash',
        [join(repoRoot, 'scripts/write-deploy-env.sh'), '--server-env', out],
        {
          env: {
            PATH: process.env.PATH,
            WEB_ORIGIN: 'https://trip.example.com',
            DISCORD_CLIENT_ID: 'id',
            DISCORD_CLIENT_SECRET: 'secret',
            AUTH_SECRET: 'auth',
            POSTGRES_PASSWORD: 'pg-secret',
            API_DB_PASSWORD: 'api-secret',
            MINIO_ROOT_PASSWORD: 'minio-secret',
            GHCR_READ_TOKEN: 'token',
            DISCORD_BOT_TOKEN: 'bot-token',
          },
        },
      )
      expect(await readFile(out, 'utf8')).toMatch(
        /^DISCORD_BOT_TOKEN='bot-token'$/m,
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
