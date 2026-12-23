#!/usr/bin/env node
// Starts one Claude agent in a new tab of the Herdr desktop app (step 66).
// The work is startAgent of app.mjs; this is the command line around it.
//
//   pnpm req:agent <name> --role <role> [--dir <folder>] [--space <id>]
//                  [--brief <file>|-]
//
// The brief is the agent's first message: a file, or `-` for stdin. Prints
// {name, terminal, space, tab} as JSON once the agent works.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { AppError, ROLES, run, startAgent } from './app.mjs'

const USAGE = `usage: pnpm req:agent <name> --role <${Object.keys(ROLES).join('|')}> [--dir <folder>] [--space <id>] [--brief <file>|-]`

const OPTIONS = {
  role: { type: 'string' },
  dir: { type: 'string' },
  space: { type: 'string' },
  brief: { type: 'string' },
}

// Returns the exit code. Every part the outside world gives is injectable.
export function agent(
  argv,
  {
    exec = run,
    env = process.env,
    cwd = process.cwd(),
    readStdin = () => fs.readFileSync(0, 'utf8'),
    out = (text) => process.stdout.write(`${text}\n`),
    err = (text) => process.stderr.write(`${text}\n`),
    ...app
  } = {},
) {
  try {
    let parsed
    try {
      parsed = parseArgs({
        args: argv,
        options: OPTIONS,
        allowPositionals: true,
      })
    } catch (error) {
      throw new AppError(`${error.message.split('\n')[0]}. ${USAGE}`)
    }
    const { values, positionals } = parsed
    if (positionals.length !== 1 || !values.role)
      throw new AppError(
        positionals.length > 1
          ? `too many names. ${USAGE}`
          : `a name and --role are needed. ${USAGE}`,
      )
    let brief = ''
    if (values.brief === '-') brief = readStdin()
    else if (values.brief !== undefined) {
      try {
        brief = fs.readFileSync(values.brief, 'utf8')
      } catch {
        throw new AppError(`cannot read the brief ${values.brief}`)
      }
    }
    const result = startAgent(
      {
        name: positionals[0],
        role: values.role,
        dir: path.resolve(cwd, values.dir ?? '.'),
        space: values.space,
        brief,
      },
      { ...app, exec, env },
    )
    if (result.warning) err(`warning: ${result.warning}`)
    out(JSON.stringify(result))
    return 0
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    err(error.message)
    return 1
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = agent(process.argv.slice(2))
