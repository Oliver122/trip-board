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
import { isNotFound } from '../api/http'
import { getTrip } from '../trips/client'
import { emitMembersRefresh } from './bus'
import { createEventBatcher, type FoldedChanges } from './events'

const debounceMs = 300
const pollMs = 15_000
const hiddenLimitMs = 5 * 60 * 1000
const failureLimit = 3

type Refresh = {
  replaceSpots: (spots: TripSpots, total: number) => void
  setEntries: (entries: PlanEntry[]) => void
  setTrip: (trip: Trip) => void
  bumpImages: () => void
  onNotices: (changes: LiveChange[]) => void
  onLostAccess: () => void
  onPollError: () => void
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
    let closed = false
    let source: EventSource | null = null
    let failures = 0
    let pollTimer = 0
    let hiddenAt: number | null = null
    let polling = false

    const batcher = createEventBatcher({
      clientId: clientId(),
      wait: debounceMs,
      onFlush: (folded) => {
        void apply(folded)
      },
    })

    async function loadAll() {
      const [trip, spots, entries] = await Promise.all([
        getTrip(tripId),
        listSpots(tripId, defaultSpotListQuery),
        listPlan(tripId),
        reloadKinds(tripId),
      ])
      if (closed) return
      refreshRef.current.setTrip(trip)
      refreshRef.current.replaceSpots(spots.spots, spots.total)
      refreshRef.current.setEntries(entries)
      emitUpdatesChanged()
    }

    async function apply(folded: FoldedChanges) {
      const resources = new Set(folded.resources)
      // R-81-06: a shift is one trip event, but it moves the plan and stays too
      if (folded.changes.some((event) => event.action === 'trip.shift')) {
        resources.add('plan')
      }
      try {
        if (resources.has('kind')) await reloadKinds(tripId)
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
        if (isNotFound(error)) refreshRef.current.onLostAccess()
        else if (polling) refreshRef.current.onPollError()
      }
    }

    function stopPoll() {
      polling = false
      if (pollTimer) window.clearInterval(pollTimer)
      pollTimer = 0
    }

    function startPoll() {
      if (polling || closed) return
      polling = true
      source?.close()
      source = null
      const tick = () => {
        void loadAll().catch((error: unknown) => {
          if (isNotFound(error)) refreshRef.current.onLostAccess()
          else refreshRef.current.onPollError()
        })
      }
      tick()
      pollTimer = window.setInterval(tick, pollMs)
    }

    function open() {
      if (closed || polling) return
      source?.close()
      const next = new EventSource(`/api/trips/${tripId}/events`)
      source = next
      next.onopen = () => {
        failures = 0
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
        void loadAll().catch((error: unknown) => {
          if (isNotFound(error)) refreshRef.current.onLostAccess()
        })
      })
      next.onerror = () => {
        if (next !== source || closed || polling) return
        source = null
        next.close()
        failures += 1
        if (failures >= failureLimit) {
          startPoll()
          return
        }
        window.setTimeout(() => {
          if (!closed && !polling) open()
        }, 250)
      }
    }

    function onVisibility() {
      if (document.hidden) {
        hiddenAt = Date.now()
        return
      }
      const away = hiddenAt != null && Date.now() - hiddenAt > hiddenLimitMs
      hiddenAt = null
      if (!away) return
      source?.close()
      source = null
      stopPoll()
      failures = 0
      void loadAll()
        .catch((error: unknown) => {
          if (isNotFound(error)) refreshRef.current.onLostAccess()
        })
        .finally(() => {
          if (!closed) open()
        })
    }

    document.addEventListener('visibilitychange', onVisibility)
    open()

    return () => {
      closed = true
      document.removeEventListener('visibilitychange', onVisibility)
      batcher.cancel()
      stopPoll()
      source?.close()
      source = null
    }
  }, [enabled, tripId])
}
