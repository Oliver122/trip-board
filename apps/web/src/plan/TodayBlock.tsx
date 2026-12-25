import type { PlanLink, Spot } from '@tripboard/shared'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppLocale } from '../lib/locale'
import { dayColorVar } from './day-colors'
import { formatDayLabel } from './plan-scene'
import type { TodayPlan } from './today'
import { VisitMapsLink, VisitTitle } from './VisitLinks'

/** Today's stops above the entries while the trip is running (R-82-02, R-82-03). */
export function TodayBlock({
  plan,
  spots,
  locale,
}: {
  plan: TodayPlan
  spots: Spot[]
  locale: AppLocale
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const { stops, anyDay, home, nextDate } = plan
  return (
    <section
      aria-labelledby={headingId}
      data-testid="today-block"
      data-date={plan.date}
      className="border-b border-border bg-card px-4 py-3"
    >
      <h2 id={headingId} className="text-lg font-semibold">
        {t('schedule.todayHeading', {
          day: formatDayLabel(plan.date, locale),
        })}
      </h2>
      {home ? (
        <p data-testid="today-home" className="text-sm text-muted">
          {t('schedule.home', { title: home.title })}
        </p>
      ) : null}
      {stops.length > 0 ? (
        <ul data-testid="today-stops" className="m-0 mt-1 list-none p-0">
          {stops.map(({ link, stopNumber, colorIndex }) => (
            <TodayRow key={link.id} link={link} spots={spots}>
              <span
                data-testid={`today-stop-number-${link.id}`}
                title={t('schedule.stopNumber', { stop: stopNumber })}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ background: dayColorVar(colorIndex) }}
              >
                {stopNumber}
              </span>
            </TodayRow>
          ))}
        </ul>
      ) : null}
      {stops.length === 0 && anyDay.length === 0 ? (
        <p data-testid="today-empty" className="mt-1">
          {t('schedule.todayEmpty')}
          {nextDate
            ? ` ${t('schedule.todayNext', { day: formatDayLabel(nextDate, locale) })}`
            : null}
        </p>
      ) : null}
      {anyDay.length > 0 ? (
        <>
          <h3 className="mt-2 font-semibold text-muted">
            {t('schedule.anyDay')}
          </h3>
          <ul data-testid="today-any-day" className="m-0 list-none p-0">
            {anyDay.map((link) => (
              <TodayRow key={link.id} link={link} spots={spots} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function TodayRow({
  link,
  spots,
  children,
}: {
  link: PlanLink
  spots: Spot[]
  children?: ReactNode
}) {
  const spot = spots.find((item) => item.id === link.spotId)
  return (
    <li
      data-testid={`today-visit-${link.id}`}
      className="flex min-h-11 items-center gap-2 py-1"
    >
      {children}
      <div className="min-w-0 flex-1">
        <VisitTitle
          spot={spot}
          title={link.title}
          testId={`today-title-${link.id}`}
        />
        {link.visitTime ? (
          <span className="block text-sm text-muted">{link.visitTime}</span>
        ) : null}
        {link.info ? <span className="block text-sm">{link.info}</span> : null}
      </div>
      <VisitMapsLink spot={spot} testId={`today-maps-${link.id}`} />
    </li>
  )
}
