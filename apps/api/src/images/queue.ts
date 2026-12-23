/** R-63-05: runs the tasks one after another, in the order they arrive. */
export function oneAtATime() {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const turn = tail.then(task)
    tail = turn.catch(() => undefined)
    return turn
  }
}
