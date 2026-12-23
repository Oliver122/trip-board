import { useCallback, useSyncExternalStore } from 'react'

/** A comment being rewritten; `original` is its text before the edit. */
export type CommentEdit = { id: string; text: string; original: string }

type Next<T> = T | ((current: T) => T)

/**
 * Text a person has typed but not sent (R-76-01, R-76-02). It lives in this
 * page's memory only: never in browser storage, never on the server, and gone
 * after a reload or a logout (R-76-05).
 */
const texts = new Map<string, string>()
const edits = new Map<string, CommentEdit>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function changed() {
  for (const listener of listeners) listener()
}

/** The unsent text of `key`; emptying it forgets it. */
export function useKeptText(
  key: `comment:${string}` | `update:${string}`,
): [string, (next: Next<string>) => void] {
  const text = useSyncExternalStore(subscribe, () => texts.get(key) ?? '')
  const setText = useCallback(
    (next: Next<string>) => {
      const value =
        typeof next === 'function' ? next(texts.get(key) ?? '') : next
      if (value === '') texts.delete(key)
      else texts.set(key, value)
      changed()
    },
    [key],
  )
  return [text, setText]
}

/** The comment being edited on a spot, kept while its section is collapsed. */
export function useCommentEdit(
  spotId: string,
): [CommentEdit | null, (next: Next<CommentEdit | null>) => void] {
  const edit = useSyncExternalStore(subscribe, () => commentEdit(spotId))
  const setEdit = useCallback(
    (next: Next<CommentEdit | null>) => {
      const value =
        typeof next === 'function' ? next(commentEdit(spotId)) : next
      if (value) edits.set(spotId, value)
      else edits.delete(spotId)
      changed()
    },
    [spotId],
  )
  return [edit, setEdit]
}

export function commentEdit(spotId: string): CommentEdit | null {
  return edits.get(spotId) ?? null
}

export function commentEditChanged(spotId: string | undefined): boolean {
  const edit = spotId ? edits.get(spotId) : undefined
  return edit != null && edit.text !== edit.original
}

export function dropCommentEdit(spotId: string) {
  if (edits.delete(spotId)) changed()
}

/** On logout: the next person on this page sees none of it (R-76-05). */
export function clearDrafts() {
  texts.clear()
  edits.clear()
  changed()
}
