import {
  daysBetween,
  defaultSpotListQuery,
  maxShiftDays,
  shiftDate,
  tripSchema,
  type Trip,
} from '@tripboard/shared'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { conflictOf, isAuth, isConflict } from '../api/http'
import { ErrorNotice, FieldError } from '../components/notice'
import { ErrorState, LoadingState } from '../components/states'
import { Button } from '../components/ui/button'
import { Modal } from '../components/ui/modal'
import { activeLocale } from '../i18n'
import { listPlan } from '../plan/client'
import { listSpots } from '../spots/client'
import { shiftTrip } from './client'
import { fieldMessage } from './fields'
import { dateRange } from './TripCard'
import { useTripData } from './trip-context'

/** Moves the whole trip to a new start date, with a preview first (R-81-05). */
export function MoveTripDialog({
  onClose,
  onMoved,
  onUnauthorized,
}: {
  onClose: () => void
  /** The `updatedAt` the move started from, and the moved trip. */
  onMoved: (from: string | undefined, moved: Trip) => void
  onUnauthorized: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const { trip, spots, entries, setTrip, setEntries, replaceSpots } =
    useTripData()
  const inputId = useId()
  const formId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [start, setStart] = useState(trip.startDate ?? '')
  const [attempt, setAttempt] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // The settings page opens without the plan; live changes keep it current.
  useEffect(() => {
    const controller = new AbortController()
    setLoadFailed(false)
    listPlan(trip.id, controller.signal)
      .then(setEntries)
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return
        if (isAuth(caught)) onUnauthorized()
        else setLoadFailed(true)
      })
    return () => controller.abort()
  }, [attempt, onUnauthorized, setEntries, trip.id])

  const days = trip.startDate && start ? daysBetween(trip.startDate, start) : 0
  const tooFar = Math.abs(days) > maxShiftDays
  const ready = days !== 0 && !tooFar && entries !== null

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!ready || saving) return
    setSaving(true)
    setError('')
    try {
      const moved = await shiftTrip(trip.id, days, trip.updatedAt)
      onMoved(trip.updatedAt, moved)
      setTrip(moved)
    } catch (caught) {
      setSaving(false)
      if (isAuth(caught)) {
        onUnauthorized()
      } else if (isConflict(caught)) {
        setTrip(conflictOf(caught, tripSchema).current)
        setAttempt((value) => value + 1)
        setError(t('trips.move.changed'))
      } else {
        setError(t('trips.move.error'))
      }
      return
    }
    // The trip has moved. A failed reload is no failed move: the schedule
    // lists the plan again when it opens.
    await Promise.all([
      listPlan(trip.id).then(setEntries),
      listSpots(trip.id, defaultSpotListQuery).then((list) =>
        replaceSpots(list.spots, list.total),
      ),
    ]).catch(() => undefined)
    onClose()
  }

  return (
    <Modal
      title={t('trips.move.title')}
      size="md"
      onClose={onClose}
      initialFocus={inputRef}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('trips.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={!ready || saving}>
            {t('trips.move.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3 p-4"
        noValidate
        onSubmit={(event) => void onSubmit(event)}
      >
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        <div>
          <label htmlFor={inputId} className="mb-1 block">
            {t('trips.move.start')}
          </label>
          <FieldError message={tooFar ? fieldMessage(t, 'invalid') : ''}>
            <input
              id={inputId}
              ref={inputRef}
              type="date"
              lang={locale}
              value={start}
              onChange={(event) => setStart(event.target.value)}
              className="min-h-11 w-full rounded-[8px] border border-border bg-card px-3"
            />
          </FieldError>
        </div>
        {entries ? (
          ready && trip.startDate ? (
            <div role="status" data-testid="move-trip-preview">
              <ul>
                <li className="font-medium">
                  {t('trips.move.range', {
                    range: dateRange(
                      start,
                      trip.endDate && shiftDate(trip.endDate, days),
                      locale,
                    ),
                  })}
                </li>
                <li>{t('trips.move.entries', { count: entries.length })}</li>
                <li>
                  {t('trips.move.visits', {
                    count: entries
                      .flatMap((entry) => entry.spots)
                      .filter((visit) => visit.visitDate).length,
                  })}
                </li>
                <li>
                  {t('trips.move.stays', {
                    count: spots.filter((spot) => spot.stayFrom || spot.stayTo)
                      .length,
                  })}
                </li>
              </ul>
            </div>
          ) : null
        ) : loadFailed ? (
          <ErrorState
            message={t('schedule.loadError')}
            retry={() => setAttempt((value) => value + 1)}
          />
        ) : (
          <LoadingState />
        )}
      </form>
    </Modal>
  )
}
