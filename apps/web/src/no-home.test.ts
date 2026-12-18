import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import de from './locales/de/common.json'
import en from './locales/en/common.json'

const self = fileURLToPath(import.meta.url)
const root = resolve(self, '..')

const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((path) => path !== self)

describe('no placeholder home page', () => {
  it.each<[string, RegExp]>([
    ['HomePage', /HomePage/],
    ['/api/health', /\/api\/health/],
    ['a home. translation key', /['"`]home\./],
  ])('T-60-02 no file under src mentions %s', (_name, pattern) => {
    expect(files.length).toBeGreaterThan(50)
    expect(
      files.filter((path) => pattern.test(readFileSync(path, 'utf8'))),
    ).toEqual([])
  })

  it('T-60-02 neither locale file has a home block', () => {
    expect(en).not.toHaveProperty('home')
    expect(de).not.toHaveProperty('home')
  })
})
