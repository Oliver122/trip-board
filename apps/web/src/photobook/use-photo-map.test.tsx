/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { usePhotoMap } from './use-photo-map'

const scene = vi.hoisted(() => ({ placing: false }))
vi.mock('../trips/trip-context', () => ({
  useTripData: () => ({ scene }),
}))

function render(url: string) {
  return renderHook(() => ({ map: usePhotoMap(), location: useLocation() }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
    ),
  })
}

// T-56-03 (R-56-07, R-56-08: the map on demand)
describe('usePhotoMap (R-56-07, R-56-08)', () => {
  it('sets and removes ?view=map and keeps the other parameters', () => {
    scene.placing = false
    const { result } = render('/photos?lang=de')
    expect(result.current.map.shown).toBe(false)
    act(() => result.current.map.setView('map'))
    expect(result.current.map.shown).toBe(true)
    expect(result.current.location.search).toBe('?lang=de&view=map')
    act(() => result.current.map.setView('book'))
    expect(result.current.location.search).toBe('?lang=de')
  })

  it('shows the map while placing without asking for it', () => {
    scene.placing = true
    const { result } = render('/photos')
    expect(result.current.map.shown).toBe(true)
    expect(result.current.map.view).toBe('book')
  })

  // T-57-03 (R-57-01: ?view=pictures)
  it('R-57-01 opens the big pictures instead of the map, and the book for an unknown view', () => {
    scene.placing = false
    const { result } = render('/photos?view=map')
    act(() => result.current.map.setView('pictures'))
    expect(result.current.location.search).toBe('?view=pictures')
    expect(result.current.map).toMatchObject({ pictures: true, shown: false })
    expect(render('/photos?view=list').result.current.map).toMatchObject({
      view: 'book',
      pictures: false,
      shown: false,
    })
  })
})
