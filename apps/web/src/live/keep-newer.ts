type Versioned = { id: string; updatedAt: string }

/**
 * The rows of a list answer, but a row this page already holds in a newer
 * version stays: an answer read before a save can arrive after it, and the
 * page's own save sends it no live change that would correct the row.
 */
export function keepNewer<T extends Versioned>(current: T[], next: T[]): T[] {
  const held = new Map(current.map((row) => [row.id, row]))
  return next.map((row) => {
    const mine = held.get(row.id)
    return mine && Date.parse(mine.updatedAt) > Date.parse(row.updatedAt)
      ? mine
      : row
  })
}
