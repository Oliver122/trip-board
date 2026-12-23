import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { EmptyState, ErrorState, LoadingState } from '../components/states'
import { Button } from '../components/ui/button'
import { useSession } from '../session'
import { isAuth, isUnreachable } from '../api/http'
import { OfflineBanner } from '../offline/OfflineBanner'
import { keepSavedTrips, savedTrips } from '../offline/saved'
import { useReconnect } from '../offline/use-reconnect'
import { listTrips } from '../trips/client'
import { CreateTripDialog } from '../trips/CreateTripDialog'
import { TripCard } from '../trips/TripCard'
import type { Trip } from '@tripboard/shared'

export function TripsPage() {
  const { t } = useTranslation()
  const { reload } = useSession()
  const navigate = useNavigate()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [trips, setTrips] = useState<Trip[]>([])
  // Set while the list is the trips saved on this device (R-84-04).
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const savedRef = useRef(false)
  savedRef.current = savedAt != null
  const [open, setOpen] = useState(false)

  const refresh = useCallback(
    async (signal: AbortSignal) => {
      try {
        const next = await listTrips(signal)
        if (signal.aborted) return
        void keepSavedTrips(next.map((trip) => trip.id))
        setTrips(next)
        setSavedAt(null)
        setStatus('ready')
      } catch (error) {
        if (signal.aborted) return
        if (isAuth(error)) {
          reload()
          return
        }
        // A failed retry leaves the saved trips on screen.
        if (savedRef.current) return
        const saved = isUnreachable(error) ? await savedTrips() : []
        if (signal.aborted) return
        const newest = saved[0]
        if (newest) {
          setTrips(saved.map((copy) => copy.trip))
          setSavedAt(newest.savedAt)
        }
        setStatus(newest ? 'ready' : 'error')
      }
    },
    [reload],
  )

  const load = useCallback(() => {
    const controller = new AbortController()
    setStatus('loading')
    void refresh(controller.signal)
    return () => controller.abort()
  }, [refresh])

  useReconnect(savedAt != null, refresh)

  useEffect(() => load(), [load])

  const close = useCallback(() => setOpen(false), [])

  const page = (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t('trips.title')}</h1>
        {savedAt == null ? (
          <Button onClick={() => setOpen(true)}>{t('trips.new')}</Button>
        ) : null}
      </div>
      {status === 'loading' ? <LoadingState /> : null}
      {status === 'error' ? (
        <ErrorState message={t('trips.errors.load')} retry={load} />
      ) : null}
      {status === 'ready' && trips.length === 0 ? (
        <div className="grid justify-items-center gap-4">
          <EmptyState
            title={t('trips.empty')}
            description={t('trips.emptyHint')}
          />
          <Button onClick={() => setOpen(true)}>
            {t('trips.createFirst')}
          </Button>
        </div>
      ) : null}
      {status === 'ready' && trips.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {trips.map((trip) => (
            <TripCard key={trip.id} trip={trip} />
          ))}
        </div>
      ) : null}
      <CreateTripDialog
        open={open}
        onClose={close}
        onUnauthorized={reload}
        onCreated={(trip) => {
          setOpen(false)
          navigate(`/trips/${trip.id}`)
        }}
      />
    </main>
  )

  if (savedAt == null) return page
  return (
    <>
      <OfflineBanner savedAt={savedAt} />
      {page}
    </>
  )
}
