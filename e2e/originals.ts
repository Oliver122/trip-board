import type { Page } from '@playwright/test'
import { api } from './api'

/**
 * A drawn 4000 × 3000 JPEG: large enough for a zoom file (R-67-01). The page
 * draws it, so it must show a document.
 */
export async function largeJpeg(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 4000
    canvas.height = 3000
    const context = canvas.getContext('2d')!
    context.fillStyle = '#3b7a8c'
    context.fillRect(0, 0, 4000, 3000)
    context.fillStyle = '#ffffff'
    for (let x = 100; x < 4000; x += 100) context.fillRect(x, 0, 2, 3000)
    return canvas.toDataURL('image/jpeg').split(',')[1]!
  })
  return Buffer.from(data, 'base64')
}

/** Uploads the JPEG as an original (compress off) and returns the photo's id. */
export async function uploadOriginal(
  page: Page,
  path: `/api/trips/${string}/photos` | `/api/spots/${string}/images`,
  buffer: Buffer,
  fields: Record<string, string> = {},
): Promise<string> {
  const { id } = await api<{ id: string }>(page, 'POST', path, {
    multipart: {
      ...fields,
      compress: 'false',
      file: { name: 'original.jpg', mimeType: 'image/jpeg', buffer },
    },
  })
  return id
}
