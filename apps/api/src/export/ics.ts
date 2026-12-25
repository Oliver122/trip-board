import { spotFiltersActive, type PlanEntry, type Spot } from '@tripboard/shared'
import { validZone } from './names.js'
import type { ExportData, ExportVisit } from './store.js'

export function renderIcs(data: ExportData): string {
  const zone = icsZone(data.trip.timezone)
  const eventLines = events(data, zone)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Trip Board//Trip Board//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    textProp('X-WR-CALNAME', data.trip.name),
    `X-WR-TIMEZONE:${zone}`,
    ...timezoneBlock(zone, eventYears(eventLines, data.exportedAt)),
    ...eventLines,
    'END:VCALENDAR',
  ]
  return `${lines.map(foldLine).join('\r\n')}\r\n`
}

function events(data: ExportData, zone: string): string[] {
  const filtersOn = spotFiltersActive(data.filters)
  const spots = new Map(data.spots.map((spot) => [spot.id, spot]))
  const lines: string[] = []
  for (const entry of data.entries) {
    if (data.filters.entry && entry.id !== data.filters.entry) continue
    const linked = entry.spots.some((spot) => spots.has(spot.spotId))
    if (filtersOn && !linked) continue
    lines.push(...entryEvent(data, entry, zone))
  }
  for (const visit of data.visits) {
    if (!visit.visitDate || !visit.visitTime) continue
    const spot = spots.get(visit.spotId)
    if (!spot) continue
    lines.push(...visitEvent(data, visit, spot, zone))
  }
  return lines
}

function entryEvent(
  data: ExportData,
  entry: PlanEntry,
  zone: string,
): string[] {
  const home = entry.home ? data.homes.get(entry.home.spotId) : undefined
  const lines = [
    'BEGIN:VEVENT',
    textProp('UID', `plan-${entry.id}@tripboard`),
    `DTSTAMP:${stamp(data.exportedAt)}`,
    textProp('SUMMARY', entry.title),
  ]
  if (entry.type === 'single' && entry.startTime) {
    const end = entry.endTime
      ? { date: entry.startDate, time: entry.endTime }
      : addMinutes(entry.startDate, entry.startTime, 60)
    lines.push(
      `DTSTART;TZID=${zone}:${localStamp(entry.startDate, entry.startTime)}`,
    )
    lines.push(`DTEND;TZID=${zone}:${localStamp(end.date, end.time)}`)
  } else {
    const end = addDays(entry.endDate ?? entry.startDate, 1)
    lines.push(`DTSTART;VALUE=DATE:${compactDate(entry.startDate)}`)
    lines.push(`DTEND;VALUE=DATE:${compactDate(end)}`)
  }
  if (entry.info) lines.push(textProp('DESCRIPTION', entry.info))
  if (home?.address) lines.push(textProp('LOCATION', home.address))
  if (home) lines.push(`GEO:${home.lat};${home.lng}`)
  lines.push('END:VEVENT')
  return lines
}

function visitEvent(
  data: ExportData,
  visit: ExportVisit,
  spot: Spot,
  zone: string,
): string[] {
  const end = addMinutes(visit.visitDate!, visit.visitTime!, 60)
  const lines = [
    'BEGIN:VEVENT',
    textProp('UID', `visit-${visit.id}@tripboard`),
    `DTSTAMP:${stamp(data.exportedAt)}`,
    textProp('SUMMARY', spot.title),
    `DTSTART;TZID=${zone}:${localStamp(visit.visitDate!, visit.visitTime!)}`,
    `DTEND;TZID=${zone}:${localStamp(end.date, end.time)}`,
  ]
  if (spot.info) lines.push(textProp('DESCRIPTION', spot.info))
  if (spot.address) lines.push(textProp('LOCATION', spot.address))
  lines.push(`GEO:${spot.lat};${spot.lng}`)
  lines.push('END:VEVENT')
  return lines
}

/** The years of all start and end dates, or the export's year without events. */
function eventYears(lines: string[], exportedAt: Date): number[] {
  const years = new Set<number>()
  for (const line of lines) {
    const match = /^DT(?:START|END);[^:]*:(\d{4})/.exec(line)
    if (match) years.add(Number(match[1]))
  }
  if (years.size === 0) years.add(exportedAt.getUTCFullYear())
  return [...years].sort((a, b) => a - b)
}

/** One offset change of a zone: the UTC time and the offsets in seconds. */
type ZoneChange = { at: number; from: number; to: number }

/**
 * R-77-04: the offset that holds when each year starts, then the changes in
 * it, one part each. A plain date per part instead of a recurrence rule stays
 * right when a country changes its rules.
 */
function timezoneBlock(zone: string, years: number[]): string[] {
  const offsetAt = zoneOffsets(zone)
  const parts: string[] = []
  const written = new Set<number>()
  let offset: number | undefined
  const addChange = (change: ZoneChange) => {
    if (written.has(change.at)) return
    written.add(change.at)
    parts.push(
      ...zonePart(
        zone,
        isSummerTime(change, offsetAt) ? 'DAYLIGHT' : 'STANDARD',
        localTime(change.at, change.from),
        change.from,
        change.to,
      ),
    )
    offset = change.to
  }
  for (const year of years) {
    const before = zoneChanges(offsetAt, year - 1).at(-1)
    const start = offsetAt(yearStart(year))
    if (before) addChange(before)
    else if (offset !== start) {
      const since = offset === undefined ? Math.min(year, 1970) : year
      const from = offset ?? start
      const time = localTime(yearStart(since), 0)
      parts.push(...zonePart(zone, 'STANDARD', time, from, start))
      offset = start
    }
    for (const change of zoneChanges(offsetAt, year)) addChange(change)
  }
  return ['BEGIN:VTIMEZONE', `TZID:${zone}`, ...parts, 'END:VTIMEZONE']
}

