import { tripSchema, type Trip } from '@tripboard/shared'
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { ChevronLeft } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ErrorNotice, FieldError } from '../components/notice'
import { Button } from '../components/ui/button'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'
import { activeLocale } from '../i18n'
import { useSession } from '../session'
import { ConflictDialog, type ConflictRow } from '../live/ConflictDialog'
import { conflictOf, isAuth, isConflict, isInvalid } from '../api/http'
import { phoneQuery, useMediaQuery } from '../lib/media'
import { KindsSection } from '../kinds/KindsSection'
import { updateTrip } from '../trips/client'
import { DeleteTripDialog } from '../trips/DeleteTripDialog'
import { MoveTripDialog } from '../trips/MoveTripDialog'
import { fieldMessage } from '../trips/fields'
import { dateRange, roleName } from '../trips/TripCard'
import { useTripData } from '../trips/trip-context'

export function TripSettingsPage() {
  const { t } = useTranslation()
  const phone = useMediaQuery(phoneQuery)
  const { reload } = useSession()
  const navigate = useNavigate()
  const { trip, setTrip } = useTripData()
  const [confirming, setConfirming] = useState(false)
  const [moving, setMoving] = useState(false)
  const [ownMove, setOwnMove] = useState<OwnMove | null>(null)
  const closeMove = useCallback(() => setMoving(false), [])
  const closeDelete = useCallback(() => setConfirming(false), [])
  const showKinds = trip.role === 'admin' || trip.role === 'owner'
  useKindsAnchor(showKinds)

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 md:px-8">
      {phone ? null : (
        <Link
          to="/trips"
          className={cn(
            hoverClass.link,
            'inline-flex min-h-11 items-center gap-1 text-sm text-muted',
          )}
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          {t('trips.back')}
        </Link>
      )}
      <SettingsForm
        key={trip.id}
        phone={phone}
        trip={trip}
        ownMove={ownMove}
        onUpdated={setTrip}
        onUnauthorized={reload}
        onDelete={() => setConfirming(true)}
        onMove={() => setMoving(true)}
        kinds={
          showKinds ? (
            phone ? (
              <p data-testid="kinds-phone-note" className="mt-8 text-muted">
                {t('phone.kindsNote')}
              </p>
            ) : (
              <KindsSection tripId={trip.id} />
            )
          ) : null
        }
      />
      {moving && trip.startDate ? (
        <MoveTripDialog
          onClose={closeMove}
          onMoved={(from, moved) => setOwnMove({ from, trip: moved })}
          onUnauthorized={reload}
        />
      ) : null}
      <DeleteTripDialog
        trip={confirming ? trip : null}
        onClose={closeDelete}
        onUnauthorized={reload}
        onDeleted={() => navigate('/trips')}
      />
    </main>
  )
}

