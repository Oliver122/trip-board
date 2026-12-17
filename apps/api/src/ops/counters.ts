import type { Pool } from 'pg'

const flushIntervalMs = 60_000

type Counts = {
  http5xx: number
  http429: number
  imageReads: number
  imageBytes: number
}

const noCounts: Counts = {
  http5xx: 0,
  http429: 0,
  imageReads: 0,
  imageBytes: 0,
}

/** UTC day (YYYY-MM-DD) of a date. */
function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function logError(msg: string, error: unknown): void {
  console.error(
    JSON.stringify({
      level: 'error',
      msg,
      err: error instanceof Error ? error.message : String(error),
    }),
  )
}

/**
 * In-memory 5xx / 429 counts (R-45-06) and photo reads (R-59-05) per UTC day,
 * flushed to `ops_counters`.
 * Nothing here ever throws: a failed write is logged and the counts stay for
 * the next flush. There is at most one entry per day, so memory stays bounded.
 */
export class OpsCounters {
  private readonly pending = new Map<string, Counts>()
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly pool: Pool) {}

  /** Adds one to today's `api_starts`. */
  async recordStart(now: Date): Promise<void> {
    try {
      await this.pool.query(
        `
        INSERT INTO ops_counters (day, api_starts) VALUES ($1, 1)
        ON CONFLICT (day) DO UPDATE SET api_starts = ops_counters.api_starts + 1
        `,
        [utcDay(now)],
      )
    } catch (error) {
      logError('ops_counters start failed', error)
    }
  }

  recordResponse(statusCode: number, now: Date): void {
    if (statusCode !== 429 && statusCode < 500) return
    const day = utcDay(now)
    const counts = this.pending.get(day) ?? { ...noCounts }
    if (statusCode === 429) counts.http429 += 1
    else counts.http5xx += 1
    this.pending.set(day, counts)
  }

  /** R-59-05: one photo of `bytes` sent by `GET /images/:id/file` (UTC day). */
  recordImageRead(bytes: number, now: Date): void {
    const day = utcDay(now)
    const counts = this.pending.get(day) ?? { ...noCounts }
    counts.imageReads += 1
    counts.imageBytes += bytes
    this.pending.set(day, counts)
  }

  /** Writes the pending counts; on failure they stay for the next attempt. */
  async flush(): Promise<void> {
    for (const [day, counts] of [...this.pending]) {
      this.pending.delete(day)
      try {
        await this.pool.query(
          `
          INSERT INTO ops_counters
            (day, http_5xx, http_429, image_reads, image_bytes_served)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (day) DO UPDATE SET
            http_5xx = ops_counters.http_5xx + EXCLUDED.http_5xx,
            http_429 = ops_counters.http_429 + EXCLUDED.http_429,
            image_reads = ops_counters.image_reads + EXCLUDED.image_reads,
            image_bytes_served =
              ops_counters.image_bytes_served + EXCLUDED.image_bytes_served
          `,
          [
            day,
            counts.http5xx,
            counts.http429,
            counts.imageReads,
            counts.imageBytes,
          ],
        )
      } catch (error) {
        logError('ops_counters flush failed', error)
        // Merge back what was taken, plus anything counted meanwhile.
        const added = this.pending.get(day) ?? noCounts
        this.pending.set(day, {
          http5xx: counts.http5xx + added.http5xx,
          http429: counts.http429 + added.http429,
          imageReads: counts.imageReads + added.imageReads,
          imageBytes: counts.imageBytes + added.imageBytes,
        })
      }
    }
  }

  startTimer(): void {
    this.timer = setInterval(() => void this.flush(), flushIntervalMs)
    this.timer.unref()
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    await this.flush()
  }
}
