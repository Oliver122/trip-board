// The Herdr desktop app for the scripts in this folder (step 66). `hc` starts,
// reads and ends terminals; `herdr-app` only creates, names, lists and closes
// the spaces and tabs that show them. Everything takes the same `exec` as
// integrate.mjs, so tests replace both programs with stand-ins.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { URL } from 'node:url'

export const ROLES = JSON.parse(
  fs.readFileSync(new URL('./agents.json', import.meta.url), 'utf8'),
)
// These end with the agent that started them; the others outlive it.
const CHILDREN = ['worker', 'reporter']
const START_LIMIT_MS = 60_000
const POLL_MS = 1000

// Its message is one sentence for the user.
export class AppError extends Error {}

export function run(cmd, args, cwd, options = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  })
  return {
    ok: r.status === 0,
    out: r.stdout ?? '',
    err: r.stderr || r.error?.message || '',
    missing: r.error?.code === 'ENOENT',
  }
}

export const pause = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

const parse = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function hc(exec, ...args) {
  const r = exec('hc', args)
  if (r.missing)
    throw new AppError('hc is not installed or not in PATH (Herdr desktop app)')
  // Errors are JSON on stderr: {error: {kind, message, hint}}.
  return { ...r, error: r.ok ? null : (parse(r.err)?.error ?? {}) }
}

function hcJson(exec, ...args) {
  const r = hc(exec, ...args)
  const value = r.ok ? parse(r.out) : null
  if (!value)
    throw new AppError(
      `hc ${args[0]} failed: ${r.error?.message ?? (r.err || r.out).trim()}`,
    )
  return value
}

// All live terminals: {address, agent, cwd, name?, parent?, state, status?}.
// `status` is idle, working, done, blocked or error; plain programs have none.
export const terminals = (exec = run) =>
  hcJson(exec, 'ls', '--json').terminals.filter((t) => t.state === 'live')

// One terminal by address or name, null when there is none. Here `status` is
// an object: {state, msg, app} or null. `labels` has herdr.space, herdr.tab.
export function terminal(id, exec = run) {
  const r = hc(exec, 'get', id, '--json')
  if (r.error?.kind === 'not_found') return null
  const value = r.ok ? parse(r.out) : null
  if (!value)
    throw new AppError(`hc get failed: ${r.error?.message ?? r.err.trim()}`)
  return value
}

// The space this process runs in, null outside the desktop app.
export function callerSpace(exec = run, env = process.env) {
  if (!env.HC_TERMINAL_ID) return null
  return terminal(env.HC_TERMINAL_ID, exec)?.labels?.['herdr.space'] ?? null
}

// Ends a terminal and with it its tab. false when it was gone already.
export const endTerminal = (id, exec = run) => hc(exec, 'kill', id).ok

function app(exec, ...args) {
  const r = exec('herdr-app', args)
  const value = r.ok ? parse(r.out) : null
  if (!r.ok || value?.error) {
    const why = value?.error ?? parse(r.out)?.error ?? parse(r.err)?.error
    const text = typeof why === 'string' ? why : why?.message
    throw new AppError(
      `herdr-app ${args[0] === 'do' ? args[1] : args[0]} failed: ${text || (r.err || r.out).trim() || 'no answer'}`,
    )
  }
  return value
}

// {id, name, folder, tabs: [{id, name, terminals: [{terminal, name, status}]}]}.
// Throws an AppError when the window is closed.
export const spaces = (exec = run) => app(exec, 'ls').spaces

const command = (exec, name, args) =>
  app(exec, 'do', name, JSON.stringify(args))

// Opens a space in the background and returns its id.
export function openSpace({ name, folder }, exec = run) {
  const before = new Set(spaces(exec).map((s) => s.id))
  const made = command(exec, 'space.new', {
    ...{ name, folder, machine: '', focus: false },
  })
  const id =
    made?.space ??
    spaces(exec).find((s) => !before.has(s.id) && s.folder === folder)?.id
  if (!id) throw new AppError(`the space "${name}" did not open`)
  return id
}

// Ends the terminals in it too.
export const closeSpace = (id, exec = run) =>
  command(exec, 'space.close', { id, confirmed: true })

// Starts Claude in a new tab with `brief` as its first message and returns
// {name, terminal, space, tab, warning?} once it works. Throws an AppError;
// an agent that started but does not work keeps its terminal.
export function startAgent(
  { name, role, dir, space, brief, label = name },
  { exec = run, env = process.env, now = Date.now, wait = pause } = {},
) {
  if (!Object.hasOwn(ROLES, role))
    throw new AppError(
      `unknown role "${role}": use ${Object.keys(ROLES).join(', ')}`,
    )
  if (!/^[a-z0-9_-]{1,32}$/.test(name))
    throw new AppError(`"${name}" is no name: use 1-32 of a-z 0-9 - _`)
  if (!brief?.trim()) throw new AppError('the brief is empty')
  const target = space ?? callerSpace(exec, env)
  if (!target)
    throw new AppError(
      'not in a terminal of the Herdr desktop app: start it there or name a space',
    )
  const { model, effort, permissionMode } = ROLES[role]
  const tab = `tb${randomUUID().replaceAll('-', '')}`
  const started = hc(
    exec,
    ...['run', '--bg', '--json', '--name', name, '--cwd', dir],
    ...['--label', `herdr.space=${target}`, '--label', `herdr.tab=${tab}`],
    ...(CHILDREN.includes(role) ? [] : ['--no-parent', '--no-notify']),
    ...['--', 'claude', '--model', model, '--effort', effort],
    // After `--` a brief that starts with "-" is no option.
    ...['--permission-mode', permissionMode, '--', brief],
  )
  if (started.error?.kind === 'name_taken')
    throw new AppError(`a live terminal is already named ${name}`)
  const address = parse(started.out)?.address
  if (!started.ok || !address)
    throw new AppError(
      `hc run failed: ${started.error?.message ?? started.err.trim()}`,
    )

  const result = { name, terminal: address, space: target, tab }
  // Only cosmetic: the window may be closed, or shows the tab a moment later.
  for (let i = 0; ; i++) {
    try {
      command(exec, 'tab.rename', { id: tab, name: label })
      break
    } catch (error) {
      if (i === 4) {
        result.warning = `the tab of ${name} has no name: ${error.message}`
        break
      }
      wait(500)
    }
  }

  const fail = (what) => {
    throw new AppError(
      `${name} (${address}) ${what}: look with hc read ${address}`,
    )
  }
  const end = now() + START_LIMIT_MS
  for (;;) {
    const t = terminal(address, exec)
    const state = t?.status?.state
    if (!t || t.state !== 'live') fail('ended right after its start')
    if (state === 'blocked') fail('is blocked and waits for an answer')
    if (state === 'error') fail('reports an error')
    // A short first turn may be over before the first look.
    if (state === 'working' || state === 'done') return result
    if (now() >= end) fail('does not work after 60 s')
    wait(POLL_MS)
  }
}
