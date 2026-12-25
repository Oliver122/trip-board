import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// R-49-01: find apps/api from src/db/ (source) or dist/ (esbuild bundle).
function findApiDir(start: string): string {
  let dir = start
  for (;;) {
    const manifest = join(dir, 'package.json')
    if (existsSync(join(dir, 'drizzle')) && existsSync(manifest)) {
      const name = (
        JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }
      ).name
      if (name === '@tripboard/api') return dir
    }
    const parent = dirname(dir)
    if (parent === dir) {
      throw new Error(`Cannot find the apps/api directory above ${start}`)
    }
    dir = parent
  }
}

const apiDir = findApiDir(dirname(fileURLToPath(import.meta.url)))

export const repoRoot = resolve(apiDir, '../..')

export const migrationsDir = join(apiDir, 'drizzle')

// R-77-02: the PDF export's fonts and their license.
export const fontsDir = join(apiDir, 'fonts')
