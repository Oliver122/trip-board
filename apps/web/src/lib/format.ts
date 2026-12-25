import type { AppLocale } from './locale'

const intlLocale: Record<AppLocale, string> = {
  en: 'en-GB',
  de: 'de-DE',
}

const dateOptions: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
}

const timeOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
}

/** Calendar date. Pass the active locale. Date-only strings stay on that day. */
export function formatDate(input: Date | string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(intlLocale[locale], dateOptions).format(
    toDate(input),
  )
}

/** Clock time in the active locale. */
export function formatTime(input: Date | string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(intlLocale[locale], timeOptions).format(
    toDate(input),
  )
}

/**
 * The date at `now` in a time zone, as `YYYY-MM-DD` (R-82-01). An unknown
 * zone counts as UTC.
 */
export function dateInZone(timeZone: string, now = new Date()): string {
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone })
  } catch {
    format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' })
  }
  const parts = format.formatToParts(now)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00'
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

function toDate(input: Date | string): Date {
  if (input instanceof Date) return input
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input)
  if (!match) return new Date(input)
  return new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12),
  )
}
