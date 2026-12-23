// Git worktrees of this repository, for req:start, req:status, req:clean and
// req:doctor (step 66). Read-only.
import path from 'node:path'
import { run } from './app.mjs'

export const stepOf = (branch) => branch?.match(/^step-(\d\d)-/)?.[1] ?? null

// The main checkout first: {dir, head, branch, main, prunable}. `branch` is
// null for a detached worktree.
export function worktrees(cwd, exec = run) {
  const r = exec('git', ['worktree', 'list', '--porcelain'], cwd)
  if (!r.ok) throw new Error(`git worktree list: ${r.err.trim()}`)
  return r.out
    .trim()
    .split('\n\n')
    .map((block, i) => {
      const get = (key) => block.match(new RegExp(`^${key} (.*)$`, 'm'))?.[1]
      return {
        dir: get('worktree'),
        head: get('HEAD') ?? null,
        branch: get('branch')?.replace('refs/heads/', '') ?? null,
        main: i === 0,
        prunable: /^prunable/m.test(block),
      }
    })
}

// The folder of the main checkout, also when called in a worktree.
export const mainCheckout = (cwd, exec = run) => worktrees(cwd, exec)[0].dir

// The terminals whose folder is `dir` or below it.
export const terminalsIn = (dir, list) =>
  list.filter((t) => t.cwd === dir || t.cwd?.startsWith(dir + path.sep))
