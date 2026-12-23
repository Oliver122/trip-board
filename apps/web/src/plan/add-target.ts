import type { PlanEntry } from '@tripboard/shared'

/** What the popup on a normal pin of the schedule map offers (R-64-02..04). */
export type AddTarget =
  | {
      kind: 'add'
      entryId: string
      entryTitle: string
      visitDate: string | null
    }
  | {
      kind: 'move'
      entryId: string
      entryTitle: string
      linkId: string
      visitDate: string
    }
  | { kind: 'already'; entryId: string; entryTitle: string }
  | { kind: 'noOpenEntry' }
  | { kind: 'noEntries' }

/**
 * The day a new visit lands on: the focused day inside the entry's range,
 * else a single's date, else none (*Any day*) (R-64-02).
 */
export function targetDate(
  entry: PlanEntry,
  focusedDate: string | null,
): string | null {
  const last = entry.endDate ?? entry.startDate
  if (focusedDate && focusedDate >= entry.startDate && focusedDate <= last) {
    return focusedDate
  }
  return entry.type === 'single' ? entry.startDate : null
}

export function addTarget({
  spotId,
  entries,
  openEntryId,
  focusedDate,
}: {
  spotId: string
  entries: readonly PlanEntry[]
  openEntryId: string | null
  focusedDate: string | null
}): AddTarget {
  if (entries.length === 0) return { kind: 'noEntries' }
  const entry = entries.find((item) => item.id === openEntryId)
  if (!entry) return { kind: 'noOpenEntry' }
  const visitDate = targetDate(entry, focusedDate)
  const undated = entry.spots.find(
    (link) => link.spotId === spotId && link.visitDate == null,
  )
  if (undated) {
    return visitDate
      ? {
          kind: 'move',
          entryId: entry.id,
          entryTitle: entry.title,
          linkId: undated.id,
          visitDate,
        }
      : { kind: 'already', entryId: entry.id, entryTitle: entry.title }
  }
  return { kind: 'add', entryId: entry.id, entryTitle: entry.title, visitDate }
}

/** The day a target adds to or moves to, `YYYY-MM-DD`, or null. */
export function addTargetDay(target: AddTarget): string | null {
  return target.kind === 'add' || target.kind === 'move'
    ? target.visitDate
    : null
}
