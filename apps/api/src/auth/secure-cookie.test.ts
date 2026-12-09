import { afterAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createPool } from '../db.js'
import { loadConfig } from '../config.js'
import { secureCookies } from './cookies.js'

// The pool never connects: GET /auth/discord only signs a cookie.
const pool = createPool('postgres://tripboard:tripboard@127.0.0.1:1/none')
const apps: FastifyInstance[] = []

afterAll(async () => {
  for (const app of apps) await app.close()
  await pool.end()
})

async function oauthCookieFor(
  env: 'development' | 'production',
  origin: string,
): Promise<string> {
  const config = loadConfig({
    DATABASE_URL: 'postgres://tripboard:tripboard@127.0.0.1:1/none',
    NODE_ENV: env,
    WEB_ORIGIN: origin,
    DISCORD_CLIENT_ID: 'client-123',
    DISCORD_CLIENT_SECRET: 'secret-456',
    AUTH_SECRET: 'test-auth-secret-value',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_BUCKET: 'tripboard',
    S3_ACCESS_KEY: 'tripboard',
    S3_SECRET_KEY: 'tripboard-secret',
  })
  const app = await buildApp(pool, { config })
  apps.push(app)
  const response = await app.inject({ method: 'GET', url: '/auth/discord' })
  const header = response.headers['set-cookie']
  const cookies = Array.isArray(header) ? header : [String(header)]
  const cookie = cookies.find((value) => value.startsWith('tb_oauth='))
  expect(cookie).toBeDefined()
  return cookie ?? ''
}

describe('secure cookies', () => {
  it('T-02-02 R-49-01 helper: only production on an https origin is secure', () => {
    expect(
      secureCookies({
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://a.example',
      }),
    ).toBe(true)
    expect(
      secureCookies({ NODE_ENV: 'production', WEB_ORIGIN: 'http://1.2.3.4' }),
    ).toBe(false)
    expect(
      secureCookies({
        NODE_ENV: 'development',
        WEB_ORIGIN: 'https://a.example',
      }),
    ).toBe(false)
    expect(
      secureCookies({ NODE_ENV: 'test', WEB_ORIGIN: 'http://127.0.0.1:5180' }),
    ).toBe(false)
  })

  it('T-02-02 R-49-01 production on plain http sets no Secure flag', async () => {
    expect(await oauthCookieFor('production', 'http://1.2.3.4')).not.toMatch(
      /Secure/,
    )
  })

  it('T-02-02 R-49-01 production on https sets Secure', async () => {
    expect(
      await oauthCookieFor('production', 'https://trip.example.com'),
    ).toMatch(/Secure/)
  })

  it('T-02-02 R-49-01 development sets no Secure flag', async () => {
    expect(
      await oauthCookieFor('development', 'http://127.0.0.1:5180'),
    ).not.toMatch(/Secure/)
  })
})
