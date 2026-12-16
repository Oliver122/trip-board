import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import { useTripData } from '../trips/trip-context'

/**
 * The photobook's map, for the page and the layout (R-56-07, R-56-08).
 * `?view=map` is the reader's choice; placing a photo shows the map without
 * changing it, so it goes back by itself.
 */
export function usePhotoMap() {
  const [params, setParams] = useSearchParams()
  const { scene } = useTripData()
  const requested = params.get('view') === 'map'
  const setOpen = useCallback(
    (open: boolean) =>
      setParams(
        (previous) => {
          const copy = new URLSearchParams(previous)
          if (open) copy.set('view', 'map')
          else copy.delete('view')
          return copy
        },
        { replace: true },
      ),
    [setParams],
  )
  return { requested, shown: requested || scene?.placing === true, setOpen }
}
