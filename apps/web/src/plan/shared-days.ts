import {
  planDays,
  type SharedEntry,
  type SharedPlan,
  type SharedVisit,
} from '@tripboard/shared'

type SharedStop = {
  visit: SharedVisit
  /** The plan entry the visit belongs to. */
  entryTitle: string
  stopNumber: number
  colorIndex: number
}

type SharedDay = {
  /** `YYYY-MM-DD` */
  date: string
  /** Entries that start on this day. */
  entries: SharedEntry[]
  stops: SharedStop[]
}

/**
 * The shared plan as days (R-85-05): each day with a visit or the start of an
 * entry, in date order. Stops have the order, numbers and colours of the
 * schedule and the map.
 */
export function sharedDays(plan: SharedPlan): SharedDay[] {
  const visits = new Map<string, { visit: SharedVisit; entryTitle: string }>()
  // The reply has no ids (R-85-02), so the position stands in for them.
  const entries = plan.entries.map((entry, entryIndex) => ({
    ...entry,
    id: String(entryIndex),
    spots: entry.visits.map((visit, index) => {
      const id = `${entryIndex}-${index}`
      visits.set(id, { visit, entryTitle: entry.title })
      return { ...visit, id, spotId: id, sortOrder: index }
    }),
  }))
  const days = new Map<string, SharedDay>()
  const dayOf = (date: string): SharedDay => {
    const day = days.get(date) ?? { date, entries: [], stops: [] }
    days.set(date, day)
    return day
  }
  for (const entry of plan.entries) dayOf(entry.startDate).entries.push(entry)
  const planned = planDays(entries, { tripStart: plan.trip.startDate })
  for (const { date, stops } of planned.days) {
    dayOf(date).stops = stops.flatMap((stop): SharedStop[] => {
      const found = visits.get(stop.linkId)
      if (!found) return []
      const { stopNumber, colorIndex } = stop
      return [{ ...found, stopNumber, colorIndex }]
    })
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}
