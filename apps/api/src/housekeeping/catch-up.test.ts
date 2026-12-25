import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { HousekeepingJobName } from '@tripboard/shared'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { migrationsDir } from '../db/paths.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import type { ObjectStorage } from '../images/storage.js'
import { drainBlobDeletions } from '../images/worker.js'
import {
  housekeepingJobs,
  runDueJobs,
  runJob,
  startHousekeeping,
} from './jobs.js'

const hasDb = Boolean(process.env.DATABASE_URL)
const now = new Date('2026-06-15T12:00:00.000Z')
const minute = 60_000
const hour = 60 * minute
const migration = '0015_blob_deletion_retries.sql'

const later = (ms: number, from = now) => new Date(from.getTime() + ms)
const fakeStorage = (remove: (key: string) => Promise<void>) =>
  ({ delete: remove }) as ObjectStorage
const working = fakeStorage(async () => {})

describe.skipIf(!hasDb)('jobs catch up', () => {
  let db: TestDatabase
  const posts: string[] = []
  const webhook = {
    url: 'https://discord.example/webhook',
    fetchImpl: (async (_url, init) => {
      posts.push(JSON.parse(String(init?.body)).content as string)
      return new Response(null, { status: 204 })
    }) as typeof fetch,
  }

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 60_000)

  afterAll(async () => {
    await db?.pool.end()
    await db?.drop()
  })

  beforeEach(async () => {
    posts.length = 0
    await db.pool.query(`
      DELETE FROM job_runs;
      DELETE FROM metrics_daily;
      DELETE FROM webhook_notices;
      DELETE FROM blob_deletions;
    `)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** One pass of the catch-up at `at`; answers the jobs it ran, in order. */
  async function pass(at: Date): Promise<HousekeepingJobName[]> {
    const jobs = housekeepingJobs({
      pool: db.pool,
      storage: working,
      now: () => at,
      webhook,
    })
    const ran: HousekeepingJobName[] = []
    let active = 0
    await runDueJobs(
      db.pool,
      jobs,
      () => at,
      async (job) => {
        ran.push(job)
        active += 1
        expect(active).toBe(1)
        await runJob(db.pool, job, jobs[job].task, () => at)
        active -= 1
      },
    )
    return ran
  }

  async function finished(job: string, at: Date, result = 'ok') {
    await db.pool.query(
      `INSERT INTO job_runs (job, last_started_at, last_finished_at, last_result)
       VALUES ($1, $2, $2, $3)`,
      [job, at, result],
    )
  }

  it('T-78-01 runs overdue, failed and never-run jobs once and leaves fresh ones', async () => {
    await finished('sessions', later(-59 * minute))
    await finished('invites', later(-72 * hour))
    await finished('geocode', later(-23 * hour))
    await finished('commons', later(-hour), 'error')
    // activity, blobs: never run; metrics: no row for yesterday
    expect(await pass(now)).toEqual([
      'invites',
      'commons',
      'activity',
      'blobs',
      'metrics',
    ])
    expect(await pass(later(30_000))).toEqual([])
  })

  it('T-78-01 runs a job that started but never finished', async () => {
    for (const job of ['sessions', 'geocode', 'commons', 'activity', 'blobs']) {
      await finished(job, now)
    }
    await db.pool.query(
      `INSERT INTO job_runs (job, last_started_at) VALUES ('invites', $1)`,
      [now],
    )
    await db.pool.query(
      `INSERT INTO metrics_daily (day, users_total, users_new, users_active, trips_total,
         spots_total, plan_entries_total, images_total, image_bytes_total, db_bytes, events_total)
       VALUES ('2026-06-14', 77, 0, 0, 0, 0, 0, 0, 0, 0, 0)`,
    )
    expect(await pass(now)).toEqual(['invites'])
    // The row of yesterday is not touched.
    const days = await db.pool.query(
      'SELECT day::text AS day, users_total FROM metrics_daily',
    )
    expect(days.rows).toEqual([{ day: '2026-06-14', users_total: 77 }])
  })

  it('T-78-01 creates the missing row of yesterday and warns once per day', async () => {
    await db.pool.query('UPDATE app_settings SET db_capacity_bytes = 1')
    expect(await pass(now)).toContain('metrics')
    const days = await db.pool.query(
      'SELECT day::text AS day FROM metrics_daily',
    )
    expect(days.rows).toEqual([{ day: '2026-06-14' }])
    expect(posts).toHaveLength(1)
    // Even when the row is missing again after another start on the same day.
    await db.pool.query('DELETE FROM metrics_daily')
    expect(await pass(later(hour))).toContain('metrics')
    expect(posts).toHaveLength(1)
  })

  it('T-78-01 waits one minute after the start and stops with the API', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    })
    const runs = async () =>
      (await db.pool.query('SELECT 1 FROM job_runs')).rowCount
    const stopEarly = startHousekeeping(db.pool, working, () => now)
    vi.advanceTimersByTime(minute - 1)
    stopEarly()
    vi.advanceTimersByTime(minute)
    expect(await runs()).toBe(0)

    const off = startHousekeeping(db.pool, working, () => now, undefined, false)
    const stop = startHousekeeping(db.pool, working, () => now)
    vi.advanceTimersByTime(minute - 1)
    expect(await runs()).toBe(0)
    off()
    vi.advanceTimersByTime(1)
    await vi.waitFor(async () => {
      const done = await db.pool.query(
        `SELECT 1 FROM job_runs WHERE last_result = 'ok'`,
      )
      expect(done.rowCount).toBe(7)
    })
    stop()
  })

  it('T-78-02 tries again after 1, 2, 4, 8 minutes and so on, at most 6 hours apart', async () => {
    await queue('a', now)
    const tries: number[] = []
    let at = 0
    const failing = fakeStorage(async () => {
      tries.push(at)
      throw new Error('storage down')
    })
    for (; at <= 24 * 60; at += 1) {
      await drainBlobDeletions(db.pool, failing, later(at * minute))
    }
    const gaps = tries.slice(1).map((value, index) => value - tries[index]!)
    expect(gaps).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 360, 360])
    const row = await db.pool.query(
      'SELECT attempts, last_error FROM blob_deletions',
    )
    expect(row.rows).toEqual([{ attempts: 12, last_error: 'storage down' }])
  }, 30_000)

  it('T-78-02 deletes every file after a 3 hour outage, also one given up before the update', async () => {
    const old = await createTestDatabase({ migrate: false })
    try {
      const files = readdirSync(migrationsDir)
        .filter((file) => file.endsWith('.sql') && file <= migration)
        .sort()
      for (const file of files) {
        if (file === migration) {
          await old.pool.query(`
            INSERT INTO blob_deletions (storage_key, attempts, enqueued_at)
            VALUES ('given-up', 10, now() - interval '30 days'), ('fresh', 0, now())
          `)
        }
        await old.pool.query(readFileSync(join(migrationsDir, file), 'utf8'))
      }
      // The migration makes the rows due at the database's own time.
      const start = later(minute, new Date())
      let at = start
      const deleted: string[] = []
      const storage = fakeStorage(async (key) => {
        if (at < later(3 * hour, start)) throw new Error('storage down')
        deleted.push(key)
      })
      for (let step = 0; step <= 7 * 60; step += 1) {
        at = later(step * minute, start)
        await drainBlobDeletions(old.pool, storage, at)
      }
      expect(deleted.sort()).toEqual(['fresh', 'given-up'])
      const left = await old.pool.query('SELECT 1 FROM blob_deletions')
      expect(left.rowCount).toBe(0)
    } finally {
      await old.pool.end()
      await old.drop()
    }
  }, 60_000)

  it('T-78-02 takes due rows by their next try, and 60 failing ones do not delay a new one', async () => {
    for (let index = 0; index < 60; index += 1) {
      await queue(`bad-${index}`, later(-hour + index * 1000), 10)
    }
    await queue('not-due', later(minute), 1)
    await queue('new', now)
    const tried: string[] = []
    const storage = fakeStorage(async (key) => {
      tried.push(key)
      if (key.startsWith('bad')) throw new Error('refused')
    })
    expect(await drainBlobDeletions(db.pool, storage, now)).toBe(1)
    expect(tried).toEqual([
      ...Array.from({ length: 60 }, (_, index) => `bad-${index}`),
      'new',
    ])
  })

  it('T-78-03 posts one message per day for a deletion older than 24 hours', async () => {
    const failing = fakeStorage(async () => {
      throw new Error('storage down')
    })
    const blobs = (at: Date) =>
      housekeepingJobs({
        pool: db.pool,
        storage: failing,
        now: () => at,
        webhook,
      }).blobs.task()
    await queue('old', now)
    await queue('younger', later(hour))
    await blobs(later(24 * hour))
    expect(posts).toEqual([])
    await blobs(later(24 * hour + minute))
    await blobs(later(24 * hour + 2 * minute))
    expect(posts).toEqual([
      'Photo files waiting for deletion: 2. The oldest has waited 24 hours.',
    ])
    await blobs(later(48 * hour))
    expect(posts).toHaveLength(2)

    // Without a webhook the job only deletes.
    await db.pool.query('DELETE FROM webhook_notices')
    await housekeepingJobs({
      pool: db.pool,
      storage: working,
      now: () => later(80 * hour),
      webhook: { ...webhook, url: '' },
    }).blobs.task()
    expect(posts).toHaveLength(2)
    const left = await db.pool.query('SELECT 1 FROM blob_deletions')
    expect(left.rowCount).toBe(0)
  })

  async function queue(key: string, at: Date, attempts = 0) {
    await db.pool.query(
      `INSERT INTO blob_deletions (storage_key, attempts, enqueued_at, next_try_at)
       VALUES ($1, $2, $3, $3)`,
      [key, attempts, at],
    )
  }
})
