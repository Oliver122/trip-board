// The photos of one place group on a page (R-56-03). Pure, so it is unit-tested.
import type { Photo } from '@tripboard/shared'
import { blocksOf } from './blocks'
import { layoutCollage } from './layout'

export type PagePhoto = Pick<Photo, 'id' | 'width' | 'height' | 'caption'>

/** Sizes in CSS px, not rounded, so ratios and equal heights are exact. */
export type PageCell = { id: string; width: number; height: number }

export type PageBlock =
  /** One photo alone. */
  | { kind: 'single'; large: PageCell }
  /** The large photo beside a column with the others; both sides equally high. */
  | {
      kind: 'split'
      side: 'left' | 'right'
      large: PageCell
      column: PageCell[]
    }
  /** Justified rows; with `large` set it stands above them, as wide as they are. */
  | { kind: 'rows'; large: PageCell | null; rows: PageCell[][] }

export const pageGap = 8
/** The caption box under a photo: always two lines, part of the layout. */
export const captionHeight = 44

/** Below this page width nothing stands beside the large photo. */
const narrow = 560
const wideRow = 240
const narrowRow = 140
/** The row under a large photo: not a strip, and clearly smaller than the photo. */
const minRowHeight = 80
const maxRowShare = 0.6

const ratioOf = (photo: PagePhoto) => photo.width / photo.height
const captionOf = (photo: PagePhoto) => (photo.caption ? captionHeight : 0)

function cellOf(photo: PagePhoto, width: number): PageCell {
  return { id: photo.id, width, height: width / ratioOf(photo) }
}

function rowsOf(
  photos: PagePhoto[],
  width: number,
  target: number,
): PageCell[][] {
  return layoutCollage(
    photos.map((photo) => ({ id: photo.id, ratio: ratioOf(photo) })),
    width,
    target,
    pageGap,
  ).map((row) => row.cells)
}

/**
 * The width of the column beside the large photo at which both sides, captions
 * and gaps included, are equally high.
 */
function columnWidth(
  large: PagePhoto,
  others: PagePhoto[],
  width: number,
): number {
  const fixed =
    others.reduce((sum, photo) => sum + captionOf(photo), 0) +
    pageGap * (others.length - 1)
  const perWidth = others.reduce((sum, photo) => sum + 1 / ratioOf(photo), 0)
  return (
    ((width - pageGap) / ratioOf(large) + captionOf(large) - fixed) /
    (perWidth + 1 / ratioOf(large))
  )
}

/**
 * A large landscape photo above one row with all the others, both equally wide
 * and the photo at most `maxHeight` high. Null when the row would be too flat
 * or would rival the photo.
 */
function topBlock(
  large: PagePhoto,
  others: PagePhoto[],
  width: number,
  maxHeight: number,
): PageBlock | null {
  if (ratioOf(large) <= 1) return null
  const own = cellOf(large, Math.min(width, maxHeight * ratioOf(large)))
  const ratios = others.reduce((sum, photo) => sum + ratioOf(photo), 0)
  const height = (own.width - pageGap * (others.length - 1)) / ratios
  if (height < minRowHeight || height > own.height * maxRowShare) return null
  const row = others.map((photo) => cellOf(photo, height * ratioOf(photo)))
  return { kind: 'rows', large: own, rows: [row] }
}

export function layoutPage(
  photos: PagePhoto[],
  width: number,
  maxHeight = Infinity,
): PageBlock[] {
  if (width <= 0) return []
  let splits = 0
  return blocksOf(photos).flatMap((block): PageBlock[] => {
    const [large, ...others] = block
    if (!large) return []
    if (others.length === 0) {
      const own = Math.min(width, maxHeight * ratioOf(large))
      return [{ kind: 'single', large: cellOf(large, own) }]
    }
    if (width < narrow) {
      return [
        {
          kind: 'rows',
          large: cellOf(large, width),
          rows: rowsOf(others, width, narrowRow),
        },
      ]
    }
    const column = columnWidth(large, others, width)
    if (column < width * 0.25 || column > width * 0.5) {
      const top =
        column < width * 0.25 ? topBlock(large, others, width, maxHeight) : null
      if (top) return [top]
      return [
        { kind: 'rows', large: null, rows: rowsOf(block, width, wideRow) },
      ]
    }
    return [
      {
        kind: 'split',
        side: splits++ % 2 === 0 ? 'left' : 'right',
        large: cellOf(large, width - pageGap - column),
        column: others.map((photo) => cellOf(photo, column)),
      },
    ]
  })
}
