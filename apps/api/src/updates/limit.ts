import { tripUpdateLimits } from '@tripboard/shared'

const windowMs = 60 * 60_000

/** At most 10 updates per user per trip per rolling hour (R-60-06). */
export class UpdateLimiter {
  private readonly hits = new Map<string, number[]>()

  check(
    userId: string,
    tripId: string,
    now: Date,
  ): { ok: true } | { ok: false; retryAfter: number } {
    const key = `${userId}:${tripId.toLowerCase()}`
    const time = now.getTime()
    const recent = (this.hits.get(key) ?? []).filter(
      (at) => time - at < windowMs,
    )
    if (recent.length >= tripUpdateLimits.perHour) {
      this.hits.set(key, recent)
      const oldest = recent[0] ?? time
      const retryAfter = Math.max(
        1,
        Math.ceil((oldest + windowMs - time) / 1000),
      )
      return { ok: false, retryAfter }
    }
    recent.push(time)
    this.hits.set(key, recent)
    return { ok: true }
  }
}
