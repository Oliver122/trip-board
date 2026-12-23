import sharp, { type OutputInfo } from 'sharp'
import { oneAtATime } from './queue.js'

const longestSide = 2048

// R-63-04: 8192 x 6144, above what a 50 MP camera writes. Decoding takes a few
// bytes per pixel and the api container has 384 MB.
const maxPixels = 8192 * 6144
const inTurn = oneAtATime()

// R-67-06: libvips keeps no decoded pixels between uploads.
sharp.cache(false)

type ProcessedImage = {
  data: Buffer
  width: number
  height: number
}

/** What an upload stores: the 2048 px WebP and, maybe, a full-size JPEG. */
export type ProcessedUpload = {
  image: ProcessedImage
  zoom: ProcessedImage | null
}

/** Auto-rotate, drop EXIF/GPS, fit inside 2048 px, and encode WebP. */
export function processImage(input: Buffer): Promise<ProcessedImage> {
  return inTurn(() => encode(input))
}

/**
 * R-67-01: the 2048 px WebP and, for a longest side over 2048 px, the zoom
 * file. Both come from one turn in the queue, one after the other (R-67-06).
 */
export function processOriginal(input: Buffer): Promise<ProcessedUpload> {
  return inTurn(async () => {
    const image = await encode(input)
    const { width, height, orientation } = await open(input).metadata()
    const large = Math.max(width ?? 0, height ?? 0) > longestSide
    return { image, zoom: large ? await encodeZoom(input, orientation) : null }
  })
}

// A larger declared bitmap fails to decode (R-44-07) before it is read.
function open(input: Buffer) {
  return sharp(input, { limitInputPixels: maxPixels })
}

async function encode(input: Buffer): Promise<ProcessedImage> {
  return result(
    await open(input)
      .rotate()
      .resize({
        width: longestSide,
        height: longestSide,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true }),
  )
}

// JPEG, not WebP: a WebP encoder needs the whole photo in memory. So would
// turning the pixels (150 MB at 50 MP) and optimised Huffman tables, which is
// why the pixels stay as stored and an orientation tag, the only EXIF of the
// file, shows them upright. No GPS; transparency becomes white.
async function encodeZoom(
  input: Buffer,
  orientation = 1,
): Promise<ProcessedImage> {
  const stored = result(
    await open(input)
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 90, optimiseCoding: false })
      .toBuffer({ resolveWithObject: true }),
  )
  if (orientation < 2 || orientation > 8) return stored
  // 5 to 8 lie on their side.
  const turned = orientation >= 5
  return {
    data: withOrientation(stored.data, orientation),
    width: turned ? stored.height : stored.width,
    height: turned ? stored.width : stored.height,
  }
}

/** Puts an EXIF segment with nothing but the orientation behind SOI. */
function withOrientation(jpeg: Buffer, orientation: number): Buffer {
  // prettier-ignore
  const exif = Buffer.from([
    0xff, 0xe1, 0x00, 0x22, // APP1, 34 bytes
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian TIFF
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, // Orientation, SHORT
    0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, // no further directory
  ])
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)])
}

function result({
  data,
  info,
}: {
  data: Buffer
  info: OutputInfo
}): ProcessedImage {
  if (!info.width || !info.height) throw new Error('missing dimensions')
  return { data, width: info.width, height: info.height }
}
