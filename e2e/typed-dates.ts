import type { Page } from '@playwright/test'

/** How this browser wants a date typed, and which part of the field is the day. */
type TypedDates = {
  order: 'day first' | 'month first' | 'year first'
  /** The keys for an ISO date: 05042026 or 05-04-2026 for 2026-04-05 when day first. */
  keys: (iso: string) => string
  /** ArrowRight presses from the first part of the field to the day. */
  toDay: number
}

const dayFirst = (iso: string, separator: string) =>
  [iso.slice(8, 10), iso.slice(5, 7), iso.slice(0, 4)].join(separator)
const monthFirst = (iso: string, separator: string) =>
  [iso.slice(5, 7), iso.slice(8, 10), iso.slice(0, 4)].join(separator)

// Digits alone come first: Chromium and Firefox move to the next part by
// themselves. WebKit only moves on at a separator, so it gets the dashes. The
// year-first order always needs them: a year may have more than four digits.
const candidates: TypedDates[] = [
  { order: 'day first', keys: (iso) => dayFirst(iso, ''), toDay: 0 },
  { order: 'month first', keys: (iso) => monthFirst(iso, ''), toDay: 1 },
  { order: 'day first', keys: (iso) => dayFirst(iso, '-'), toDay: 0 },
  { order: 'month first', keys: (iso) => monthFirst(iso, '-'), toDay: 1 },
  { order: 'year first', keys: (iso) => iso, toDay: 2 },
]

/**
 * The order follows the browser's own language, not the page's, so it is found
 * by typing into a plain date field that no app code touches (T-70-02).
 * Call it while no dialog is open: a dialog would pull the focus back.
 */
export async function readTypedDates(page: Page): Promise<TypedDates> {
  const sample = '2026-04-05'
  for (const candidate of candidates) {
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'date'
      input.id = 'typed-dates-probe'
      document.body.append(input)
      input.focus()
    })
    const probe = page.locator('#typed-dates-probe')
    await page.keyboard.type(candidate.keys(sample))
    const value = await probe.inputValue()
    await probe.evaluate((element) => element.remove())
    if (value === sample) return candidate
  }
  throw new Error('No known order of day, month and year fits this browser')
}
