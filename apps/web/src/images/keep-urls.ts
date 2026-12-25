type Signed = { id: string; url: string; zoom: { url: string } | null }

const spareSeconds = 5 * 60

function lasts(url: string): boolean {
  const exp = Number(/[?&]exp=(\d+)/.exec(url)?.[1] ?? 0)
  return exp - Date.now() / 1000 > spareSeconds
}

/**
 * A refetched list, with the signed addresses this page already shows while
 * they last: every answer signs new ones, and each new one is a new download
 * (a poll would load all photos again every 15 s).
 */
export function keepUrls<T extends Signed>(current: T[], next: T[]): T[] {
  const held = new Map(current.map((row) => [row.id, row]))
  return next.map((row) => {
    const mine = held.get(row.id)
    if (!mine) return row
    return {
      ...row,
      url: lasts(mine.url) ? mine.url : row.url,
      zoom:
        row.zoom && mine.zoom && lasts(mine.zoom.url) ? mine.zoom : row.zoom,
    }
  })
}
