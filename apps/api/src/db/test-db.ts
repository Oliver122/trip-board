import { randomBytes } from 'node:crypto'
import { config as loadDotenv } from 'dotenv'
import pg from 'pg'
import { resolve } from 'node:path'
import { setUpApiRole } from './api-role.js'
import { applyMigrations } from './migrate.js'
import { repoRoot } from './paths.js'

loadDotenv({ path: resolve(repoRoot, '.env') })

const { Pool } = pg

export type TestDatabase = {
  /**
   * The login of the API with its few rights (R-79-06), a role of this
   * database only. With `migrate: false` there is none and this is the owner.
   */
  url: string
  pool: pg.Pool
  /** For what the API may not do: DDL, clearing the audit log, psql files. */
  ownerUrl: string
  owner: pg.Pool
  drop: () => Promise<void>
}

export async function createTestDatabase(
  options: { migrate?: boolean } = {},
): Promise<TestDatabase> {
  const adminUrl = process.env.DATABASE_URL
  if (!adminUrl) {
    throw new Error('DATABASE_URL is required for database tests')
  }

  const migrate = options.migrate !== false
  const name = `tb_${randomBytes(8).toString('hex')}`
  const role = `${name}_api`
  const admin = new Pool({ connectionString: adminUrl, max: 1 })
  const ownerUrl = databaseUrlFor(adminUrl, name)
  const owner = new Pool({ connectionString: ownerUrl, max: 4 })
  admin.on('error', () => {})
  owner.on('error', () => {})
  let url = ownerUrl
  let pool = owner

  try {
    await admin.query(`CREATE DATABASE ${name}`)
    if (migrate) {
      await applyMigrations(owner)
      const password = randomBytes(16).toString('hex')
      await setUpApiRole(owner, password, role)
      url = databaseUrlFor(adminUrl, name, { user: role, password })
      pool = new Pool({ connectionString: url, max: 4 })
      pool.on('error', () => {})
    }
  } catch (error) {
    await owner.end()
    await dropAll()
    throw error
  }

  async function dropAll() {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
    await admin.query(`DROP ROLE IF EXISTS ${role}`)
    await endPool(admin)
  }

  return {
    url,
    pool,
    ownerUrl,
    owner,
    async drop() {
      await endPool(pool)
      await endPool(owner)
      await dropAll()
    },
  }
}

async function endPool(pool: pg.Pool) {
  await pool.end().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('more than once')) return
    throw error
  })
}

function databaseUrlFor(
  baseUrl: string,
  name: string,
  login?: { user: string; password: string },
): string {
  const url = new URL(baseUrl)
  if (login) {
    url.username = login.user
    url.password = login.password
  }
  url.pathname = `/${name}`
  return url.toString()
}
