// Which photo the viewer shows when the open one is gone (R-56-16). Pure.

/** The next id of the old order that still exists, else the previous one, else null. */
export function successorOf(
  oldOrder: string[],
  goneId: string,
  present: ReadonlySet<string>,
): string | null {
  const at = oldOrder.indexOf(goneId)
  if (at < 0) return null
  const exists = (id: string) => present.has(id)
  return (
    oldOrder.slice(at + 1).find(exists) ??
    oldOrder.slice(0, at).reverse().find(exists) ??
    null
  )
}
