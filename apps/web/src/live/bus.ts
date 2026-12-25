import type { Trip } from '@tripboard/shared'
import { isAuth, isNotFound } from '../api/http'

const memberListeners = new Set<(members?: Trip['members']) => void>()

export function onMembersRefresh(
  listener: (members?: Trip['members']) => void,
): () => void {
  memberListeners.add(listener)
  return () => memberListeners.delete(listener)
}

export function emitMembersRefresh(members?: Trip['members']): void {
  for (const listener of memberListeners) listener(members)
}

const failureListeners = new Set<() => void>()

/** A part of the page could not refetch what a live signal asked for. */
export function onRefetchFailed(listener: () => void): () => void {
  failureListeners.add(listener)
  return () => failureListeners.delete(listener)
}

/**
 * Asks for another full refetch (R-71-04). A lost session or trip is not
 * tried again.
 */
export function reportRefetchFailed(error: unknown): void {
  if (isAuth(error) || isNotFound(error)) return
  for (const listener of failureListeners) listener()
}
