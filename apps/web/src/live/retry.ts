const firstMs = 1000
const maxMs = 30_000

/** Runs `run` again after a wait that doubles from 1 s to 30 s (R-71-02, R-71-04). */
export function createRetry(run: () => void) {
  let wait = firstMs
  let timer = 0
  let last = 0

  function cancel() {
    window.clearTimeout(timer)
  }

  return {
    /** A `fixed` wait does not make the next one longer. */
    schedule(fixed?: number) {
      cancel()
      // A failure long after the last one starts over.
      if (Date.now() - last > 3 * maxMs) wait = firstMs
      last = Date.now()
      timer = window.setTimeout(run, fixed ?? wait)
      if (fixed === undefined) wait = Math.min(wait * 2, maxMs)
    },
    cancel,
    reset() {
      cancel()
      wait = firstMs
    },
  }
}
