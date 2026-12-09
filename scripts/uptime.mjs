/* global fetch, AbortSignal, setTimeout */
// Outside health check for the Uptime workflow (R-49-08).
// Exit 0 when /api/health answers 200 with db "ok"; exit 1 otherwise, and post
// one Discord message only when the previous completed run did not already fail.
import { fileURLToPath } from 'node:url'

const TRIES = 3
const HEALTH_TIMEOUT_MS = 10_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One health request. Returns `{ ok, status }` where status is a code or an error text. */
export async function checkOnce(origin) {
  try {
    const res = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })
    if (res.status !== 200) return { ok: false, status: `HTTP ${res.status}` }
    const body = await res.json().catch(() => null)
    if (body?.status === 'ok' && body?.db === 'ok')
      return { ok: true, status: 'HTTP 200' }
    return {
      ok: false,
      status: 'HTTP 200 but the body is not {status: "ok", db: "ok"}',
    }
  } catch (err) {
    return { ok: false, status: describeError(err) }
  }
}

export function describeError(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError')
    return 'timeout'
  const code = err?.cause?.code ?? err?.code
  if (code === 'ECONNREFUSED') return 'connection refused'
  return code ? String(code) : (err?.message ?? 'error')
}

/**
 * Post only when the previous completed run (not the current one, not cancelled
 * or skipped) succeeded, or when there is none. A previous failure already alerted.
 */
export function shouldPost(runs, currentRunId) {
  const previous = (runs ?? []).find(
    (run) =>
      String(run.id) !== String(currentRunId) &&
      run.conclusion !== 'cancelled' &&
      run.conclusion !== 'skipped',
  )
  return !previous || previous.conclusion === 'success'
}

export async function fetchRuns(env) {
  const url = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/uptime.yml/runs?status=completed&per_page=20`
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`GitHub API answered ${res.status}`)
  return (await res.json()).workflow_runs ?? []
}

async function readRevision(origin) {
  try {
    const res = await fetch(`${origin}/REVISION`, {
      signal: AbortSignal.timeout(5_000),
    })
    if (res.status !== 200) return null
    const sha = (await res.text()).trim()
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null
  } catch {
    return null
  }
}

export function buildMessage({
  status,
  origin,
  sha,
  runUrl,
  now = new Date(),
}) {
  return [
    '**Trip Board is down**',
    `Last status: ${status}`,
    `Time: ${now.toISOString().replace(/\.\d+Z$/, 'Z')} (UTC)`,
    `Site: ${origin}`,
    `Commit: ${sha ?? 'commit unknown'}`,
    `Run: ${runUrl}`,
  ].join('\n')
}

export async function main(env = process.env) {
  const origin = (env.WEB_ORIGIN ?? '').replace(/\/+$/, '')
  if (!origin) {
    console.error('WEB_ORIGIN is not set')
    return 1
  }
  const retryMs = Number(env.UPTIME_RETRY_MS ?? 30_000)

  let last = { ok: false, status: 'no try' }
  for (let i = 1; i <= TRIES; i++) {
    last = await checkOnce(origin)
    console.log(`try ${i}/${TRIES}: ${last.status}`)
    if (last.ok) return 0
    if (i < TRIES) await sleep(retryMs)
  }

  let post = true
  try {
    post = shouldPost(await fetchRuns(env), env.GITHUB_RUN_ID)
    if (!post)
      console.log('previous run already failed and alerted; not posting again')
  } catch (err) {
    console.log(`could not read previous runs (${err.message}); posting anyway`)
  }

  if (post) {
    const hook = env.ADMIN_DISCORD_WEBHOOK_URL
    if (!hook) {
      console.warn('ADMIN_DISCORD_WEBHOOK_URL is not set; no alert posted')
    } else {
      const content = buildMessage({
        status: last.status,
        origin,
        sha: await readRevision(origin),
        runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
      })
      try {
        const res = await fetch(hook, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ content }),
          signal: AbortSignal.timeout(10_000),
        })
        console.log(
          res.ok
            ? 'alert posted'
            : `alert not posted: webhook answered ${res.status}`,
        )
      } catch (err) {
        // never print the webhook URL
        console.warn(`alert not posted: ${describeError(err)}`)
      }
    }
  }
  return 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
