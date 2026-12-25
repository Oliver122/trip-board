import {
  defaultSpotListQuery,
  liveChangeSchema,
  type LiveChange,
  type PlanEntry,
  type Trip,
} from '@tripboard/shared'
import { useEffect, useRef } from 'react'
import { clientId } from '../api/write'
import { emitCommentsChanged, emitUpdatesChanged } from '../comments/bus'
import { reloadKinds } from '../kinds/store'
import { listPlan } from '../plan/client'
import { listSpots } from '../spots/client'
import { ApiError, isAuth, isNotFound } from '../api/http'
import { getTrip } from '../trips/client'
import { emitMembersRefresh, onRefetchFailed } from './bus'
import { createEventBatcher, type FoldedChanges } from './events'
import { createRetry } from './retry'

const debounceMs = 300
const pollMs = 15_000
const hiddenLimitMs = 5 * 60 * 1000
const failureLimit = 3
const quickReopenMs = 250
/** A first stream that opens later than this may have missed a change. */
const lateOpenMs = 2000

type Refresh = {
  replaceSpots: (spots: TripSpots, total: number) => void
  setEntries: (entries: PlanEntry[]) => void
  setTrip: (trip: Trip) => void
  bumpImages: () => void
  onNotices: (changes: LiveChange[]) => void
  onLostAccess: () => void
  /** Polling failed too: called once per outage (R-71-05). */
  onPollError: () => void
  /** A full refetch succeeded. */
  onRecovered: () => void
}

type TripSpots = Awaited<ReturnType<typeof listSpots>>['spots']

