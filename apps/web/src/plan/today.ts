import {
  planDays,
  type PlanEntry,
  type PlanLink,
  type Spot,
  type Trip,
} from '@tripboard/shared'
import { useEffect, useState } from 'react'
import { dateInZone } from '../lib/format'
import { scheduleHome } from './home'

export type TodayPlan = {
  /** `YYYY-MM-DD` in the trip's time zone. */
  date: string
  /** Today's dated visits in day order, numbered as on the map. */
  stops: { link: PlanLink; stopNumber: number; colorIndex: number }[]
  /** Undated visits of the entries that cover today. */
  anyDay: PlanLink[]
  home: PlanEntry['home']
  /** The next day with a dated visit or a new entry, or null. */
  nextDate: string | null
}

/** The current date in the trip's time zone, kept up to date (R-82-01). */
export function useToday(timeZone: string): string {
  const [today, setToday] = useState(() => dateInZone(timeZone))
  useEffect(() => {
    let timer = 0
    const check = () => {
      setToday(dateInZone(timeZone))
      window.clearTimeout(timer)
      // Midnight falls on a whole minute in every zone, also on the days the
      // clocks change, so looking once a minute is on time.
      timer = window.setTimeout(check, 60_000 - (Date.now() % 60_000))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [timeZone])
  return today
}

/**
 * What the *Today* block shows (R-82-02, R-82-03), or null while the trip is
 * not running (R-82-04). A trip without both dates runs on the days an entry
 * covers.
 */
export function todayPlan({
  today,
  trip,
  entries,
  spots,
}: {
  today: string
  trip: Pick<Trip, 'startDate' | 'endDate'>
  entries: PlanEntry[]
  spots: Pick<Spot, 'baseCategory' | 'stayFrom' | 'stayTo'>[]
}): TodayPlan | null {
  const { startDate, endDate } = trip
  const covering = entries.filter(
    (entry) =>
      entry.startDate <= today && today <= (entry.endDate ?? entry.startDate),
  )
  if (today < (startDate ?? today) || today > (endDate ?? today)) return null
  if (!(startDate && endDate) && covering.length === 0) return null

  const { days, anyDay } = planDays(entries, { tripStart: startDate })
  const links = new Map(
    entries.flatMap((entry) => entry.spots.map((link) => [link.id, link])),
  )
  const stops = days.find((day) => day.date === today)?.stops ?? []
  // A single is only about today, so its home is more exact than a bucket's.
  const homes = [
    ...covering.filter((entry) => entry.type === 'single'),
    ...covering.filter((entry) => entry.type === 'bucket'),
  ].map((entry) => scheduleHome(entry, spots))
  const later = [
    ...days.map((day) => day.date),
    ...entries.map((entry) => entry.startDate),
  ].filter((date) => date > today)
  return {
    date: today,
    stops: stops.flatMap(({ linkId, stopNumber, colorIndex }) => {
      const link = links.get(linkId)
      return link ? [{ link, stopNumber, colorIndex }] : []
    }),
    anyDay: covering.flatMap((entry) => anyDay[entry.id] ?? []),
    home: homes.find((home) => home != null) ?? null,
    nextDate: later.sort()[0] ?? null,
  }
}
