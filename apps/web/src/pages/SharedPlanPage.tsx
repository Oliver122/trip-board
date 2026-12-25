import {
  sharedPlanSchema,
  type SharedEntry,
  type SharedPlan,
  type SharedVisit,
} from '@tripboard/shared'
import { ExternalLink } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, requestJson } from '../api/http'
import { SegmentedControl } from '../components/Preferences'
import { ErrorState, LoadingState } from '../components/states'
import { hoverClass } from '../components/ui/hover'
import { activeLocale, chooseLocale } from '../i18n'
import { formatDate } from '../lib/format'
import type { AppLocale } from '../lib/locale'
import { cn } from '../lib/utils'
import { dayColorVar } from '../plan/day-colors'
import { formatDayLabel } from '../plan/plan-scene'
import { sharedDays } from '../plan/shared-days'
import { googleMapsUrl } from '../spots/maps-link'

type State =
  | { status: 'loading' | 'gone' | 'limited' | 'error' }
  | { status: 'ready'; plan: SharedPlan }

/** The schedule behind a read-only link, for people without an account (R-85-05). */
export function SharedPlanPage({ token }: { token: string }) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    requestJson(`/api/shared/${token}`, sharedPlanSchema, {
      signal: controller.signal,
    })
      .then((plan) => {
        if (!controller.signal.aborted) setState({ status: 'ready', plan })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const code = error instanceof ApiError ? error.status : 0
        setState({
          status: code === 404 ? 'gone' : code === 429 ? 'limited' : 'error',
        })
      })
    return () => controller.abort()
  }, [attempt, token])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const name = state.status === 'ready' ? state.plan.trip.name : null
  useEffect(() => {
    if (name) document.title = name
  }, [name])

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[640px] px-4 py-6 text-foreground">
      {/* React moves both into <head>. */}
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      <div className="mb-6 flex justify-end">
        <SegmentedControl<AppLocale>
          label={t('header.language')}
          value={locale}
          options={[
            { value: 'en', label: t('header.localeEn') },
            { value: 'de', label: t('header.localeDe') },
          ]}
          onChange={(next) => void chooseLocale(next)}
        />
      </div>
      {state.status === 'loading' ? <LoadingState /> : null}
      {state.status === 'gone' ? (
        <>
          <h1 className="mb-2 text-xl font-semibold">{t('sharedPlan.gone')}</h1>
          <p className="text-muted">{t('sharedPlan.goneHint')}</p>
        </>
      ) : null}
      {state.status === 'limited' || state.status === 'error' ? (
        <ErrorState
          message={t(
            state.status === 'limited'
              ? 'join.rateLimited'
              : 'schedule.loadError',
          )}
          retry={() => setAttempt((value) => value + 1)}
        />
      ) : null}
      {state.status === 'ready' ? (
        <Plan plan={state.plan} locale={locale} />
      ) : null}
    </main>
  )
}

function Plan({ plan, locale }: { plan: SharedPlan; locale: AppLocale }) {
  const { t } = useTranslation()
  const days = useMemo(() => sharedDays(plan), [plan])
  const { name, startDate, endDate } = plan.trip
  return (
    <>
      <h1 className="text-2xl font-semibold break-words">{name}</h1>
      {startDate ? (
        <p className="text-muted">{dateRange(t, startDate, endDate, locale)}</p>
      ) : null}
      <p className="text-sm text-muted">{t('sharedPlan.readOnly')}</p>
      {days.length === 0 ? (
        <p className="mt-6">{t('sharedPlan.empty')}</p>
      ) : null}
      {days.map((day) => (
        <section
          key={day.date}
          data-testid={`shared-day-${day.date}`}
          aria-labelledby={`day-${day.date}`}
          className="mt-6 space-y-3"
        >
          <h2
            id={`day-${day.date}`}
            className="border-b border-border pb-1 text-lg font-semibold"
          >
            {formatDayLabel(day.date, locale)}
          </h2>
          {day.entries.map((entry, index) => (
            <Entry key={index} entry={entry} locale={locale} />
          ))}
          {day.stops.length > 0 ? (
            <ol className="m-0 list-none space-y-3 p-0">
              {day.stops.map((stop) => (
                <li key={stop.stopNumber} className="flex gap-3">
                  <span
                    title={t('schedule.stopNumber', { stop: stop.stopNumber })}
                    className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                    style={{ background: dayColorVar(stop.colorIndex) }}
                  >
                    {stop.stopNumber}
                  </span>
                  <Visit visit={stop.visit} context={stop.entryTitle} />
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ))}
    </>
  )
}

function Entry({ entry, locale }: { entry: SharedEntry; locale: AppLocale }) {
  const { t } = useTranslation()
  const undated = entry.visits.filter((visit) => !visit.visitDate)
  const time = timeRange(t, entry.startTime, entry.endTime)
  return (
    <div className="rounded-card border border-border bg-card p-3">
      <h3 className="font-semibold break-words">
        {entry.color != null ? (
          <span
            aria-hidden="true"
            className="mr-2 inline-block size-3 rounded-full align-baseline"
            style={{ background: dayColorVar(entry.color - 1) }}
          />
        ) : null}
        {entry.title}
      </h3>
      {entry.endDate && entry.endDate !== entry.startDate ? (
        <p className="text-sm text-muted">
          {dateRange(t, entry.startDate, entry.endDate, locale)}
        </p>
      ) : null}
      {time ? <p className="text-sm text-muted">{time}</p> : null}
      <Note text={entry.info} />
      {undated.length > 0 ? (
        <>
          <h4 className="mt-3 text-sm font-semibold">{t('schedule.anyDay')}</h4>
          <ul className="m-0 mt-1 list-none space-y-3 p-0">
            {undated.map((visit, index) => (
              <li key={index}>
                <Visit visit={visit} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

function Visit({ visit, context }: { visit: SharedVisit; context?: string }) {
  const { t } = useTranslation()
  const line = [visit.visitTime, context].filter(Boolean).join(' · ')
  return (
    <div className="min-w-0 flex-1">
      <p className="font-medium break-words">{visit.title}</p>
      {line ? <p className="text-sm break-words text-muted">{line}</p> : null}
      {visit.address ? (
        <p className="text-sm break-words text-muted">{visit.address}</p>
      ) : null}
      <Note text={visit.info} />
      <a
        href={googleMapsUrl(visit)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('phone.openSpotInMaps', { title: visit.title })}
        className={cn(
          hoverClass.link,
          'inline-flex min-h-11 items-center gap-2 text-sm',
        )}
      >
        <ExternalLink aria-hidden="true" className="size-4" />
        {t('phone.openInMaps')}
      </a>
    </div>
  )
}

function Note({ text }: { text: string | null }) {
  if (!text) return null
  return <p className="mt-1 text-sm break-words whitespace-pre-line">{text}</p>
}

type Translate = (key: string, options?: Record<string, string>) => string

function dateRange(
  t: Translate,
  start: string,
  end: string | null,
  locale: AppLocale,
): string {
  const from = formatDate(start, locale)
  if (!end || end === start) return from
  return t('schedule.dateRange', { start: from, end: formatDate(end, locale) })
}

function timeRange(
  t: Translate,
  start: string | null,
  end: string | null,
): string | null {
  if (!start || !end) return start
  return t('schedule.dateRange', { start, end })
}
