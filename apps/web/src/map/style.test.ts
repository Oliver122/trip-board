import { describe, expect, it } from 'vitest'
import { mapStyle } from './style'

const expectedIds = [
  'land',
  'park',
  'wood',
  'water',
  'building',
  'road-casing',
  'road',
  'place-label',
  'water-label',
]

const themes = [
  { theme: 'light', water: '#d4e2ea', park: '#e3e6dc' },
  { theme: 'dark', water: '#1c2a33', park: '#1e2420' },
] as const

// T-52-01 (R-52-01, R-52-02: water is drawn above parks and woods)
describe('mapStyle layer order', () => {
  for (const { theme, water, park } of themes) {
    for (const locale of ['en', 'de'] as const) {
      it(`draws water above parks and woods (${theme}, ${locale})`, () => {
        const layers = mapStyle(locale, theme).layers as unknown as Array<
          Record<string, unknown> & {
            id: string
            paint?: Record<string, unknown>
          }
        >
        expect(layers.map((layer) => layer.id)).toEqual(expectedIds)

        const byId = (id: string) => layers.find((layer) => layer.id === id)!
        expect(byId('water').paint?.['fill-color']).toBe(water)
        expect(byId('park').paint?.['fill-color']).toBe(park)
        expect(byId('wood').paint?.['fill-color']).toBe(park)

        // filters and zoom limits do not change
        expect(byId('wood').filter).toEqual(['==', ['get', 'class'], 'wood'])
        expect(byId('building').minzoom).toBe(13)
        expect(byId('water').filter).toBeUndefined()
        expect(byId('park').filter).toBeUndefined()
      })
    }
  }
})
