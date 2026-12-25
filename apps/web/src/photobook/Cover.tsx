import type { Trip } from '@tripboard/shared'
import { useTranslation } from 'react-i18next'
import { imageSrc } from '../images/client'
import type { AppLocale } from '../lib/locale'
import { dateRange } from '../trips/TripCard'
import { orderBook, pickLead } from './blocks'
import type { DayPage } from './groups'

const separator = ' · '

/** The first page: trip name, dates, counts and a photo (R-56-01). */
export function Cover({
  trip,
  days,
  locale,
  isShown,
}: {
  trip: Pick<Trip, 'name' | 'startDate' | 'endDate'>
  /** Empty while loading, on an error and for a book without photos. */
  days: DayPage[]
  locale: AppLocale
  isShown: (id: string) => boolean
}) {
  const { t } = useTranslation()
  const photo = pickLead(orderBook(days))
  const taken = days.flatMap((day) => (day.date ? [day.date] : []))
  const first = taken[0] ?? null
  const last = taken[taken.length - 1] ?? null
  const dates =
    dateRange(trip.startDate, trip.endDate, locale) ??
    dateRange(first, last === first ? null : last, locale)
  const places = new Set(
    days.flatMap((day) => day.places.map((place) => place.key)),
  )
  places.delete('unplaced')
  const counts = (
    [
      ['photobook.cover.photos', days.reduce((sum, day) => sum + day.count, 0)],
      ['photobook.cover.days', taken.length],
      ['photobook.cover.places', places.size],
    ] as const
  )
    .filter(([, count]) => count > 0)
    .map(([key, count]) => t(key, { count }))
  return (
    <header
      data-testid="book-cover"
      className="flex flex-col gap-3 text-center"
    >
      {photo && isShown(photo.id) ? (
        <img
          data-testid="cover-photo"
          src={imageSrc(photo.url)}
          alt=""
          // Not requested while the book is hidden (R-57-13).
          loading="lazy"
          draggable={false}
          className="mb-6 block aspect-[16/9] max-h-[50vh] w-full rounded-card object-cover"
        />
      ) : null}
      <h1 className="m-0 break-words text-4xl font-semibold sm:text-5xl">
        {trip.name}
      </h1>
      {dates ? (
        <p data-testid="cover-dates" className="m-0 text-lg">
          {dates}
        </p>
      ) : null}
      {counts.length > 0 ? (
        <p data-testid="cover-counts" className="m-0 text-muted">
          {counts.join(separator)}
        </p>
      ) : null}
    </header>
  )
}
