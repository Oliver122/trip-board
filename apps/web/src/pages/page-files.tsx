import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { useMatch } from 'react-router'
import { usePhoneView } from '../components/phone/use-phone'
import { LoadingState, PanelSkeleton } from '../components/states'
import { useDataSaver } from '../lib/data-saver'
import { useSession } from '../session'

/**
 * R-74-01: a page in a file of its own, outside the first load (C-OPS-17). A
 * file that is already here renders at once, without a flash of `loading`; one
 * that failed is asked for again the next time the page opens.
 */
export function pageFile(
  load: () => Promise<ComponentType>,
  loading: ReactNode,
) {
  let loaded: ComponentType | undefined
  const fetchPage = async () => (loaded ??= await load())
  function Page() {
    const [Shown] = useState<ComponentType>(
      () => loaded ?? lazy(async () => ({ default: await fetchPage() })),
    )
    return (
      <Suspense fallback={loading}>
        <Shown />
      </Suspense>
    )
  }
  return {
    Page,
    // Only a head start: a failure shows when the page itself opens.
    preload: () => void fetchPage().catch(() => undefined),
  }
}

const board = pageFile(
  () => import('./BoardPage').then((m) => m.BoardPage),
  <BoardLoading />,
)
const schedule = pageFile(
  () => import('./SchedulePage').then((m) => m.SchedulePage),
  <PanelSkeleton />,
)
const settings = pageFile(
  () => import('./TripSettingsPage').then((m) => m.TripSettingsPage),
  <div className="p-8" data-testid="page-loading">
    <LoadingState />
  </div>,
)

export const BoardPage = board.Page
export const SchedulePage = schedule.Page
export const TripSettingsPage = settings.Page

// The phone's map view has no panel, so there is nothing to hold a place for.
function BoardLoading() {
  const { phone, view } = usePhoneView()
  return phone && view === 'map' ? null : <PanelSkeleton />
}

/**
 * R-74-03: starts the page files from the address, next to the trip data
 * instead of after it, and the board's from the trip list. Low data loads only
 * the page that is opened.
 */
export function PageFilePreloader() {
  const { on: lowData } = useDataSaver()
  const { status } = useSession()
  const list = useMatch('/trips') !== null && status === 'ready'
  const trip = useMatch('/trips/:id/*') !== null
  const onBoard = useMatch('/trips/:id') !== null
  const onSchedule = useMatch('/trips/:id/schedule') !== null
  const onSettings = useMatch('/trips/:id/settings') !== null
  const wantBoard = onBoard || (!lowData && (trip || list))
  const wantSchedule = onSchedule || (!lowData && trip)

  useEffect(() => {
    if (wantBoard) board.preload()
  }, [wantBoard])
  useEffect(() => {
    if (wantSchedule) schedule.preload()
  }, [wantSchedule])
  useEffect(() => {
    if (onSettings) settings.preload()
  }, [onSettings])
  return null
}
