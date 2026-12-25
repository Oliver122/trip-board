/**
 * Scrolls the discussion to the top of its panel and keeps it there while the
 * content above it, such as the photos, still loads and grows. No browser does
 * that by itself here: they hold what is at the top of the view at best, and
 * that is above the photos. It ends for good once the person scrolls, types or
 * clicks, so nobody is pulled back.
 * Returns the function that ends it.
 */
export function keepInView(section: HTMLElement): () => void {
  const scroller = section.closest<HTMLElement>('[data-modal-body]')
  section.scrollIntoView({ block: 'start' })
  if (!scroller || typeof ResizeObserver === 'undefined') return () => undefined

  const measure = () => ({
    top: scroller.scrollTop,
    content: scroller.scrollHeight,
    height: scroller.clientHeight,
  })
  let placed = measure()

  const resize = new ResizeObserver(() => {
    section.scrollIntoView({ block: 'start' })
    placed = measure()
  })
  // Observing a child reports its size at once, so a new one counts too.
  const observeContent = () => {
    for (const child of scroller.children) resize.observe(child)
  }
  const children = new MutationObserver(observeContent)
  observeContent()
  children.observe(scroller, { childList: true })

  // A move in an unchanged layout is the person's, for example with the
  // scrollbar, which not every browser reports as a pointer event.
  const onScroll = () => {
    const now = measure()
    if (now.content !== placed.content || now.height !== placed.height) return
    if (Math.abs(now.top - placed.top) > 1) stop()
  }
  const actions = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
  const options = { capture: true, passive: true }

  function stop() {
    resize.disconnect()
    children.disconnect()
    scroller?.removeEventListener('scroll', onScroll)
    for (const name of actions) document.removeEventListener(name, stop, true)
  }

  scroller.addEventListener('scroll', onScroll)
  for (const name of actions) document.addEventListener(name, stop, options)
  return stop
}
