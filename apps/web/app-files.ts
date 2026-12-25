import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin, Rollup } from 'vite'

const placeholder = 'const build = { core: [], trip: [], files: [] }'
const store = /\/src\/offline\//
const tripPages = /\/src\/pages\/(Board|Schedule)Page\./

/**
 * The files the service worker keeps (R-84-01), each script with its static
 * imports and styles. `core` is what the app needs to start: the entry, the
 * store of saved trips and the woff2 fonts. `trip` is what a saved trip needs
 * on top: the board and the schedule, which load on demand (C-APP-45).
 * Everything else (map, admin, photobook) is only kept once it was used.
 */
export function appFiles(bundle: Rollup.OutputBundle): {
  core: string[]
  trip: string[]
  files: string[]
} {
  const core = new Set<string>()
  const trip = new Set<string>()
  const add = (list: Set<string>, name: string) => {
    const chunk = bundle[name]
    if (list.has(name) || chunk?.type !== 'chunk') return
    list.add(name)
    for (const css of chunk.viteMetadata?.importedCss ?? []) list.add(css)
    for (const imported of chunk.imports) add(list, imported)
  }
  const names = Object.keys(bundle).filter((name) => name.startsWith('assets/'))
  for (const name of names) {
    const file = bundle[name]
    if (file?.type === 'chunk') {
      const source = file.facadeModuleId ?? ''
      if (file.isEntry || store.test(source)) add(core, name)
      else if (tripPages.test(source)) add(trip, name)
    } else if (name.endsWith('.woff2')) core.add(name)
  }
  const paths = (list: string[]) => list.map((name) => `/${name}`).sort()
  return {
    core: paths([...core]),
    trip: paths([...trip].filter((name) => !core.has(name))),
    files: paths(names),
  }
}

/** Writes the file lists of a build into its copy of `public/sw.js`. */
export function appFilesPlugin(): Plugin {
  let publicDir = ''
  return {
    name: 'app-files',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir
    },
    writeBundle(options, bundle) {
      const source = readFileSync(join(publicDir, 'sw.js'), 'utf8')
      if (!source.includes(placeholder)) {
        throw new Error('public/sw.js has no place for the file lists')
      }
      writeFileSync(
        join(options.dir ?? 'dist', 'sw.js'),
        source.replace(
          placeholder,
          () => `const build = ${JSON.stringify(appFiles(bundle))}`,
        ),
      )
    },
  }
}
