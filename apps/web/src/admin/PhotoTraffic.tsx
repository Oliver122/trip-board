import type { AdminOps, AdminStorage } from '@tripboard/shared'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, LoadingState } from '../components/states'
import { activeLocale } from '../i18n'
import { formatDate } from '../lib/format'
import { getOps } from './client'
import { formatBytes, formatCount } from './format'
import { InsightChart, MultiLineChart } from './InsightChart'

export const trafficRanges = ['7d', '30d', '90d'] as const
export type TrafficRange = (typeof trafficRanges)[number]

/** R-59-08: photos and bytes served per day, and the 30-day ratio. */
export function PhotoTraffic({
  range,
  storage,
}: {
  range: TrafficRange
  storage: AdminStorage | null
}) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const [loaded, setLoaded] = useState<{
    range: TrafficRange
    days: AdminOps['days'] | null
  } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setLoaded(null)
    setAttempt((value) => value + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void getOps(range, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setLoaded({ range, days: next.days })
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ range, days: null })
      })
    return () => controller.abort()
  }, [range, attempt])

  // A reply for another range counts as still loading.
  const current = loaded?.range === range ? loaded : null
  const days = current?.days
  const title = t('admin.storage.traffic.title')

  return (
    <div className="mb-6 space-y-2">
      {!current ? (
        <Frame title={title}>
          <LoadingState />
        </Frame>
      ) : !days ? (
        <Frame title={title}>
          <ErrorState
            message={t('admin.storage.traffic.loadError')}
            retry={retry}
          />
        </Frame>
      ) : !days.some((day) => day.imageReads > 0) ? (
        <Frame title={title}>
          <p className="text-muted">{t('admin.storage.traffic.empty')}</p>
        </Frame>
      ) : (
        <InsightChart
          testId="chart-traffic"
          title={title}
          points={days.length}
          columns={[
            { key: 'day', label: t('admin.dashboard.day') },
            { key: 'photos', label: t('admin.storage.traffic.photos') },
            { key: 'bytes', label: t('admin.storage.traffic.bytes') },
          ]}
          rows={days.map((day) => ({
            key: day.day,
            cells: [
              formatDate(day.day, locale),
              formatCount(day.imageReads, locale),
              formatBytes(day.imageBytesServed, locale),
            ],
          }))}
        >
          {/* Two charts: counts and bytes do not share a scale. */}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <p className="text-sm text-muted">
                {t('admin.storage.traffic.photos')}
              </p>
              <MultiLineChart
                series={[
                  {
                    color: 'var(--cat-planned)',
                    values: days.map((day) => day.imageReads),
                  },
                ]}
              />
            </div>
            <div>
              <p className="text-sm text-muted">
                {t('admin.storage.traffic.bytes')}
              </p>
              <MultiLineChart
                series={[
                  {
                    color: 'var(--cat-maybe)',
                    values: days.map((day) => day.imageBytesServed),
                  },
                ]}
              />
            </div>
          </div>
        </InsightChart>
      )}
      {storage ? (
        <p data-testid="served-30d">
          {storage.servedRatio === null
            ? t('admin.storage.traffic.served', {
                bytes: formatBytes(storage.served30d, locale),
              })
            : t('admin.storage.traffic.servedRatio', {
                bytes: formatBytes(storage.served30d, locale),
                ratio: formatCount(storage.servedRatio, locale),
              })}
        </p>
      ) : null}
    </div>
  )
}

function Frame({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section
      data-testid="chart-traffic"
      aria-labelledby="chart-traffic-title"
      className="rounded-card border border-border bg-card p-4 shadow-panel"
    >
      <h2 id="chart-traffic-title" className="mb-3 font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}
