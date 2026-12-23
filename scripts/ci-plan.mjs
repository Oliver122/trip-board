// The first CI job (R-65-03): decides which e2e jobs run. A pull request to
// a branch other than main runs only what its change can affect; everything
// else, and every failed comparison, runs the full matrix.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { affected, parseNameStatus } from './ci-affected.mjs'

const MAX_SINGLE_CHROMIUM = 15

const job = (project, browser, shard, specs = '') => ({
  project,
  browser,
  ...(shard ? { shard } : {}),
  specs,
})

// C-OPS-21: every browser is split over separate runners. WebKit is the
// slowest and gets four; Firefox runs one worker per job and gets three.
const fullMatrix = () => [
  job('chromium', 'chromium', '1/2'),
  job('chromium', 'chromium', '2/2'),
  job('firefox', 'firefox', '1/3'),
  job('firefox', 'firefox', '2/3'),
  job('firefox', 'firefox', '3/3'),
  job('webkit', 'webkit', '1/4'),
  job('webkit', 'webkit', '2/4'),
  job('webkit', 'webkit', '3/4'),
  job('webkit', 'webkit', '4/4'),
  job('mobile', 'chromium'),
]

const full = (reason) => ({
  mode: 'full',
  reason,
  specs: [],
  image: true,
  matrix: { include: fullMatrix() },
})

// select() returns the result of affected() for the pull request's changes
// and throws when the comparison is not possible.
export function plan({ event, baseRef, select }) {
  if (event !== 'pull_request') return full(`${event}: everything runs`)
  if (!baseRef || baseRef === 'main') {
    return full('pull request to main: everything runs')
  }
  let picked
  try {
    picked = select()
  } catch (error) {
    return full(
      `comparison failed (${error.message.split('\n')[0]}): everything runs`,
    )
  }
  const { specs, changedSpecs, image } = picked
  if (specs.length === 0) return full('no spec selected: everything runs')

  const all = specs.join(' ')
  const changed = changedSpecs.join(' ')
  const include = []
  if (specs.length <= MAX_SINGLE_CHROMIUM) {
    include.push(job('chromium', 'chromium', '', all))
  } else {
    for (const n of [1, 2, 3])
      include.push(job('chromium', 'chromium', `${n}/3`, all))
  }
  include.push(job('mobile', 'chromium', '', all))
  if (changed) {
    include.push(job('firefox', 'firefox', '', changed))
    include.push(job('webkit', 'webkit', '', changed))
  }
  return {
    mode: 'affected',
    reason: `pull request to ${baseRef}: ${picked.reason}`,
    specs,
    image: Boolean(image),
    matrix: { include },
  }
}

function selectFromGit({ baseSha }) {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (!baseSha) throw new Error('no base commit')
  const mergeBase = git('merge-base', baseSha, 'HEAD').trim()
  const changes = parseNameStatus(
    git('diff', '--name-status', '-M', mergeBase, 'HEAD'),
  )
  const files = git('ls-files').split('\n').filter(Boolean)
  const config = JSON.parse(fs.readFileSync('e2e/affected.json', 'utf8'))
  return affected({ changes, files, config })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const baseSha = process.env.BASE_SHA
  const result = plan({
    event: process.env.EVENT_NAME,
    baseRef: process.env.BASE_REF,
    select: () => selectFromGit({ baseSha }),
  })
  const lines = [
    '## CI plan',
    '',
    `- Mode: \`${result.mode}\``,
    `- Reason: ${result.reason}`,
    `- Image: ${result.image}`,
    `- e2e jobs: ${result.matrix.include.length}`,
    '',
    '### Selected specs',
    '',
    ...(result.specs.length
      ? result.specs.map((spec) => `- \`${spec}\``)
      : ['All specs.']),
  ]
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`)
  } else {
    console.log(lines.join('\n'))
  }
  const outputs = [
    `mode=${result.mode}`,
    `image=${result.image}`,
    `matrix=${JSON.stringify(result.matrix)}`,
  ].join('\n')
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${outputs}\n`)
  } else {
    console.log(outputs)
  }
}
