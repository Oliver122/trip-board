import { config as loadDotenv } from 'dotenv'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './config.js'
import { createPool } from './db.js'
import { buildApp } from './app.js'
import { RequestLimiter } from './http/limit.js'
import { startHousekeeping } from './housekeeping/jobs.js'
import { createS3Storage } from './images/storage.js'
import { installProcessGuards } from './process-guards.js'
import { repoRoot } from './db/paths.js'

loadDotenv({ path: resolve(repoRoot, '.env') })

export async function start() {
  const config = loadConfig(process.env)
  const pool = createPool(config.DATABASE_URL)
  const storage = createS3Storage(config)
  // The e2e suite runs many parallel logins from one IP; keep the limit for real use.
  const limiter =
    config.NODE_ENV === 'test' ? new RequestLimiter(Infinity) : undefined
  const app = await buildApp(pool, { config, storage, limiter })
  const stopHousekeeping = startHousekeeping(
    pool,
    storage,
    () => new Date(),
    { url: config.ADMIN_DISCORD_WEBHOOK_URL },
    // The e2e suite checks the seeded overdue and never-run jobs (T-45-10).
    config.NODE_ENV !== 'test',
  )

  app.addHook('onClose', async () => {
    stopHousekeeping()
    await pool.end()
  })

  installProcessGuards(
    process,
    (line) => console.error(line),
    () => app.close(),
  )
  await app.listen({ port: config.API_PORT, host: config.API_HOST })
  console.log(`API listening on http://${config.API_HOST}:${config.API_PORT}`)
  return app
}

const entry = process.argv[1]
if (entry && fileURLToPath(import.meta.url) === resolve(entry)) {
  start().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(message)
    process.exit(1)
  })
}
