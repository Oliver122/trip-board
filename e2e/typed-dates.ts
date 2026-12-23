import type { Page } from '@playwright/test'

/** How this browser wants a date typed, and which part of the field is the day. */
type TypedDates = {
  order: 'day first' | 'month first' | 'year first'
  /** The keys for an ISO date, e.g. 05042026 for 2026-04-05 when day first. */
  keys: (iso: string) => string
  /** ArrowRight presses from the first part of the field to the day. */
  toDay: number
}

const candidates: TypedDates[] = [
  {
    order: 'day first',
    keys: (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4),
    toDay: 0,
  },
  {
    order: 'month first',
    keys: (iso) => iso.slice(5, 7) + iso.slice(8, 10) + iso.slice(0, 4),
    toDay: 1,
  },
  // with the dashes: a year may have more than four digits. It is also what a
  // browser without date parts takes as plain text.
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
