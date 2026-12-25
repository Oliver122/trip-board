import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import { useTripData } from '../trips/trip-context'

/** Book, book with map, or the big pictures on a map that fills the page. */
type PhotobookView = 'book' | 'map' | 'pictures'

function viewOf(value: string | null): PhotobookView {
  return value === 'map' || value === 'pictures' ? value : 'book'
}

/**
 * The photobook's view, for the page and the layout (R-56-07, R-56-08,
 * R-57-01). `?view` is the reader's choice; placing a photo shows the map
 * without changing it, so it goes back by itself.
 */
export function usePhotoMap() {
  const [params, setParams] = useSearchParams()
  const { scene } = useTripData()
  const view = viewOf(params.get('view'))
  const setView = useCallback(
    (next: PhotobookView) =>
      setParams(
        (previous) => {
          const copy = new URLSearchParams(previous)
          if (next === 'book') copy.delete('view')
          else copy.set('view', next)
          return copy
        },
        { replace: true },
      ),
    [setParams],
  )
  const pictures = view === 'pictures'
  return {
    view,
    pictures,
    /** The map is open beside the book. */
    shown: view === 'map' || (!pictures && scene?.placing === true),
    setView,
  }
}
