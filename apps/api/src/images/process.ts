import sharp from 'sharp'
import { oneAtATime } from './queue.js'

const longestSide = 2048

// R-63-04: 8192 x 6144, above what a 50 MP camera writes. Decoding takes a few
// bytes per pixel and the api container has 384 MB.
const maxPixels = 8192 * 6144
const inTurn = oneAtATime()

export type ProcessedImage = {
  data: Buffer
  width: number
  height: number
}

/** Auto-rotate, drop EXIF/GPS, fit inside 2048 px, and encode WebP. */
export function processImage(input: Buffer): Promise<ProcessedImage> {
  return inTurn(() => encode(input))
}

async function encode(input: Buffer): Promise<ProcessedImage> {
  // A larger declared bitmap fails to decode (R-44-07) before it is read.
  const { data, info } = await sharp(input, { limitInputPixels: maxPixels })
    .rotate()
    .resize({
      width: longestSide,
      height: longestSide,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true })

  if (!info.width || !info.height) throw new Error('missing dimensions')
  return { data, width: info.width, height: info.height }
}