function zonePart(
  zone: string,
  kind: 'STANDARD' | 'DAYLIGHT',
  start: string,
  from: number,
  to: number,
): string[] {
  return [
    `BEGIN:${kind}`,
    `DTSTART:${start}`,
    `TZOFFSETFROM:${formatOffset(from)}`,
    `TZOFFSETTO:${formatOffset(to)}`,
    `TZNAME:${zone}`,
    `END:${kind}`,
  ]
}

const MINUTE = 60_000
const WEEK = 7 * 24 * 60 * MINUTE

function yearStart(year: number): number {
  return new Date(0).setUTCFullYear(year, 0, 1)
}

/** Looks at the offset once a week, then narrows each change to its minute. */
function zoneChanges(
  offsetAt: (at: number) => number,
  year: number,
): ZoneChange[] {
  const changes: ZoneChange[] = []
  const end = yearStart(year + 1)
  let low = yearStart(year)
  let from = offsetAt(low)
  while (low < end) {
    const next = Math.min(low + WEEK, end)
    const to = offsetAt(next)
    if (to !== from) {
      let high = next
      while (high - low > MINUTE) {
        const middle = Math.floor((low + high) / 2 / MINUTE) * MINUTE
        if (offsetAt(middle) === from) low = middle
        else high = middle
      }
      changes.push({ at: high, from, to })
    }
    low = next
    from = to
  }
  return changes
}

/** Clocks go forward and back again within a year; a new standard time stays. */
function isSummerTime(
  change: ZoneChange,
  offsetAt: (at: number) => number,
): boolean {
  if (change.to <= change.from) return false
  for (let week = 1; week <= 53; week += 1) {
    if (offsetAt(change.at + week * WEEK) < change.to) return true
  }
  return false
}

function icsZone(timeZone: string): string {
  const zone = validZone(timeZone)
  return /^[A-Za-z0-9_+/.-]+$/.test(zone) ? zone : 'UTC'
}

/** The zone's offset from UTC in seconds at a given time. */
function zoneOffsets(timeZone: string): (at: number) => number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: validZone(timeZone),
    timeZoneName: 'longOffset',
  })
  return (at) => {
    const name = format
      .formatToParts(at)
      .find((part) => part.type === 'timeZoneName')?.value
    const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?/.exec(
      name ?? '',
    )
    if (!match) return 0
    const [, sign, hours, minutes = '0', seconds = '0'] = match
    const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)
    return sign === '-' ? -total : total
  }
}

function formatOffset(offset: number): string {
  const total = Math.abs(offset)
  const seconds = total % 60
  const parts = [Math.floor(total / 3600), Math.floor(total / 60) % 60]
  if (seconds > 0) parts.push(seconds)
  const digits = parts.map((part) => String(part).padStart(2, '0')).join('')
  return `${offset < 0 ? '-' : '+'}${digits}`
}

/** A UTC time as the clock of the zone shows it, without a zone. */
function localTime(at: number, offset: number): string {
  return stamp(new Date(at + offset * 1000)).slice(0, -1)
}

function textProp(name: string, value: string): string {
  return `${name}:${escapeText(value)}`
}

function escapeText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .replaceAll('\n', '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
}

function foldLine(line: string): string {
  const bytes = Buffer.from(line, 'utf8')
  if (bytes.length <= 75) return line
  const parts: string[] = []
  let index = 0
  let width = 75
  while (index < bytes.length) {
    let end = Math.min(bytes.length, index + width)
    while (end > index && (bytes[end]! & 0xc0) === 0x80) end -= 1
    if (end === index) end = Math.min(bytes.length, index + width)
    parts.push(bytes.subarray(index, end).toString('utf8'))
    index = end
    width = 74
  }
  return parts
    .map((part, partIndex) => (partIndex === 0 ? part : ` ${part}`))
    .join('\r\n')
}

function stamp(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
}

function compactDate(iso: string): string {
  return iso.replaceAll('-', '')
}

function localStamp(date: string, time: string): string {
  return `${compactDate(date)}T${time.replace(':', '')}00`
}

function addDays(iso: string, days: number): string {
  return addMinutes(iso, '00:00', days * 24 * 60).date
}

function addMinutes(
  date: string,
  time: string,
  minutes: number,
): { date: string; time: string } {
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const utc = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!))
  utc.setUTCMinutes(utc.getUTCMinutes() + minutes)
  const nextYear = utc.getUTCFullYear()
  const nextMonth = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const nextDay = String(utc.getUTCDate()).padStart(2, '0')
  const nextHour = String(utc.getUTCHours()).padStart(2, '0')
  const nextMinute = String(utc.getUTCMinutes()).padStart(2, '0')
  return {
    date: `${nextYear}-${nextMonth}-${nextDay}`,
    time: `${nextHour}:${nextMinute}`,
  }
}
