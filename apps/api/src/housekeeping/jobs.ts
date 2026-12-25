import {
  housekeepingJobNames,
  type HousekeepingJobName,
  type JobResult,
  type JobRunResponse,
} from '@tripboard/shared'
import type { Pool } from 'pg'
import {
  nextMetricsRun,
  snapshotYesterday,
  yesterdayMissing,
} from '../admin/metrics-job.js'
import {
  reportCapacityWarnings,
  reportStuckDeletions,
} from '../admin/webhook.js'
import { queueStaleUploads } from '../images/uploads.js'
import { drainBlobDeletions } from '../images/worker.js'
import type { ObjectStorage } from '../images/storage.js'
import { readJobRuns, recordJobEnd, recordJobStart } from './runs.js'

export async function deleteExpiredSessions(
  pool: Pool,
  now: Date,
): Promise<number> {
  const result = await pool.query(
    'DELETE FROM sessions WHERE expires_at < $1',
    [now],
  )
  return result.rowCount ?? 0
}

/** Invites that expired, or were revoked, more than 90 days ago. */
export async function deleteOldInvites(pool: Pool, now: Date): Promise<number> {
  const result = await pool.query(
    `
    DELETE FROM trip_invites
    WHERE expires_at < $1::timestamptz - interval '90 days'
       OR revoked_at < $1::timestamptz - interval '90 days'
    `,
    [now],
  )
  return result.rowCount ?? 0
}

export async function deleteStaleGeocode(
  pool: Pool,
  now: Date,
): Promise<number> {
  const result = await pool.query(
    `
    DELETE FROM geocode_cache
    WHERE created_at < $1::timestamptz - interval '30 days'
    `,
    [now],
  )
  return result.rowCount ?? 0
}

export async function deleteStaleCommons(
  pool: Pool,
  now: Date,
): Promise<number> {
  const result = await pool.query(
    `
    DELETE FROM commons_cache
    WHERE created_at < $1::timestamptz - interval '7 days'
    `,
    [now],
  )
  return result.rowCount ?? 0
}

export async function deleteOldActivity(
  pool: Pool,
  now: Date,
): Promise<number> {
  const result = await pool.query(
    `
    DELETE FROM activity_events
    WHERE created_at < $1::timestamptz - interval '180 days'
    `,
    [now],
  )
  return result.rowCount ?? 0
}

const hourMs = 60 * 60 * 1000
const dayMs = 24 * hourMs

type HousekeepingDeps = {
  pool: Pool
  storage: ObjectStorage
  now: () => Date
  webhook?: { url: string; fetchImpl?: typeof fetch }
}

type HousekeepingJob = {
  /** How often the timer runs it; `metrics` runs daily at 00:05 UTC. */
  intervalMs: number
  task: () => Promise<unknown>
}

export type HousekeepingJobs = Record<HousekeepingJobName, HousekeepingJob>

/**
 * The seven housekeeping jobs. The timers and `POST /admin/ops/jobs/:job/run`
 * both run these functions (R-45-10).
 */
export function housekeepingJobs(deps: HousekeepingDeps): HousekeepingJobs {
  const { pool, storage, now, webhook } = deps
  return {
    sessions: {
      intervalMs: hourMs,
      task: () => deleteExpiredSessions(pool, now()),
    },
    invites: { intervalMs: dayMs, task: () => deleteOldInvites(pool, now()) },
    geocode: { intervalMs: dayMs, task: () => deleteStaleGeocode(pool, now()) },
    commons: { intervalMs: dayMs, task: () => deleteStaleCommons(pool, now()) },
    activity: { intervalMs: dayMs, task: () => deleteOldActivity(pool, now()) },
    blobs: {
      intervalMs: 60_000,
      task: async () => {
        await queueStaleUploads(pool, now())
        await drainBlobDeletions(pool, storage, now())
        if (webhook?.url) {
          await reportStuckDeletions(pool, {
            url: webhook.url,
            now: now(),
            fetchImpl: webhook.fetchImpl,
          })
        }
      },
    },
    metrics: {
      intervalMs: dayMs,
      task: async () => {
        await snapshotYesterday(pool, now())
        if (webhook?.url) {
          await reportCapacityWarnings(pool, {
            url: webhook.url,
            now: now(),
            fetchImpl: webhook.fetchImpl,
          })
        }
      },
    },
  }
}

