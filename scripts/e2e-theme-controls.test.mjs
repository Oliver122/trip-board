import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

// T-62-07: the theme is chosen only on the account page (R-62-07), so no spec
// but settings-page.spec.ts clicks or checks a theme control. Asserting that
// one is absent (`toHaveCount(0)`) stays allowed: T-62-01 needs it.

const root = join(import.meta.dirname, '..')
const allowed = 'e2e/settings-page.spec.ts'

function sources(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        return entry.name.endsWith('-snapshots') ? [] : sources(path)
      }
      return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : []
    },
  )
}

const themeName = String.raw`(?:Light|Dark|System|Hell|Dunkel)`
const controls = [
  // getByRole('button', { name: 'Dark' }), { name: /^System$/ }
  new RegExp(String.raw`\bname:\s*(['"\`]|/\^?)${themeName}(\$?/|\1)`),
  // { name: theme }, filled from a list of the names
  /\bname:\s*theme\b/,
  new RegExp(String.raw`getBy(?:Text|Label)\(\s*(['"\`])${themeName}\1`),
  /menu-theme-/,
  /theme-row/,
]

/** The lines that use a theme control, not counting assertions of absence. */
function themeControlUses(source) {
  // A statement starts where the indentation does not continue the one above.
  const statements = source.split(/\n(?=\s*(?:await|const|for|test|\/\/|\}))/)
  return statements
    .filter((statement) => !/\.toHaveCount\(0\)/.test(statement))
    .flatMap((statement) => statement.split('\n'))
    .filter((line) => controls.some((pattern) => pattern.test(line)))
    .map((line) => line.trim())
}

test('T-62-07 the check finds theme controls and allows their absence', () => {
  for (const source of [
    `await page.getByRole('button', { name: 'Dark' }).click()`,
    `await sheet.getByRole('radio', { name: theme }).check()`,
    `await expect(header.getByRole('button', { name: 'Hell' })).toBeVisible()`,
    `await page.getByTestId('menu-theme-dark').click()`,
    `await expect(page.getByTestId('theme-row')).toBeVisible()`,
  ]) {
    assert.equal(themeControlUses(source).length, 1, source)
  }
  assert.deepEqual(
    themeControlUses(
      `await expect(\n  menu.getByRole('menuitem', { name: 'Dark' }),\n).toHaveCount(0)`,
    ),
    [],
  )
})

test('T-62-07 no spec but settings-page.spec.ts uses a theme control', () => {
  const files = sources('e2e')
  assert.ok(files.includes(allowed), `${allowed} is missing`)
  const found = files
    .filter((file) => file !== allowed)
    .flatMap((file) =>
      themeControlUses(readFileSync(join(root, file), 'utf8')).map(
        (line) => `${file}: ${line}`,
      ),
    )
  assert.deepEqual(found, [])
})

test('T-62-07 DESIGN.md describes the shared settings parts (R-62-08)', () => {
  const design = readFileSync(join(root, 'docs/DESIGN.md'), 'utf8')
  assert.match(design, /SettingsCard/)
  assert.match(design, /SettingsRow/)
  assert.doesNotMatch(design, /SettingControlRow/)
  const sheet = design.split('\n').filter((line) => line.includes('*More*'))
  const bar = sheet.filter((line) => line.includes('The phone bar'))
  assert.equal(bar.length, 1, 'the line that lists the More sheet is missing')
  assert.doesNotMatch(bar[0], /theme/i)
})
