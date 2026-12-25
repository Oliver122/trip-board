import { useEffect, useRef } from 'react'

const retryMs = 10_000

/**
 * While saved data is on screen, loads fresh data as soon as that works again
 * (R-84-05): when the browser is back online, when the app comes to the front,
 * and every 10 seconds, because `online` can come early or not at all. One
 * attempt runs at a time.
 */
export function useReconnect(
  active: boolean,
  retry: (signal: AbortSignal) => Promise<void>,
) {
  const retryRef = useRef(retry)
  retryRef.current = retry
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let busy = false
    const run = () => {
      if (busy || document.hidden) return
      busy = true
      void retryRef.current(controller.signal).finally(() => {
        busy = false
      })
    }
    window.addEventListener('online', run)
    document.addEventListener('visibilitychange', run)
    const timer = window.setInterval(run, retryMs)
    return () => {
      controller.abort()
      window.removeEventListener('online', run)
      document.removeEventListener('visibilitychange', run)
      window.clearInterval(timer)
    }
  }, [active])
}
