import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin, Rollup } from 'vite'

const placeholder = 'const build = { core: [], files: [] }'

/**
 * The files the service worker keeps (R-84-01). `core` is what the trip pages
 * need to start: the entry with its static imports and styles, the store of
 * saved trips and the woff2 fonts. Everything else (map, admin, photobook) is
 * only kept once it was used.
 */
export function appFiles(bundle: Rollup.OutputBundle): {
  core: string[]
  files: string[]
} {
  const core = new Set<string>()
  const add = (name: string) => {
    const chunk = bundle[name]
    if (core.has(name) || chunk?.type !== 'chunk') return
    core.add(name)
    for (const css of chunk.viteMetadata?.importedCss ?? []) core.add(css)
    chunk.imports.forEach(add)
  }
  const names = Object.keys(bundle).filter((name) => name.startsWith('assets/'))
  for (const name of names) {
    const file = bundle[name]
    if (file?.type === 'chunk') {
      const offline = file.facadeModuleId?.includes('/src/offline/')
      if (file.isEntry || offline) add(name)
    } else if (name.endsWith('.woff2')) core.add(name)
  }
  const paths = (list: Iterable<string>) =>
    [...list].map((name) => `/${name}`).sort()
  return { core: paths(core), files: paths(names) }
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
