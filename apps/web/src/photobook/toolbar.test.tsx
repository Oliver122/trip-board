/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { Toolbar } from './Toolbar'
import type { Uploads } from './use-uploads'

let phone = false

beforeEach(async () => {
  await i18n.changeLanguage('en')
  phone = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const days = [
  { key: '2026-04-13', label: '13 Apr' },
  { key: '2026-04-18', label: '18 Apr' },
]

const uploads: Uploads = {
  enabled: true,
  open: false,
  items: [],
  reading: false,
  running: false,
  ratio: 0,
  progress: null,
  notice: null,
  useLocations: true,
  setUseLocations: () => undefined,
  take: () => undefined,
  start: () => undefined,
  show: () => undefined,
  close: () => undefined,
}

const base = {
  days,
  currentDay: '2026-04-18',
  onDay: () => undefined,
  uploads: null,
  pictures: { open: false, onToggle: () => undefined },
  map: null,
}

// T-56-04 (R-56-05, R-56-06: toolbar and day bar)
describe('photobook toolbar', () => {
  it('R-56-06 shows the day bar from two days on and marks the current one', () => {
    const onDay = vi.fn()
    const { rerender } = render(<Toolbar {...base} onDay={onDay} />)
    expect(screen.getByRole('navigation', { name: 'Days' })).toBeVisible()
    expect(screen.getByTestId('day-bar-2026-04-18')).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(screen.getByTestId('day-bar-2026-04-13')).not.toHaveAttribute(
      'aria-current',
    )
    fireEvent.click(screen.getByRole('button', { name: '13 Apr' }))
    expect(onDay).toHaveBeenCalledWith('2026-04-13')
    rerender(<Toolbar {...base} days={days.slice(0, 1)} uploads={uploads} />)
    expect(screen.queryByTestId('day-bar')).toBeNull()
  })

  it('R-56-05 says with aria-pressed whether the map is open', () => {
    const onToggle = vi.fn()
    const { rerender } = render(
      <Toolbar {...base} map={{ open: false, onToggle }} />,
    )
    const button = screen.getByRole('button', { name: 'Map' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<Toolbar {...base} map={{ open: true, onToggle }} />)
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('R-56-05 keeps the button names when the phone shows icons only', () => {
    phone = true
    const show = vi.fn()
    const map = { open: false, onToggle: () => undefined }
    const { rerender } = render(
      <Toolbar {...base} uploads={uploads} map={map} />,
    )
    for (const name of ['Add photos', 'Big pictures', 'Map']) {
      expect(screen.getByRole('button', { name })).toHaveTextContent('')
    }
    rerender(
      <Toolbar
        {...base}
        uploads={{
          ...uploads,
          running: true,
          progress: { current: 3, total: 12 },
          show,
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Uploading 3 of 12' }))
    expect(show).toHaveBeenCalledTimes(1)
  })

  // T-57-03 (R-57-01: for every role and at every width)
  it('R-57-01 has only Big pictures for a visitor on the phone with one day', () => {
    phone = true
    const onToggle = vi.fn()
    const { rerender } = render(
      <Toolbar
        {...base}
        days={days.slice(0, 1)}
        pictures={{ open: false, onToggle }}
      />,
    )
    const button = screen.getByRole('button')
    expect(button).toHaveAccessibleName('Big pictures')
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<Toolbar {...base} pictures={{ open: true, onToggle }} />)
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })
})
