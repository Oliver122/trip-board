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
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import type { ObjectStorage } from '../images/storage.js'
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
})
