/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import type { SharedPlan } from '@tripboard/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import i18n from '../i18n'

const plan: SharedPlan = {
  trip: { name: 'Japan 2026', startDate: '2026-04-12', endDate: '2026-04-20' },
  entries: [
    {
      title: 'Tokyo',
      startDate: '2026-04-12',
      endDate: '2026-04-16',
      startTime: null,
      endTime: null,
      info: 'Buy a Suica card',
      color: 3,
      visits: [
        {
          title: 'Meiji Shrine',
          address: '1-1 Yoyogi',
          lat: 35.6764,
          lng: 139.6993,
          visitDate: '2026-04-13',
          visitTime: '09:00',
          info: 'Go early',
        },
      ],
    },
  ],
}

const calls: string[] = []

function answer(status: number, body: unknown) {
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    return new Response(JSON.stringify(body), { status })
  })
}

describe('SharedPlanPage', () => {
  beforeEach(async () => {
    calls.length = 0
    window.matchMedia ??= (() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as never
    window.history.replaceState(null, '', '/shared/abc')
    await i18n.changeLanguage('en')
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState(null, '', '/')
  })

  it('T-85-03 shows the days with map links and calls nothing but the shared plan', async () => {
    answer(200, plan)
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Japan 2026', level: 1 }),
    ).toBeInTheDocument()
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['Sun 12 Apr', 'Mon 13 Apr'])
    expect(screen.getByText('Buy a Suica card')).toBeInTheDocument()
    const link = screen.getByRole('link', {
      name: 'Open in Google Maps: Meiji Shrine',
    })
    expect(link).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=35.6764,139.6993',
    )
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(calls).toEqual(['/api/shared/abc'])

    const meta = (name: string) =>
      document.head.querySelector(`meta[name="${name}"]`)
    expect(meta('robots')).toHaveAttribute('content', 'noindex, nofollow')
    expect(meta('referrer')).toHaveAttribute('content', 'no-referrer')

    fireEvent.click(screen.getByRole('button', { name: 'DE' }))
    expect(
      await screen.findByRole('link', {
        name: 'In Google Maps öffnen: Meiji Shrine',
      }),
    ).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('de')
    expect(calls).toHaveLength(1)
  })

  it.each([
    [404, 'not_found', 'This link is no longer active'],
    [429, 'rate_limited', 'Too many attempts. Wait a minute and try again.'],
    [500, 'internal', 'Could not load the schedule.'],
  ])('T-85-03 explains a %i', async (status, error, text) => {
    answer(status, { error })
    render(<App />)
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})
