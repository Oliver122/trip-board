import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'

/** A day page in the coordinates of the scrolled content. */
type Section = { key: string; top: number; height: number }

/** What is at the top of the view: a day, or the cover above the first one. */
type Anchor = { key: string | null; share: number }

type Reveal = { id: string; instant: boolean; focus: boolean }

/** A page counts as at the top a few px early, scroll positions are rounded. */
const tolerance = 4
/** The width where nothing can be measured (tests). */
const fallbackWidth = 640

/** The last page at or above the top of the view, else the first (R-56-06). */
export function currentDayOf(
  sections: Section[],
  scrollTop: number,
): string | null {
  const passed = sections.filter((item) => item.top <= scrollTop + tolerance)
  return (passed[passed.length - 1] ?? sections[0])?.key ?? null
}

export function anchorOf(sections: Section[], scrollTop: number): Anchor {
  const passed = sections.filter((item) => item.top <= scrollTop + tolerance)
  const section = passed[passed.length - 1]
  if (section) {
    return {
      key: section.key,
      share: section.height ? (scrollTop - section.top) / section.height : 0,
    }
  }
  const first = sections[0]?.top ?? 0
  return { key: null, share: first ? scrollTop / first : 0 }
}

/** Where the anchor is in a new layout; null when its day is gone. */
export function scrollTopFor(
  anchor: Anchor,
  sections: Section[],
): number | null {
  if (anchor.key === null) return anchor.share * (sections[0]?.top ?? 0)
  const section = sections.find((item) => item.key === anchor.key)
  return section ? section.top + anchor.share * section.height : null
}

function topIn(scroller: HTMLElement, element: Element): number {
  return (
    element.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop
  )
}

function sectionsOf(scroller: HTMLElement): Section[] {
  const prefix = 'book-day-'
  return [
    ...scroller.querySelectorAll<HTMLElement>(
      `section[data-testid^="${prefix}"]`,
    ),
  ].map((element) => ({
    key: element.dataset.testid!.slice(prefix.length),
    top: topIn(scroller, element),
    height: element.getBoundingClientRect().height,
  }))
}

/** Only the book's own scroller moves, never an ancestor (R-56-06). */
function scrollBook(scroller: HTMLElement, top: number, instant: boolean) {
  const reduced =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({
      top,
      behavior: instant || reduced ? 'instant' : 'smooth',
    })
  } else scroller.scrollTop = top
}

/**
 * Width, current day and every scroll of the book (R-56-06, R-56-07, R-56-09).
 * `measureRef` is an element of no height that spans the content width.
 */
export function useBookScroll(dayKeys: string) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(() =>
    typeof ResizeObserver === 'undefined' ? fallbackWidth : 0,
  )
  const [currentDay, setCurrentDay] = useState<string | null>(null)
  const anchor = useRef<Anchor>({ key: null, share: 0 })
  const waiting = useRef<Reveal | null>(null)
  const frame = useRef(0)

  const read = useCallback(() => {
    const scroller = scrollerRef.current
    // A hidden book keeps what was read before.
    if (!scroller || scroller.clientHeight === 0) return
    const sections = sectionsOf(scroller)
    anchor.current = anchorOf(sections, scroller.scrollTop)
    setCurrentDay(currentDayOf(sections, scroller.scrollTop))
  }, [])

  const perform = useCallback(() => {
    const scroller = scrollerRef.current
    const target = waiting.current
    // Hidden behind the map on a phone: it waits until the book is back.
    if (!scroller || !target || scroller.clientHeight === 0) return
    waiting.current = null
    const tile = document.getElementById(`book-tile-${target.id}`)
    if (!tile) return
    const box = tile.getBoundingClientRect()
    scrollBook(
      scroller,
      topIn(scroller, tile) - (scroller.clientHeight - box.height) / 2,
      target.instant,
    )
    if (!target.focus) return
    const button =
      tile.querySelector<HTMLElement>(
        `[data-testid="book-photo-${target.id}"]`,
      ) ?? tile.querySelector('button')
    button?.focus({ preventScroll: true })
  }, [])

  // Two frames: a closing dialog has given the focus back and a new width is
  // laid out by then.
  const performSoon = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(perform)
    })
  }, [perform])

  const reveal = useCallback(
    (id: string, options?: { instant?: boolean; focus?: boolean }) => {
      waiting.current = {
        id,
        instant: options?.instant ?? false,
        focus: options?.focus ?? false,
      }
      performSoon()
    },
    [performSoon],
  )

  const goToDay = useCallback((key: string) => {
    const scroller = scrollerRef.current
    const heading = document.getElementById(`book-day-title-${key}`)
    const section = heading?.closest('section')
    if (!scroller || !heading || !section) return
    waiting.current = null
    scrollBook(scroller, topIn(scroller, section), false)
    heading.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    let pending = 0
    const onScroll = () => {
      if (pending) return
      pending = requestAnimationFrame(() => {
        pending = 0
        read()
      })
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(pending)
      cancelAnimationFrame(frame.current)
    }
  }, [read])

  useEffect(() => {
    const scroller = scrollerRef.current
    const measure = measureRef.current
    if (!scroller || !measure || typeof ResizeObserver === 'undefined') return
    let last = { width: 0, height: 0 }
    const observer = new ResizeObserver(() => {
      const size = { width: measure.clientWidth, height: scroller.clientHeight }
      // Hidden: keep the last width and the anchor.
      if (size.width === 0 || size.height === 0) {
        last = { width: 0, height: 0 }
        return
      }
      if (size.width === last.width && size.height === last.height) return
      last = size
      const kept = anchor.current
      flushSync(() => setWidth(size.width))
      if (waiting.current) {
        performSoon()
        return
      }
      const top = scrollTopFor(kept, sectionsOf(scroller))
      if (top !== null) scroller.scrollTop = top
      read()
    })
    observer.observe(scroller)
    observer.observe(measure)
    return () => observer.disconnect()
  }, [performSoon, read])

  useLayoutEffect(() => {
    read()
  }, [dayKeys, width, read])

  return { scrollerRef, measureRef, width, currentDay, goToDay, reveal }
}
