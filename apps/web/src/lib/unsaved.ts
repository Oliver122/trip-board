import { useEffect } from 'react'

let open = 0

/** Marks a draft as unsaved while `unsaved` is true, for `hasUnsaved`. */
export function useUnsaved(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return
    open += 1
    return () => {
      open -= 1
    }
  }, [unsaved])
}

/** A reload would lose what someone typed (R-73-02). */
export function hasUnsaved() {
  return open > 0
}
