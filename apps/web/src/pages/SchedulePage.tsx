import {
  defaultSpotListQuery,
  normalizeSpotLink,
  planEntrySchema,
  type CreatePlanEntryInput,
  type PlanDraft,
  type PlanEntry,
  type PlanEntryType,
  type PlanLink,
  type Spot,
} from '@tripboard/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { Toast, type ToastMessage } from '../components/Toast'
import { Button } from '../components/ui/button'
import { EmptyState, ErrorState, PanelSkeleton } from '../components/states'
import { useConfirm } from '../components/ui/confirm'
import { useUnsaved } from '../lib/unsaved'
import { activeLocale } from '../i18n'
import { boundsForPoints, type LngLatBounds } from '../map/bounds'
import type { MapSpot } from '../map/clusters'
import { ConflictDialog } from '../live/ConflictDialog'
import { EntryDialog } from '../plan/EntryDialog'
import {
  draftFromEntry,
  emptyDraft,
  planConflictRows,
  writeBody,
} from '../plan/entry-draft'
import {
  addPlanSpot,
  createPlanEntry,
  deletePlanEntry,
  listPlan,
  movePlanSpot,
  removePlanSpot,
  reorderPlanSpots,
  updatePlanEntry,
} from '../plan/client'
import { addTarget } from '../plan/add-target'
import { moveLink } from '../plan/day-groups'
import { buildPlanScene, formatDayLabel } from '../plan/plan-scene'
import { ScheduleList } from '../plan/ScheduleList'
import { todayPlan, useToday } from '../plan/today'
import { TodayBlock } from '../plan/TodayBlock'
import {
  draftsEqual,
  categoryBody,
  draftKinds,
  newDraft,
  type Draft,
} from '../spots/model'
import { SpotPanel } from '../spots/SpotPanel'
import { createSpot, listSpots, reverseAddress } from '../spots/client'
import { useSession } from '../session'
import { conflictOf, isAuth, isConflict, isInvalid } from '../api/http'
import { useTripKinds } from '../kinds/store'
import { useMapScene, useTripData, type MapScene } from '../trips/trip-context'

type DialogState =
  { mode: 'create'; type: PlanEntryType } | { mode: 'edit'; entry: PlanEntry }

type SpotPanelState = {
  draft: Draft
  baseline: Draft
}