export function useTripEvents(
  tripId: string,
  refresh: Refresh,
  enabled = true,
) {
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  useEffect(() => {
    if (!enabled) return
    const startedAt = Date.now()
    let closed = false
    let source: EventSource | null = null
    /** `source` is open. */
    let live = false
    let everLive = false
    /** The stream failed or was given up since it was last open. */
    let dropped = false
    let failures = 0
    let pollTimer = 0
    let hiddenAt: number | null = null
    let polling = false
    /** A full refetch is owed: the last one failed or had to wait. */
    let missed = false
    let loading = false
    let loadAgain = false
    let errorReported = false
    /** Changes whose refetch failed; their notices follow the next good one. */
    let heldChanges: LiveChange[] = []

    const reopen = createRetry(open)
    const refetch = createRetry(() => void catchUp())

    const batcher = createEventBatcher({
      clientId: clientId(),
      wait: debounceMs,
      onFlush: (folded) => {
        void apply(folded)
      },
    })

    async function loadAll() {
      const [trip, spots, entries, kindsLoaded] = await Promise.all([
        getTrip(tripId),
        listSpots(tripId, defaultSpotListQuery),
        listPlan(tripId),
        reloadKinds(tripId),
      ])
      if (closed) return
      refreshRef.current.setTrip(trip)
      refreshRef.current.replaceSpots(spots.spots, spots.total)
      refreshRef.current.setEntries(entries)
      refreshRef.current.bumpImages()
      emitMembersRefresh(trip.members)
      emitCommentsChanged(null)
      emitUpdatesChanged()
      if (!kindsLoaded) throw new ApiError(0)
    }

    /** One full refetch; asked for during another one, it runs after it. */
    async function catchUp() {
      if (closed) return
      if (document.hidden) {
        missed = true
        return
      }
      if (loading) {
        loadAgain = true
        return
      }
      loading = true
      loadAgain = false
      missed = false
      refetch.cancel()
      try {
        await loadAll()
        if (closed) return
        errorReported = false
        refreshRef.current.onRecovered()
        const changes = heldChanges
        heldChanges = []
        if (changes.length > 0) refreshRef.current.onNotices(changes)
      } catch (error) {
        loadAgain = false
        onFailure(error)
      } finally {
        loading = false
      }
      if (loadAgain) void catchUp()
    }

    function onFailure(error: unknown, changes: LiveChange[] = []) {
      if (closed) return
      if (isNotFound(error)) {
        stop()
        refreshRef.current.onLostAccess()
        return
      }
      if (polling && !errorReported) {
        errorReported = true
        refreshRef.current.onPollError()
      }
      if (isAuth(error)) return
      heldChanges.push(...changes)
      retryLater()
    }

    function retryLater() {
      missed = true
      // The next poll, or the return to the tab, is the next try.
      if (!polling && !document.hidden) refetch.schedule()
    }

    async function apply(folded: FoldedChanges) {
      const resources = new Set(folded.resources)
      // R-81-06: a shift is one trip event, but it moves the plan and stays too
      if (folded.changes.some((event) => event.action === 'trip.shift')) {
        resources.add('plan')
      }
      try {
        if (resources.has('kind') && !(await reloadKinds(tripId))) {
          throw new ApiError(0)
        }
        if (
          resources.has('spot') ||
          resources.has('home') ||
          resources.has('plan') ||
          resources.has('kind') ||
          resources.has('vote') ||
          // A member who left took their votes along (R-83-02).
          resources.has('member')
        ) {
          const spots = await listSpots(tripId, defaultSpotListQuery)
          if (!closed) refreshRef.current.replaceSpots(spots.spots, spots.total)
        }
        if (resources.has('plan')) {
          const entries = await listPlan(tripId)
          if (!closed) refreshRef.current.setEntries(entries)
        }
        if (resources.has('member') || resources.has('trip')) {
          const trip = await getTrip(tripId)
          if (closed) return
          refreshRef.current.setTrip(trip)
          if (resources.has('member')) emitMembersRefresh(trip.members)
        }
        if (resources.has('image')) refreshRef.current.bumpImages()
        if (resources.has('comment')) {
          for (const change of folded.changes) {
            if (change.resource === 'comment') emitCommentsChanged(change.id)
          }
        }
        if (resources.has('update')) emitUpdatesChanged()
        if (
          resources.has('trip') &&
          folded.changes.some((event) => event.action === 'trip.delete')
        ) {
          refreshRef.current.onLostAccess()
        }
        refreshRef.current.onNotices(folded.changes)
      } catch (error) {
        onFailure(error, folded.changes)
      }
    }

    function pausePoll() {
      window.clearInterval(pollTimer)
      pollTimer = 0
    }

    function stopPoll() {
      polling = false
      pausePoll()
    }

    function startPoll() {
      if (polling) return
      polling = true
      void catchUp()
      pollTimer = window.setInterval(() => {
        if (!loading) void catchUp()
      }, pollMs)
    }

    function open() {
      if (closed) return
      reopen.cancel()
      source?.close()
      live = false
      const next = new EventSource(`/api/trips/${tripId}/events`)
      source = next
      next.onopen = () => {
        if (next !== source) return
        const late = !everLive && Date.now() - startedAt > lateOpenMs
        const behind = dropped || late || missed
        live = true
        everLive = true
        dropped = false
        failures = 0
        reopen.reset()
        stopPoll()
        if (behind) void catchUp()
      }
      next.addEventListener('change', (event) => {
        // A change that is not JSON or not a change is skipped; the stream stays open.
        try {
          const data = liveChangeSchema.parse(
            JSON.parse((event as MessageEvent<string>).data),
          )
          batcher.push(data)
        } catch {
          return
        }
      })
      next.addEventListener('resync', () => {
        void catchUp()
      })
      next.onerror = () => {
        if (next !== source || closed) return
        next.close()
        source = null
        live = false
        dropped = true
        failures += 1
        if (document.hidden) return
        if (failures < failureLimit) {
          reopen.schedule(quickReopenMs)
          return
        }
        startPoll()
        reopen.schedule()
      }
    }

    function onVisibility() {
      if (document.hidden) {
        hiddenAt = Date.now()
        pausePoll()
        reopen.cancel()
        refetch.cancel()
        return
      }
      const away = hiddenAt != null && Date.now() - hiddenAt > hiddenLimitMs
      hiddenAt = null
      if (source && !polling && !away) {
        if (live && missed) void catchUp()
        return
      }
      // Reopening refetches once; if that fails, polling starts again.
      stopPoll()
      failures = 0
      dropped = true
      reopen.reset()
      open()
    }

    function onOnline() {
      if (live || document.hidden) return
      reopen.reset()
      open()
    }

    function stop() {
      closed = true
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
      stopListening()
      batcher.cancel()
      stopPoll()
      reopen.cancel()
      refetch.cancel()
      source?.close()
      source = null
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    const stopListening = onRefetchFailed(retryLater)
    open()

    return stop
  }, [enabled, tripId])
}
