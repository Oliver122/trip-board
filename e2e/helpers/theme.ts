import { expect, type Page } from '@playwright/test'

/**
 * Sets the theme the way a returning visitor has it (R-62-07): writes
 * `localStorage.theme` and reloads, then waits until `<html>` carries the
 * matching class. The theme is chosen only on the account page, so specs never
 * click a header or menu theme control.
 */
export async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('theme', value)
  }, theme)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(
    theme === 'dark' ? /(^|\s)dark(\s|$)/ : /^(?!.*(^|\s)dark(\s|$)).*$/,
  )
}