/** `#kinds`: scroll the section into view and focus its heading, once per navigation. */
function useKindsAnchor(rendered: boolean) {
  const { hash, key } = useLocation()
  useEffect(() => {
    if (hash !== '#kinds' || !rendered) return
    let frame = 0
    let tries = 0
    // The kinds load after the first render; wait for the section to exist.
    const attempt = () => {
      const heading = document.querySelector<HTMLElement>(
        '#kinds > h2[tabindex]',
      )
      if (heading) {
        heading.scrollIntoView({ block: 'start' })
        heading.focus({ preventScroll: true })
      } else if (tries++ < 120) {
        frame = requestAnimationFrame(attempt)
      }
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [hash, key, rendered])
}

/** A move made here: the `updatedAt` it started from and the moved trip. */
type OwnMove = { from: string | undefined; trip: Trip }

type TripFields = { name: string; startDate: string; endDate: string }

function fieldsOf(trip: Trip): TripFields {
  return {
    name: trip.name,
    startDate: trip.startDate ?? '',
    endDate: trip.endDate ?? '',
  }
}

function baseOf(trip: Trip) {
  return { updatedAt: trip.updatedAt, fields: fieldsOf(trip) }
}

function sameFields(left: TripFields, right: TripFields): boolean {
  return (
    left.name === right.name &&
    left.startDate === right.startDate &&
    left.endDate === right.endDate
  )
}

function isNewer(
  next: { updatedAt?: string },
  than: { updatedAt?: string },
): boolean {
  return Date.parse(next.updatedAt ?? '') > Date.parse(than.updatedAt ?? '')
}

function tripConflictRows(
  t: (key: string) => string,
  mine: { name: string; startDate: string | null; endDate: string | null },
  theirs: Trip,
): ConflictRow[] {
  const pairs: Array<[string, string, string]> = [
    [t('trips.name'), mine.name, theirs.name],
    [t('trips.startDate'), mine.startDate ?? '', theirs.startDate ?? ''],
    [t('trips.endDate'), mine.endDate ?? '', theirs.endDate ?? ''],
  ]
  return pairs
    .filter(([, left, right]) => left !== right)
    .map(([label, left, right]) => ({ label, mine: left, theirs: right }))
}

function SettingsForm({
  phone,
  trip,
  ownMove,
  onUpdated,
  onUnauthorized,
  onDelete,
  onMove,
  kinds,
}: {
  phone: boolean
  trip: Trip
  ownMove: OwnMove | null
  onUpdated: (trip: Trip) => void
  onUnauthorized: () => void
  onDelete: () => void
  onMove: () => void
  kinds: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const dates = dateRange(trip.startDate, trip.endDate, locale)
  // What the form was filled from. A save sends this updatedAt, never the live
  // one: the live stamp would hide what someone else changed meanwhile.
  const [base, setBase] = useState(() => baseOf(trip))
  const [values, setValues] = useState(() => fieldsOf(trip))
  const [fields, setFields] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState<{
    current: Trip
    updatedByName: string
    body: { name: string; startDate: string | null; endDate: string | null }
  } | null>(null)
  const canEdit = trip.role !== 'visitor'

  function fill(next: Trip) {
    setBase(baseOf(next))
    setValues(fieldsOf(next))
  }

  if (isNewer(trip, base)) {
    if (sameFields(values, base.fields)) {
      // An unchanged form follows live updates; typed values stay.
      fill(trip)
    } else {
      // A moved trip (R-81-05) takes the dates nobody edited along, so a later
      // Save does not put the old ones back.
      const next = fieldsOf(trip)
      const dates: Partial<TripFields> = {}
      for (const key of ['startDate', 'endDate'] as const) {
        if (values[key] === base.fields[key] && values[key] !== next[key]) {
          dates[key] = next[key]
        }
      }
      // Only a move made here, from the trip in the form, brings its updatedAt:
      // nobody else's change can hide behind it.
      const mine = ownMove?.trip === trip && ownMove.from === base.updatedAt
      if (mine || Object.keys(dates).length > 0) {
        setBase({
          updatedAt: mine ? trip.updatedAt : base.updatedAt,
          fields: { ...base.fields, ...dates },
        })
        setValues({ ...values, ...dates })
      }
    }
  }

  function change(patch: Partial<TripFields>) {
    setValues((current) => ({ ...current, ...patch }))
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setFields({})
    setFormError('')
    const body = {
      name: values.name,
      startDate: values.startDate || null,
      endDate: values.endDate || null,
    }
    try {
      const updated = await updateTrip(trip.id, body, base.updatedAt)
      setBase(baseOf(updated))
      // What was typed while the save was running stays.
      setValues((current) =>
        sameFields(current, values) ? fieldsOf(updated) : current,
      )
      onUpdated(updated)
      setConflict(null)
    } catch (error) {
      if (isConflict(error)) {
        const { current, updatedBy } = conflictOf(error, tripSchema)
        setConflict({
          current,
          updatedByName: updatedBy?.name ?? '',
          body,
        })
        return
      }
      if (isAuth(error)) {
        onUnauthorized()
        return
      }
      if (isInvalid(error)) {
        setFields(error.fields)
      } else {
        setFormError(t('trips.errors.save'))
      }
    } finally {
      setSaving(false)
    }
  }

  async function useMine() {
    if (!conflict) return
    setSaving(true)
    try {
      const updated = await updateTrip(trip.id, conflict.body)
      fill(updated)
      onUpdated(updated)
      setConflict(null)
    } catch (error) {
      if (isAuth(error)) {
        onUnauthorized()
        return
      }
      setFormError(t('trips.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  function useTheirs() {
    if (!conflict) return
    fill(conflict.current)
    // A live update behind the dialog can be newer still; the form follows it.
    if (!isNewer(trip, conflict.current)) onUpdated(conflict.current)
    setConflict(null)
  }

  const nameError = fields.name ? fieldMessage(t, fields.name) : ''
  const endError = fields.endDate ? fieldMessage(t, fields.endDate) : ''

  return (
    <>
      {phone ? (
        <h1 className="sr-only">{trip.name}</h1>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">{trip.name}</h1>
          <span className="rounded-full border border-border bg-card px-2 py-0.5 text-xs leading-4 text-foreground">
            {roleName(t, trip.role)}
          </span>
        </div>
      )}
      {dates ? <p className="mt-2 text-muted">{dates}</p> : null}
      {canEdit ? (
        <form
          onSubmit={(event) => void onSubmit(event)}
          className="mt-8"
          noValidate
        >
          <h2 className="mb-3 text-base font-semibold">
            {t('trips.settings')}
          </h2>
          {formError ? (
            <ErrorNotice className="mb-3">{formError}</ErrorNotice>
          ) : null}
          <label htmlFor="trip-settings-name" className="mb-1 block">
            {t('trips.name')}
          </label>
          <FieldError message={nameError}>
            <input
              id="trip-settings-name"
              value={values.name}
              onChange={(event) => change({ name: event.target.value })}
              className="min-h-11 w-full rounded-[8px] border border-border bg-card px-3"
            />
          </FieldError>
          <label htmlFor="trip-settings-start" className="mb-1 mt-3 block">
            {t('trips.startDate')}
          </label>
          <input
            id="trip-settings-start"
            type="date"
            lang={locale}
            value={values.startDate}
            onChange={(event) => change({ startDate: event.target.value })}
            className="min-h-11 w-full rounded-[8px] border border-border bg-card px-3"
          />
          <label htmlFor="trip-settings-end" className="mb-1 mt-3 block">
            {t('trips.endDate')}
          </label>
          <FieldError message={endError}>
            <input
              id="trip-settings-end"
              type="date"
              lang={locale}
              value={values.endDate}
              onChange={(event) => change({ endDate: event.target.value })}
              className="min-h-11 w-full rounded-[8px] border border-border bg-card px-3"
            />
          </FieldError>
          <Button className="mt-4" type="submit" disabled={saving}>
            {t('trips.save')}
          </Button>
        </form>
      ) : null}
      {canEdit && trip.startDate ? (
        <Button variant="outline" className="mt-4" onClick={onMove}>
          {t('trips.move.open')}
        </Button>
      ) : null}
      {conflict ? (
        <ConflictDialog
          name={conflict.updatedByName}
          titleKey="live.conflictSaved"
          rows={tripConflictRows(t, conflict.body, conflict.current)}
          onMine={() => {
            void useMine()
          }}
          onTheirs={useTheirs}
        />
      ) : null}
      {kinds}
      {trip.role === 'owner' ? (
        <div className="mt-8">
          <Button variant="danger" onClick={onDelete}>
            {t('trips.delete')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
