export type MapProblem = 'tile' | 'worker' | null

/** MapLibre's message when a worker's `error` event fires (Dispatcher). */
const workerMessage = /worker failed to load/i

function isWorkerFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' && workerMessage.test(message)
}

/** A worker error before `load`: the worker did not start. */
export function isWorkerStartFailure(
  error: unknown,
  instanceLoaded: boolean,
): boolean {
  return !instanceLoaded && isWorkerFailure(error)
}

export function isTileFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as { message?: unknown; url?: unknown; status?: unknown }
  const message = typeof record.message === 'string' ? record.message : ''
  const url = typeof record.url === 'string' ? record.url : ''
  if (url.includes('openfreemap.org') || url.includes('.pbf')) return true
  if (typeof record.status === 'number' && record.status >= 400) return true
  return /failed to fetch|ajaxerror|network|load failed/i.test(message)
}

/**
 * The banner after an error. The worker text wins over a tile failure in either
 * order. A worker error after `load` came from a worker that had started (an
 * exception in it fires the same event), so it is not a start failure.
 */
export function nextProblem(
  current: MapProblem,
  error: unknown,
  instanceLoaded: boolean,
): MapProblem {
  if (isWorkerFailure(error)) return instanceLoaded ? current : 'worker'
  if (isTileFailure(error)) return current === 'worker' ? current : 'tile'
  return current
}
