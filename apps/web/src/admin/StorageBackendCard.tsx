import type { AdminStorageBackend } from '@tripboard/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, LoadingState } from '../components/states'
import { hoverClass } from '../components/ui/hover'
import { activeLocale } from '../i18n'
import { cn } from '../lib/utils'
import { getStorageBackend } from './client'
import { formatCount } from './format'

/** R-59-07: which S3 storage the API uses and whether it answers. */
export function StorageBackendCard() {
  const { t } = useTranslation()
  const [backend, setBackend] = useState<AdminStorageBackend | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const request = useRef<AbortController | null>(null)

  const load = useCallback(() => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError(false)
    void getStorageBackend(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return
        setBackend(next)
        setBusy(false)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setError(true)
        setBusy(false)
      })
  }, [])

  useEffect(() => {
    load()
    return () => request.current?.abort()
  }, [load])

  return (
    <section
      data-testid="storage-backend"
      aria-labelledby="storage-backend-title"
      aria-busy={busy}
      className="mb-6 rounded-card border border-border bg-card p-4 shadow-panel"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="storage-backend-title" className="font-semibold">
          {t('admin.storage.backend.title')}
        </h2>
        <button
          type="button"
          disabled={busy}
          className={cn(
            hoverClass.secondary,
            'inline-flex min-h-11 items-center rounded-[8px] px-3 disabled:opacity-60',
          )}
          onClick={load}
        >
          {t('admin.storage.backend.refresh')}
        </button>
      </div>
      {error ? (
        <ErrorState message={t('admin.storage.backend.loadError')} />
      ) : !backend ? (
        <LoadingState />
      ) : (
        <Details backend={backend} />
      )}
    </section>
  )
}

function Details({ backend }: { backend: AdminStorageBackend }) {
  const { t } = useTranslation()
  const rows = [
    ['provider', t(`admin.storage.backend.providers.${backend.provider}`)],
    ['endpoint', backend.endpointHost],
    ['bucket', backend.bucket],
    ['region', backend.region],
  ] as const
  return (
    <>
      <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-muted">{t(`admin.storage.backend.${key}`)}</dt>
            <dd data-testid={`storage-${key}`} className="break-all">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <Status backend={backend} />
    </>
  )
}

// The text names each state, so the colour only supports it.
const statusColor = {
  ok: 'text-green-800 dark:text-green-300',
  denied: 'text-amber-800 dark:text-amber-300',
  down: 'text-danger',
}

function Status({ backend }: { backend: AdminStorageBackend }) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const status = !backend.reachable
    ? 'down'
    : backend.error === 'AccessDenied'
      ? 'denied'
      : backend.error
        ? 'down'
        : 'ok'
  return (
    <p
      data-testid="storage-status"
      data-status={status}
      className={cn('font-semibold', statusColor[status])}
    >
      {status === 'ok'
        ? t('admin.storage.backend.reachable', {
            latency: formatCount(backend.latencyMs ?? 0, locale),
          })
        : status === 'denied'
          ? t('admin.storage.backend.denied')
          : t('admin.storage.backend.unreachable', { error: backend.error })}
    </p>
  )
}
