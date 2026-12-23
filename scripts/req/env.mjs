// The .env of a step's worktree (step 66): its values, ports, database and
// buckets. Nothing here prints a value of the file.
import fs from 'node:fs'
import path from 'node:path'
import { URL } from 'node:url'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
const LINE = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/

function value(raw) {
  const quoted = raw.match(/^(['"`])(.*?)\1/)
  return quoted ? quoted[2] : raw.replace(/(^|\s)#.*$/, '').trim()
}

export function parseEnv(text) {
  const env = {}
  for (const line of text.split(/\r?\n/)) {
    const [, key, raw] = line.match(LINE) ?? []
    if (key) env[key] = value(raw)
  }
  return env
}

// {} when the folder has no .env.
export function readEnv(dir) {
  try {
    return parseEnv(fs.readFileSync(path.join(dir, '.env'), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

export const stepDatabase = (step) => `tripboard_s${step}`
export const stepBucket = (step) => `tripboard-s${step}`
// The app's bucket of a step and those of its API tests, whose names end in
// the database name (apps/api/src/images/test-bucket.ts).
export const isStepBucket = (name, step) =>
  name === stepBucket(step) || name.endsWith(`-${stepBucket(step)}`)

export function databaseName(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.slice(1))
  } catch {
    return ''
  }
}

export function isLoopback(url) {
  try {
    return LOOPBACK.has(new URL(url).hostname)
  } catch {
    return false
  }
}

export const stepPorts = (step) => ({
  web: 5200 + Number(step),
  api: 4200 + Number(step),
})

// Values of the environment win over the file, then today's defaults.
export const ports = (env, file = {}) => ({
  web: Number(env.WEB_PORT || file.WEB_PORT || 5180),
  api: Number(env.API_PORT || file.API_PORT || 4080),
})

// The text of the main checkout's .env for step NN: only the step's own values
// differ. Throws, without naming a value, when a service is not on this machine.
export function stepEnv(text, step) {
  const main = parseEnv(text)
  for (const key of ['DATABASE_URL', 'S3_ENDPOINT'])
    if (!isLoopback(main[key] ?? (key === 'S3_ENDPOINT' && 'http://localhost')))
      throw new Error(`${key} of the main .env is not on a loopback host`)
  const { web, api } = stepPorts(step)
  const url = new URL(main.DATABASE_URL)
  url.pathname = `/${stepDatabase(step)}`
  const origin = new URL(main.WEB_ORIGIN || 'http://127.0.0.1')
  origin.port = String(web)
  const own = {
    DATABASE_URL: url.href,
    S3_BUCKET: stepBucket(step),
    WEB_PORT: String(web),
    API_PORT: String(api),
    WEB_ORIGIN: origin.origin,
    COMPOSE_PROJECT_NAME: 'trip-board',
  }
  const lines = text.replace(/\n$/, '').split('\n')
  const seen = new Set()
  const out = lines.map((line) => {
    const key = line.match(LINE)?.[1]
    if (!key || !Object.hasOwn(own, key)) return line
    seen.add(key)
    return `${key}=${own[key]}`
  })
  for (const [key, v] of Object.entries(own))
    if (!seen.has(key)) out.push(`${key}=${v}`)
  return `${out.join('\n')}\n`
}