export function SchedulePage() {
  const { t, i18n } = useTranslation()
  const confirm = useConfirm()
  const { reload } = useSession()
  const { id } = useParams()
  const {
    trip,
    spots,
    entries,
    setEntries,
    selectedEntryId,
    setSelectedEntryId,
    replaceSpots,
    updateSpots,
    notices,
    dismissNotice,
    liveError,
  } = useTripData()
  const { kinds } = useTripKinds(trip.id)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [formKey, setFormKey] = useState(0)
  const [conflict, setConflict] = useState<{
    current: PlanEntry
    updatedByName: string
    body: CreatePlanEntryInput & { moveVisits?: boolean }
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [toast, setToastState] = useState<ToastMessage | null>(null)
  const setToast = (message: string, kind: ToastMessage['kind'] = 'error') => {
    setToastState(message ? { message, kind } : null)
  }
  const [attempt, setAttempt] = useState(0)
  const [planError, setPlanError] = useState(false)
  const [focusedDate, setFocusedDate] = useState<string | null>(null)
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [spotPanel, setSpotPanel] = useState<SpotPanelState | null>(null)
  useUnsaved(
    spotPanel != null && !draftsEqual(spotPanel.draft, spotPanel.baseline),
  )
  const [spotSaving, setSpotSaving] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [spotError, setSpotError] = useState<string | null>(null)
  const [createdSpot, setCreatedSpot] = useState<{
    entryId: string
    spotId: string
  } | null>(null)
  const creatingFor = useRef<string | null>(null)
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const lang = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const tripId = id ?? trip.id
  const canEdit = trip.role !== 'visitor'

  const seenLiveError = useRef(0)
  useEffect(() => {
    if (liveError === seenLiveError.current) return
    seenLiveError.current = liveError
    setToast(t('board.loadError'))
  }, [liveError, t])

  useEffect(() => {
    if (notices.length === 0) return
    for (const notice of notices) {
      if (
        notice.action.endsWith('.delete') &&
        notice.resource === 'plan' &&
        dialog?.mode === 'edit' &&
        dialog.entry.id === notice.id
      ) {
        setDialog(null)
        setToast(
          t('live.deleted', { name: notice.actorName || t('live.someone') }),
          'info',
        )
      }
      dismissNotice(notice.token)
    }
  }, [dialog, dismissNotice, notices, t])

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    setPlanError(false)
    void listPlan(id, controller.signal)
      .then((plan) => {
        setEntries(plan)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (isAuth(error)) {
          reload()
          return
        }
        if (!entriesRef.current) setPlanError(true)
        else setToast(t('schedule.saveError'))
      })
    return () => controller.abort()
  }, [attempt, id, reload, setEntries, t])

  const today = useToday(trip.timezone)
  const running = useMemo(
    () => (entries ? todayPlan({ today, trip, entries, spots }) : null),
    [entries, spots, today, trip],
  )
  // R-82-05: decided once, when the plan is first there, so neither midnight
  // nor a live plan change moves the map later.
  const openingBox = useRef<LngLatBounds | null | undefined>(undefined)
  if (entries && openingBox.current === undefined) {
    openingBox.current = running
      ? boundsForLinks(
          running.stops.map((stop) => stop.link),
          spots,
        )
      : null
  }

  const focus = useMemo(() => {
    const picked = (entries ?? []).find((item) => item.id === selectedEntryId)
    if (!picked && openingBox.current) {
      return { key: 'today', bounds: openingBox.current }
    }
    // R-42-07: with no entry picked, the map frames the first entry.
    const entry = picked ?? (entries ?? [])[0]
    if (!entry) return null
    const bounds = boundsForLinks(entry.spots, spots)
    if (!bounds) return null
    return { key: entry.id, bounds }
  }, [entries, selectedEntryId, spots])

  const highlightIds = useMemo(() => {
    const entry = (entries ?? []).find((item) => item.id === selectedEntryId)
    return entry ? entry.spots.map((link) => link.spotId) : []
  }, [entries, selectedEntryId])

  const mapSpots = useMemo(() => toMapSpots(spots), [spots])
  const draftPin = useMemo(() => {
    if (
      !spotPanel ||
      spotPanel.draft.lat == null ||
      spotPanel.draft.lng == null
    ) {
      return null
    }
    return {
      lng: spotPanel.draft.lng,
      lat: spotPanel.draft.lat,
      category: spotPanel.draft.baseCategory,
      kinds: draftKinds(spotPanel.draft, kinds ?? []),
    }
  }, [kinds, spotPanel])
  const placing = spotPanel != null
  // R-46-05: the plan layer of the shared map, redrawn on every plan change.
  const plan = useMemo(
    () =>
      entries
        ? {
            ...buildPlanScene({
              entries,
              spots,
              tripStart: trip.startDate,
              locale: lang,
              focusedDate,
              selectedLinkId,
            }),
            // R-64-01: planners get the add popup, visitors none.
            add: canEdit
              ? (spotId: string) =>
                  addTarget({
                    spotId,
                    entries,
                    openEntryId: selectedEntryId,
                    focusedDate,
                  })
              : null,
          }
        : null,
    [
      canEdit,
      entries,
      focusedDate,
      lang,
      selectedEntryId,
      selectedLinkId,
      spots,
      trip.startDate,
    ],
  )
  const scene = useMemo<MapScene>(
    () => ({
      spots: mapSpots,
      selectedId: null,
      hoverId: null,
      placing,
      draft: draftPin,
      highlightIds,
      focus,
      flyTo: null,
      plan,
    }),
    [draftPin, focus, highlightIds, mapSpots, placing, plan],
  )

  function changeSpotDraft(draft: Draft) {
    setLinkError(null)
    setSpotError(null)
    setSpotPanel((current) => (current ? { ...current, draft } : current))
  }

  async function place(lng: number, lat: number) {
    setSpotPanel((current) =>
      current ? { ...current, draft: { ...current.draft, lng, lat } } : current,
    )
    const placeResult = await reverseAddress(lat, lng, lang)
    if (!placeResult) return
    setSpotPanel((current) => {
      if (!current) return current
      if (current.draft.lng !== lng || current.draft.lat !== lat) return current
      return {
        ...current,
        draft: { ...current.draft, address: placeResult.label, lng, lat },
      }
    })
  }

  useMapScene(scene, {
    onSelect: () => undefined,
    onHover: () => undefined,
    onPlanStop: (linkId, date) => {
      setSelectedLinkId(linkId)
      setFocusedDate(date)
    },
    onFocusDay: setFocusedDate,
    onAddToPlan: (spotId) => addFromMap(spotId),
    onPlace: placing
      ? (lng, lat) => {
          void place(lng, lat)
        }
      : undefined,
    onDraftMove: placing
      ? (lng, lat) => {
          void place(lng, lat)
        }
      : undefined,
  })

  async function saveSpot() {
    if (!spotPanel) return
    const lat = spotPanel.draft.lat
    const lng = spotPanel.draft.lng
    if (lat == null || lng == null) return
    const normalized = normalizeSpotLink(spotPanel.draft.link)
    if ('error' in normalized) {
      setLinkError(normalized.error)
      setSpotError(null)
      return
    }
    const draft = spotPanel.draft
    const entryId = creatingFor.current
    setSpotSaving(true)
    setLinkError(null)
    setSpotError(null)
    try {
      const saved = await createSpot(tripId, {
        title: draft.title.trim(),
        lat,
        lng,
        ...categoryBody(draft, kinds ?? []),
        address: blank(draft.address),
        info: blank(draft.info),
        link: normalized.link,
        stayFrom: draft.baseCategory === 'home' ? blank(draft.stayFrom) : null,
        stayTo: draft.baseCategory === 'home' ? blank(draft.stayTo) : null,
        primary: draft.baseCategory === 'home' && draft.primary,
      })
      updateSpots((current) => [...current, saved])
      if (entryId) setCreatedSpot({ entryId, spotId: saved.id })
      setSpotPanel(null)
    } catch (error) {
      if (isAuth(error)) {
        reload()
        return
      }
      if (isInvalid(error) && error.fields.link) {
        setLinkError(error.fields.link)
      }
      setSpotError(t('board.saveError'))
    } finally {
      setSpotSaving(false)
    }
  }

  async function refresh() {
    const [plan, spotList] = await Promise.all([
      listPlan(tripId),
      listSpots(tripId, defaultSpotListQuery),
    ])
    setEntries(plan)
    replaceSpots(spotList.spots, spotList.total)
  }

  function fail(error: unknown) {
    if (isAuth(error)) {
      reload()
      return
    }
    setToast(t('schedule.saveError'))
  }

  /** R-64-05: the popup's button; true when the spot was added or moved. */
  async function addFromMap(spotId: string): Promise<boolean> {
    if (!entries || !canEdit) return false
    const target = addTarget({
      spotId,
      entries,
      openEntryId: selectedEntryId,
      focusedDate,
    })
    if (target.kind !== 'add' && target.kind !== 'move') return false
    const spotTitle = spots.find((spot) => spot.id === spotId)?.title ?? ''
    let linkId: string
    try {
      if (target.kind === 'add') {
        const link = await addPlanSpot(target.entryId, {
          spotId,
          ...(target.visitDate ? { visitDate: target.visitDate } : {}),
        })
        linkId = link.id
      } else {
        await movePlanSpot(target.entryId, target.linkId, {
          visitDate: target.visitDate,
        })
        linkId = target.linkId
      }
      await refresh()
    } catch (error) {
      fail(error)
      return false
    }
    const day = target.visitDate ? formatDayLabel(target.visitDate, lang) : null
    setAnnouncement(
      target.kind === 'move'
        ? t('planMap.movedSpot', { spot: spotTitle, day })
        : day
          ? t('planMap.addedDay', {
              spot: spotTitle,
              entry: target.entryTitle,
              day,
            })
          : t('planMap.added', { spot: spotTitle, entry: target.entryTitle }),
    )
    focusPin(
      target.visitDate
        ? `[data-testid="plan-pin-${linkId}"]`
        : `[data-testid="pin-${spotId}"]`,
    )
    return true
  }

  async function save(draft: PlanDraft, moveVisits: boolean) {
    if (!dialog) return
    setSaving(true)
    const body = { ...writeBody(draft), ...(moveVisits && { moveVisits }) }
    try {
      if (dialog.mode === 'create') await createPlanEntry(tripId, body)
      else await updatePlanEntry(dialog.entry.id, body, dialog.entry.updatedAt)
      await refresh()
      setDialog(null)
      setConflict(null)
    } catch (error) {
      if (isConflict(error) && dialog.mode === 'edit') {
        const { current, updatedBy } = conflictOf(error, planEntrySchema)
        setConflict({
          current,
          updatedByName: updatedBy?.name ?? '',
          body,
        })
        return
      }
      fail(error)
    } finally {
      setSaving(false)
    }
  }

  async function useMine() {
    if (!conflict || dialog?.mode !== 'edit') return
    setSaving(true)
    try {
      await updatePlanEntry(dialog.entry.id, conflict.body)
      await refresh()
      setConflict(null)
      setDialog(null)
    } catch (error) {
      fail(error)
    } finally {
      setSaving(false)
    }
  }

  function useTheirs() {
    if (!conflict) return
    setDialog({ mode: 'edit', entry: conflict.current })
    setFormKey((value) => value + 1)
    setConflict(null)
  }

  async function removeEntry() {
    if (dialog?.mode !== 'edit') return
    setSaving(true)
    try {
      await deletePlanEntry(dialog.entry.id)
      if (selectedEntryId === dialog.entry.id) setSelectedEntryId(null)
      await refresh()
      setDialog(null)
    } catch (error) {
      fail(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <main
      data-testid="schedule-scroll"
      className="flex min-h-0 w-full flex-1 flex-col overflow-auto overscroll-contain border-b border-border lg:border-r lg:border-b-0"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <h1 className="mr-auto text-xl font-semibold">{t('schedule.title')}</h1>
        {canEdit ? (
          <>
            <Button
              data-testid="add-bucket"
              onClick={() => setDialog({ mode: 'create', type: 'bucket' })}
            >
              {t('schedule.addBucket')}
            </Button>
            <Button
              variant="outline"
              data-testid="add-single"
              onClick={() => setDialog({ mode: 'create', type: 'single' })}
            >
              {t('schedule.addSingle')}
            </Button>
          </>
        ) : null}
      </div>
      {running ? (
        <TodayBlock plan={running} spots={spots} locale={lang} />
      ) : null}
      {planError && !entries ? (
        <div className="p-4">
          <ErrorState retry={() => setAttempt((value) => value + 1)} />
        </div>
      ) : !entries ? (
        <PanelSkeleton />
      ) : entries.length === 0 ? (
        <div className="p-4">
          <EmptyState title={t('schedule.empty')} />
        </div>
      ) : (
        <ScheduleList
          entries={entries}
          spots={spots}
          canEdit={canEdit}
          selectedId={selectedEntryId}
          tripStart={trip.startDate}
          today={running?.date ?? null}
          focusedDate={focusedDate}
          selectedLinkId={selectedLinkId}
          onSelect={(entryId) => {
            // R-46-07: picking an entry fits the entry, not a day.
            setFocusedDate(null)
            setSelectedLinkId(null)
            setSelectedEntryId(entryId)
          }}
          onFocusDay={setFocusedDate}
          onEdit={(entry) => setDialog({ mode: 'edit', entry })}
          onAddSpot={async (entryId, body) => {
            try {
              await addPlanSpot(entryId, body)
              await refresh()
            } catch (error) {
              fail(error)
              throw error
            }
          }}
          onRemoveSpot={async (entryId, linkId) => {
            try {
              await removePlanSpot(entryId, linkId)
              await refresh()
            } catch (error) {
              fail(error)
            }
          }}
          onCreateSpot={(entryId, query) => {
            creatingFor.current = entryId
            const draft = { ...newDraft(kinds), title: query.trim() }
            setLinkError(null)
            setSpotError(null)
            setSpotPanel({ draft, baseline: draft })
          }}
          createdSpot={createdSpot}
          onMoveSpot={async (fromEntryId, linkId, toEntryId, visitDate) => {
            const previous = entries
            setEntries(
              moveLink(entries, fromEntryId, linkId, toEntryId, visitDate),
            )
            try {
              await movePlanSpot(fromEntryId, linkId, {
                planEntryId: toEntryId,
                visitDate,
              })
            } catch (error) {
              setEntries(previous)
              if (isAuth(error)) reload()
              else setToast(t('schedule.moveError'))
              throw error
            }
          }}
          onReorder={async (entryId, linkIds) => {
            const previous = entries
            setEntries(
              entries.map((entry) =>
                entry.id === entryId ? reorderLocally(entry, linkIds) : entry,
              ),
            )
            try {
              await reorderPlanSpots(entryId, linkIds)
            } catch (error) {
              setEntries(previous)
              fail(error)
              throw error
            }
          }}
        />
      )}
      {spotPanel ? (
        <SpotPanel
          mode="add"
          onToast={(message) => setToast(message)}
          draft={spotPanel.draft}
          tripId={tripId}
          lang={lang}
          saving={spotSaving}
          linkError={linkError}
          formError={spotError}
          spot={null}
          spots={spots}
          plans={[]}
          entries={entries ?? []}
          onDraft={changeSpotDraft}
          onClose={() => {
            if (!spotPanel) return
            if (draftsEqual(spotPanel.draft, spotPanel.baseline)) {
              setSpotPanel(null)
              return
            }
            void confirm({
              title: t('confirm.discardTitle'),
              message: t('board.discard'),
              confirmLabel: t('confirm.discardAction'),
              danger: true,
            }).then((ok) => {
              if (ok) setSpotPanel(null)
            })
          }}
          onSubmit={() => {
            void saveSpot()
          }}
          onDelete={() => undefined}
          onAddToPlan={async () => undefined}
          onRemoveFromPlan={async () => undefined}
        />
      ) : null}
      {dialog ? (
        <EntryDialog
          // A click on another entry replaces the open dialog: start afresh.
          key={`${formKey}-${dialog.mode === 'edit' ? dialog.entry.id : dialog.type}`}
          mode={dialog.mode}
          type={dialog.mode === 'create' ? dialog.type : dialog.entry.type}
          initial={
            dialog.mode === 'create'
              ? emptyDraft(dialog.type)
              : draftFromEntry(dialog.entry)
          }
          visits={dialog.mode === 'edit' ? dialog.entry.spots : []}
          saving={saving}
          onClose={() => setDialog(null)}
          onSave={(draft, moveVisits) => {
            void save(draft, moveVisits)
          }}
          onDelete={
            dialog.mode === 'edit'
              ? () => {
                  void removeEntry()
                }
              : undefined
          }
        />
      ) : null}
      {conflict ? (
        <ConflictDialog
          name={conflict.updatedByName}
          titleKey="live.conflictSaved"
          rows={planConflictRows(t, conflict.body, conflict.current)}
          onMine={() => {
            void useMine()
          }}
          onTheirs={useTheirs}
        />
      ) : null}
      <p
        role="status"
        aria-live="polite"
        data-testid="plan-live"
        className="sr-only"
      >
        {announcement}
      </p>
      {toast ? <Toast toast={toast} onClose={() => setToast('')} /> : null}
    </main>
  )
}

/** Focuses a pin once the map has drawn it (R-64-05). */
function focusPin(selector: string) {
  const started = performance.now()
  const attempt = () => {
    const pin = document.querySelector<HTMLElement>(selector)
    if (pin) {
      pin.focus()
      return
    }
    if (performance.now() - started < 3000) requestAnimationFrame(attempt)
  }
  requestAnimationFrame(attempt)
}

function boundsForLinks(links: PlanLink[], spots: Spot[]): LngLatBounds | null {
  return boundsForPoints(
    links.flatMap((link) => {
      const spot = spots.find((item) => item.id === link.spotId)
      return spot ? [{ lat: spot.lat, lng: spot.lng }] : []
    }),
  )
}

function toMapSpots(spots: Spot[]): MapSpot[] {
  return spots.map((spot) => ({
    id: spot.id,
    title: spot.title,
    subtitle: spot.address ?? '',
    category: spot.displayCategory,
    kinds: spot.kinds,
    lng: spot.lng,
    lat: spot.lat,
    primary: spot.primary,
  }))
}

function blank(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

function reorderLocally(entry: PlanEntry, linkIds: string[]): PlanEntry {
  const byId = new Map(entry.spots.map((link) => [link.id, link]))
  const spots = linkIds.flatMap((linkId, index) => {
    const link = byId.get(linkId)
    return link ? [{ ...link, sortOrder: index }] : []
  })
  return { ...entry, spots }
}
