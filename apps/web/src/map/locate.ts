type LocateOutcome =
  | { kind: 'position'; lng: number; lat: number }
  | {
      kind: 'error'
      key: 'board.locateInsecure' | 'board.locateDenied' | 'board.locateFailed'
    }

type LocateEnv = {
  isSecureContext: boolean
  geolocation?: Pick<Geolocation, 'getCurrentPosition'> | undefined
}

/** Asks for the position once and always answers with a position or the toast key to show (R-55-04). */
export function locate(env: LocateEnv): Promise<LocateOutcome> {
  if (!env.isSecureContext) {
    return Promise.resolve({ kind: 'error', key: 'board.locateInsecure' })
  }
  const geolocation = env.geolocation
  if (!geolocation) {
    return Promise.resolve({ kind: 'error', key: 'board.locateFailed' })
  }
  return new Promise((resolve) => {
    try {
      geolocation.getCurrentPosition(
        (position) =>
          resolve({
            kind: 'position',
            lng: position.coords.longitude,
            lat: position.coords.latitude,
          }),
        (error) =>
          resolve({
            kind: 'error',
            key: error.code === 1 ? 'board.locateDenied' : 'board.locateFailed',
          }),
        { timeout: 10000 },
      )
    } catch {
      resolve({ kind: 'error', key: 'board.locateFailed' })
    }
  })
}

/** The map eases to the position at zoom 12 or closer, never zooming out. */
export function locateZoom(current: number): number {
  return Math.max(current, 12)
}
