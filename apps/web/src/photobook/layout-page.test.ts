import { describe, expect, it } from 'vitest'
import { pickLead } from './blocks'
import {
  captionHeight,
  layoutPage,
  pageGap,
  type PageBlock,
  type PageCell,
  type PagePhoto,
} from './layout-page'

const landscape: [number, number] = [3000, 2000]
const portrait: [number, number] = [2000, 3000]
const square: [number, number] = [2000, 2000]
const panorama: [number, number] = [3000, 1000]
const tall: [number, number] = [1000, 3000]

const mixes = {
  landscape: [landscape],
  portrait: [portrait],
  square: [square],
  panorama: [panorama],
  tall: [tall],
  mixed: [portrait, landscape, square, panorama, tall],
  'one wide among portraits': [portrait, portrait, landscape, portrait],
}
const captions = {
  none: () => null,
  all: () => 'A caption',
  some: (index: number) => (index % 3 === 1 ? 'A caption' : null),
}
const widths = [320, 559, 560, 960]

function photosOf(
  sizes: [number, number][],
  count: number,
  captionAt: (index: number) => string | null,
): PagePhoto[] {
  return Array.from({ length: count }, (_, index) => {
    const [width, height] = sizes[index % sizes.length]!
    return { id: `p${index}`, width, height, caption: captionAt(index) }
  })
}

const cases = Object.entries(mixes).flatMap(([mix, sizes]) =>
  Object.entries(captions).flatMap(([caption, captionAt]) =>
    widths.flatMap((width) =>
      Array.from({ length: 12 }, (_, index) => ({
        name: `${index + 1} ${mix}, captions ${caption}, at ${width} px`,
        photos: photosOf(sizes, index + 1, captionAt),
        width,
      })),
    ),
  ),
)

function cellsOf(block: PageBlock): PageCell[] {
  if (block.kind === 'single') return [block.large]
  if (block.kind === 'split') return [block.large, ...block.column]
  return [...(block.large ? [block.large] : []), ...block.rows.flat()]
}

/** A side of a split block as drawn: photos, their captions and the gaps. */
function sideHeight(cells: PageCell[], photos: PagePhoto[]): number {
  return cells.reduce(
    (sum, cell) =>
      sum +
      cell.height +
      (photos.find((photo) => photo.id === cell.id)?.caption
        ? captionHeight
        : 0),
    pageGap * (cells.length - 1),
  )
}