function logError(fields: Record<string, unknown>): void {
  console.error(JSON.stringify({ level: 'error', ...fields }))
}

/**
 * Runs one job and records it in `job_runs` (R-45-07). Never rejects: a failing
 * job logs its error line and answers `error`; a failing upsert only logs.
 */
export async function runJob(
  pool: Pool,
  job: HousekeepingJobName,
  task: () => Promise<unknown>,
  now: () => Date = () => new Date(),
): Promise<JobRunResponse> {
  await recordJobStart(pool, job, now()).catch((error: unknown) => {
    logError({ job, msg: 'job_runs start failed', err: messageOf(error) })
  })
  let result: JobResult = 'ok'
  let message: string | undefined
  try {
    await task()
  } catch (error) {
    result = 'error'
    message = messageOf(error)
    logError({ job, msg: message })
  }
  await recordJobEnd(pool, job, now(), result, message ?? null).catch(
    (error: unknown) => {
      logError({ job, msg: 'job_runs end failed', err: messageOf(error) })
    },
  )
  return message === undefined
    ? { job, result }
    : { job, result, error: message }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** R-78-01, R-78-02: a job whose last run failed is due as well. */
async function isDue(
  pool: Pool,
  job: HousekeepingJobName,
  intervalMs: number,
  now: Date,
): Promise<boolean> {
  if (job === 'metrics') return yesterdayMissing(pool, now)
  const last = (await readJobRuns(pool)).find((run) => run.job === job)
  return (
    last?.lastResult !== 'ok' ||
    last.lastFinishedAt === null ||
    now.getTime() - last.lastFinishedAt.getTime() > intervalMs
  )
}

/** Runs every job that is due once, one after another (R-78-01). */
export async function runDueJobs(
  pool: Pool,
  jobs: HousekeepingJobs,
  now: () => Date,
  run: (job: HousekeepingJobName) => Promise<unknown>,
): Promise<void> {
  for (const job of housekeepingJobNames) {
    if (await isDue(pool, job, jobs[job].intervalMs, now())) await run(job)
  }
}

const catchUpDelayMs = 60_000

export function startHousekeeping(
  pool: Pool,
  storage: ObjectStorage,
  now: () => Date = () => new Date(),
  webhook?: { url: string; fetchImpl?: typeof fetch },
  catchUp = true,
): () => void {
  const jobs = housekeepingJobs({ pool, storage, now, webhook })
  let stopped = false
  // A timer never starts a job that is still running.
  const running = new Set<HousekeepingJobName>()
  const run = async (job: HousekeepingJobName) => {
    if (stopped || running.has(job)) return
    running.add(job)
    await runJob(pool, job, jobs[job].task, now)
    running.delete(job)
  }
  const timers = (
    ['sessions', 'invites', 'geocode', 'commons', 'activity', 'blobs'] as const
  ).map((job) => setInterval(() => void run(job), jobs[job].intervalMs))
  for (const timer of timers) timer.unref()
  let metricsTimer: NodeJS.Timeout | undefined
  const armMetrics = () => {
    const delay = Math.max(0, nextMetricsRun(now()).getTime() - now().getTime())
    metricsTimer = setTimeout(() => {
      void run('metrics')
      armMetrics()
    }, delay)
    metricsTimer.unref()
  }
  armMetrics()
  let catchUpTimer: NodeJS.Timeout | undefined
  const armCatchUp = () => {
    catchUpTimer = setTimeout(() => {
      runDueJobs(pool, jobs, now, run).catch((error: unknown) => {
        if (stopped) return
        // The database did not answer: try again in a minute.
        logError({ msg: 'job catch-up failed', err: messageOf(error) })
        armCatchUp()
      })
    }, catchUpDelayMs)
    catchUpTimer.unref()
  }
  if (catchUp) armCatchUp()
  return () => {
    stopped = true
    for (const timer of timers) clearInterval(timer)
    if (metricsTimer) clearTimeout(metricsTimer)
    if (catchUpTimer) clearTimeout(catchUpTimer)
  }
}
