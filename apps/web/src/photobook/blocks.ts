// The blocks of a place group and the one order of the book (R-56-03, R-56-04). Pure.
import type { Photo } from '@tripboard/shared'
import type { DayPage } from './groups'

/** The most photos one block of a page holds. */
const blockSize = 5

/** The first landscape photo with a caption, else the first landscape one, else the first. */
export function pickLead<T extends Pick<Photo, 'width' | 'height' | 'caption'>>(
  photos: T[],
): T | null {
  const landscape = photos.filter((photo) => photo.width > photo.height)
  return (
    landscape.find((photo) => photo.caption) ??
    landscape[0] ??
    photos[0] ??
    null
  )
}

/** A place group in blocks of at most five photos, the large photo first in each. */
export function blocksOf<T extends Pick<Photo, 'width' | 'height' | 'caption'>>(
  photos: T[],
): T[][] {
  const blocks: T[][] = []
  for (let start = 0; start < photos.length; start += blockSize) {
    const block = photos.slice(start, start + blockSize)
    const lead = pickLead(block)
    blocks.push(
      lead ? [lead, ...block.filter((photo) => photo !== lead)] : block,
    )
  }
  return blocks
}

/** Every photo in the order of the pages, the Tab key and the viewer (R-56-04). */
export function orderBook(days: DayPage[]): Photo[] {
  return days.flatMap((day) =>
    day.places.flatMap((place) => blocksOf(place.photos).flat()),
  )
}