describe('page layout', () => {
  it('T-56-01 places every photo once, with its ratio, inside the page', () => {
    for (const { name, photos, width } of cases) {
      const cells = layoutPage(photos, width).flatMap(cellsOf)
      expect(cells.map((cell) => cell.id).sort(), name).toEqual(
        photos.map((photo) => photo.id).sort(),
      )
      for (const cell of cells) {
        const photo = photos.find((item) => item.id === cell.id)!
        const ratio = photo.width / photo.height
        expect(Math.abs(cell.width - cell.height * ratio), name).toBeLessThan(1)
        expect(Math.abs(cell.height - cell.width / ratio), name).toBeLessThan(1)
        expect(cell.width, name).toBeLessThanOrEqual(width + 0.001)
      }
    }
  })

  it('T-56-01 keeps rows and both sides of a block within the page width', () => {
    for (const { name, photos, width } of cases) {
      for (const block of layoutPage(photos, width)) {
        if (block.kind === 'rows') {
          for (const row of block.rows) {
            const used = row.reduce((sum, cell) => sum + cell.width, 0)
            expect(used + pageGap * (row.length - 1), name).toBeLessThanOrEqual(
              width + 0.001,
            )
          }
        }
        if (block.kind === 'split') {
          const [first] = block.column
          expect(block.large.width + pageGap + first!.width, name).toBeCloseTo(
            width,
          )
          expect(sideHeight(block.column, photos), name).toBeCloseTo(
            sideHeight([block.large], photos),
          )
        }
      }
    }
  })

  it('T-56-01 puts the large photo of the rule first in its block', () => {
    for (const { name, photos, width } of cases) {
      layoutPage(photos, width).forEach((block, index) => {
        const slice = photos.slice(index * 5, index * 5 + 5)
        const ids = cellsOf(block).map((cell) => cell.id)
        expect([...ids].sort(), name).toEqual(
          slice.map((photo) => photo.id).sort(),
        )
        expect(ids[0], name).toBe(pickLead(slice)!.id)
      })
    }
  })

  it('T-56-01 alternates the large side, starting left', () => {
    const sidesOf = (photos: PagePhoto[], width: number) =>
      layoutPage(photos, width).flatMap((block) =>
        block.kind === 'split' ? [block.side] : [],
      )
    for (const { name, photos, width } of cases) {
      const sides = sidesOf(photos, width)
      expect(sides, name).toEqual(
        sides.map((_, index) => (index % 2 === 0 ? 'left' : 'right')),
      )
    }
    // Three blocks that all split: a landscape beside four panoramas.
    const wide = [landscape, panorama, panorama, panorama, panorama]
    expect(sidesOf(photosOf(wide, 15, captions.none), 960)).toEqual([
      'left',
      'right',
      'left',
    ])
  })

  it('T-56-01 chooses the kind of block by count, width and column', () => {
    for (const { name, photos, width } of cases) {
      layoutPage(photos, width).forEach((block, index) => {
        const slice = photos.slice(index * 5, index * 5 + 5)
        if (slice.length === 1) return expect(block.kind, name).toBe('single')
        if (width < 560) {
          expect(block, name).toMatchObject({
            kind: 'rows',
            large: { width },
          })
          return
        }
        if (block.kind === 'split') {
          const column = block.column[0]!.width
          expect(column, name).toBeGreaterThanOrEqual(width * 0.25)
          expect(column, name).toBeLessThanOrEqual(width * 0.5)
        } else {
          expect(block.kind, name).toBe('rows')
          if (block.kind !== 'rows' || !block.large) return
          // The large photo stands above one row that is as wide as it is.
          expect(block.rows, name).toHaveLength(1)
          const row = block.rows[0]!
          const used = row.reduce((sum, cell) => sum + cell.width, 0)
          expect(used + pageGap * (row.length - 1), name).toBeCloseTo(
            block.large.width,
          )
          expect(row[0]!.height, name).toBeGreaterThanOrEqual(80)
          expect(row[0]!.height, name).toBeLessThanOrEqual(
            block.large.height * 0.6,
          )
        }
      })
    }
  })

  it('T-56-01 falls back to rows when the column would leave 25–50 %', () => {
    // Beside one equal photo the column is half the page, which is still allowed.
    expect(layoutPage(photosOf([landscape], 2, captions.none), 960)).toEqual([
      expect.objectContaining({ kind: 'split' }),
    ])
    // A tall photo beside a panorama needs a column wider than half.
    expect(
      layoutPage(photosOf([panorama, tall], 2, captions.none), 960)[0]?.kind,
    ).toBe('rows')
    // Five photos of a common format: the large one goes above the others.
    for (const sizes of [
      [landscape],
      [landscape, landscape, portrait, landscape, portrait],
    ]) {
      const [top] = layoutPage(photosOf(sizes, 5, captions.none), 960, 560)
      expect(top).toMatchObject({ kind: 'rows', large: { id: 'p0' } })
      expect(cellsOf(top!)[0]!.width).toBeCloseTo(840)
      expect(cellsOf(top!)[0]!.height).toBeCloseTo(560)
    }
    // Without a landscape photo there are only rows.
    expect(
      layoutPage(photosOf([portrait], 5, captions.none), 960)[0],
    ).toMatchObject({ kind: 'rows', large: null })
    // Four tall photos under each other need a column narrower than a quarter,
    // and in one row they would be higher than the large photo allows.
    expect(
      layoutPage(
        photosOf([landscape, tall, tall, tall, tall], 5, captions.none),
        960,
      )[0]?.kind,
    ).toBe('rows')
  })

  it('R-56-03 limits the height of a photo alone, not of a large one on a narrow page', () => {
    const [single] = layoutPage(photosOf([tall], 1, captions.none), 960, 600)
    expect(single).toEqual({
      kind: 'single',
      large: { id: 'p0', width: 200, height: 600 },
    })
    const [narrowBlock] = layoutPage(
      photosOf([portrait], 2, captions.none),
      320,
      100,
    )
    expect(narrowBlock).toMatchObject({ large: { width: 320, height: 480 } })
  })

  it('T-56-01 lays out nothing without photos or width', () => {
    expect(layoutPage([], 960)).toEqual([])
    expect(layoutPage(photosOf([landscape], 3, captions.none), 0)).toEqual([])
  })
})
