import { config as loadDotenv } from 'dotenv'
import { resolve } from 'node:path'
import { loadConfig } from '../config.js'
import { createPool } from '../db.js'
import { apiRole, setUpApiRole } from './api-role.js'
import { expectedCheckCount, runChecks } from './checks.js'
import { applyMigrations } from './migrate.js'
import { createTestDatabase } from './test-db.js'
import { repoRoot } from './paths.js'
import { backfillMetrics } from '../admin/metrics-job.js'
import { createS3Storage } from '../images/storage.js'
import { seedDatabase } from './seed.js'

loadDotenv({ path: resolve(repoRoot, '.env') })

const command = process.argv[2]
const config = loadConfig(process.env)
const pool = createPool(config.DATABASE_URL)

try {
  if (command === 'migrate') {
    await applyMigrations(pool)
    console.log('Migrations applied.')
    // R-79-02: set by deploy/compose.yaml. Without it (local development) the
    // API keeps the owner's login.
    const password = process.env.API_DB_PASSWORD
    if (password) {
      await setUpApiRole(pool, password)
      console.log(`Rights of ${apiRole} set.`)
    }
  } else if (command === 'seed') {
    await applyMigrations(pool)
    await seedDatabase(pool, { storage: createS3Storage(config) })
    console.log('Seed applied.')
  } else if (command === 'metrics') {
    const created = await backfillMetrics(pool, new Date())
    console.log(`Backfilled ${created} metric day(s).`)
  } else if (command === 'check') {
    const scratch = await createTestDatabase()
    try {
      await runChecks(scratch.ownerUrl)
      console.log(`${expectedCheckCount} schema checks passed.`)
    } finally {
      await scratch.drop()
    }
  } else {
    console.error(
      'Usage: cli <migrate|seed|check|metrics> (pnpm db:<command>, or node apps/api/dist/cli.mjs <command>)',
    )
    process.exitCode = 1
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(message)
  process.exitCode = 1
} finally {
  await pool.end()
}
