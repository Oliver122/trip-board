import type { Spot, SpotListQuery } from '@tripboard/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isAuth } from '../api/http'
import { reportRefetchFailed } from '../live/bus'
import { listSpots } from './client'

const noSpots: Spot[] = []

export type SpotListLoad = 'ready' | 'loading' | 'error'

/** True when the API has to filter or sort, so the trip's own list is not enough. */
function needsRemoteList(query: SpotListQuery): boolean {
  return (
    query.q.trim().length > 0 ||
    query.cat.length > 0 ||
    query.status !== 'all' ||
    query.by != null ||
    query.entry != null ||
    query.sort !== 'scheduled'
  )
}

/**
 * The spots the board shows: the trip's list, or with a search, filter or
 * other sort order the API's result for it. The result is fetched again when
 * the query or `revision` (the trip's list was replaced) changes and on
 * `refetch`; until the answer is there the previous list stays (R-72-01..04).
 */
export function useSpotList({
  tripId,
  query,
  allSpots,
  revision,
  onAuthError,
}: {
  tripId: string
  query: SpotListQuery
  allSpots: Spot[]
  revision: number
  onAuthError: () => void
}) {
  const remote = needsRemoteList(query)
  const [result, setResult] = useState<Spot[] | null>(null)
  const [status, setStatus] = useState<SpotListLoad>(
    remote ? 'loading' : 'ready',
  )
  // Opened from a filtered link there is no previous list to keep.
  const [hasList, setHasList] = useState(!remote)
  const [attempt, setAttempt] = useState(0)
  const refetch = useCallback(() => setAttempt((value) => value + 1), [])
  const queryRef = useRef(query)
  queryRef.current = query
  const seenRevision = useRef(revision)
  const filterKey = `${query.q}\n${query.cat.join(',')}\n${query.status}\n${query.by ?? ''}\n${query.entry ?? ''}\n${query.sort}`

  useEffect(() => {
    const live = seenRevision.current !== revision
    seenRevision.current = revision
    if (!remote) {
      setResult(null)
      setStatus('ready')
      setHasList(true)
      return
    }
    const controller = new AbortController()
    setStatus('loading')
    void listSpots(tripId, queryRef.current, controller.signal)
      .then((answer) => {
        // An answer that was already here when a newer request began.
        if (controller.signal.aborted) return
        setResult(answer.spots)
        setStatus('ready')
        setHasList(true)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (isAuth(error)) {
          onAuthError()
          return
        }
        setStatus('error')
        // After a live change it is tried again without a click (R-71-04).
        if (live) reportRefetchFailed(error)
      })
    return () => controller.abort()
  }, [attempt, filterKey, onAuthError, remote, revision, tripId])

  const pending = remote && !hasList
  return {
    spots: !remote ? allSpots : pending ? noSpots : (result ?? allSpots),
    status,
    /** No list to show yet. */
    pending,
    /** The API's result, null while the trip's own list is shown. */
    result,
    setResult,
    refetch,
  }
}
