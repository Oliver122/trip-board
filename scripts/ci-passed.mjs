import { fileURLToPath } from 'node:url'

const TEST_JOBS = ['static', 'build', 'e2e', 'e2e-report']

// needs = the workflow's `toJson(needs)`. Returns the jobs that make CI fail.
// A push to main may skip the four test jobs when pr-verified proved the
// commit equals a green pull request run (step 36). pr-verified only runs for
// a push to main (step 65), so it may be skipped everywhere else. The image
// may be skipped only in the affected mode when plan says it is not needed
// (R-65-05). Everything else that is skipped, cancelled or failed fails.
export function ciPassed({ event, ref, needs }) {
  const jobs = Object.entries(needs)
  const mainPush = event === 'push' && ref === 'refs/heads/main'
  const plan = needs.plan?.outputs ?? {}
  const imageMaySkip =
    plan.mode === 'affected' && String(plan.image) === 'false'
  const verifiedPush =
    mainPush &&
    needs['pr-verified']?.result === 'success' &&
    needs['pr-verified'].outputs?.verified === 'true'
  const bad = jobs.filter(([name, job]) => {
    if (name === 'pr-verified' && !mainPush)
      return job.result !== 'success' && job.result !== 'skipped'
    if (name === 'image' && imageMaySkip)
      return job.result !== 'success' && job.result !== 'skipped'
    if (verifiedPush && TEST_JOBS.includes(name))
      return job.result !== 'skipped'
    return job.result !== 'success'
  })
  if (!needs.plan) bad.unshift(['plan', { result: 'missing' }])
  return {
    ok: bad.length === 0,
    bad: bad.map(([name, job]) => [name, job.result]),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ok, bad } = ciPassed({
    event: process.env.EVENT_NAME,
    ref: process.env.REF,
    needs: JSON.parse(process.env.NEEDS || '{}'),
  })
  if (!ok) {
    console.error('ci-passed requires every job to succeed:')
    for (const [name, result] of bad) console.error(`${name}: ${result}`)
    process.exit(1)
  }
}
