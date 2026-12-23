import {
  fileSizeLimits,
  imageListSchema,
  imageSchema,
  photoSuggestionListSchema,
  quotaSchema,
  type ImageList,
  type PhotoSuggestion,
  type Quota,
  type SpotImage,
} from '@tripboard/shared'
import { ApiError, request, requestJson } from '../api/http'
import { uploadJson } from '../api/upload'

export async function listImages(
  spotId: string,
  signal?: AbortSignal,
): Promise<ImageList> {
  return requestJson(`/api/spots/${spotId}/images`, imageListSchema, {
    signal,
  })
}

let lastMaxFileBytes: number | null = null

/** The per-file limit of the last quota read, or the default before any read. */
export function knownMaxFileBytes(): number {
  return lastMaxFileBytes ?? fileSizeLimits.default
}

export async function getQuota(signal?: AbortSignal): Promise<Quota> {
  const quota = await requestJson('/api/me/quota', quotaSchema, { signal })
  lastMaxFileBytes = quota.maxFileBytes
  return quota
}

/** An API path gets the `/api` prefix; a local `blob:` preview stays as it is. */
export function imageSrc(url: string): string {
  if (url.startsWith('/api/') || url.startsWith('blob:')) return url
  return `/api${url}`
}

/** One image record, with freshly signed `url` and `zoom.url` (R-67-16). */
export function getImage(
  imageId: string,
  signal?: AbortSignal,
): Promise<SpotImage> {
  return requestJson(`/api/images/${imageId}`, imageSchema, { signal })
}

/** Where the uploader downloads the kept original (R-67-11, R-67-18). */
export function originalHref(imageId: string): string {
  return `/api/images/${imageId}/original`
}

/**
 * R-67-21, R-67-07: `compress` left out means the uploader's setting decides;
 * `fromWeb` marks a dropped or pasted `data:` image.
 */
type UploadOptions = { compress?: boolean; fromWeb?: boolean }

/** Appends the option fields; they must come before the file. */
export function appendUploadOptions(
  body: FormData,
  options: UploadOptions,
): void {
  if (options.compress !== undefined) {
    body.append('compress', String(options.compress))
  }
  if (options.fromWeb) body.append('fromWeb', 'true')
}

/** Failures the gallery tells apart; any other upload failure is the generic one. */
const uploadStatuses = new Set([401, 413, 503])

export async function uploadImage(
  spotId: string,
  file: File,
  onProgress: (ratio: number) => void,
  options: UploadOptions = {},
): Promise<SpotImage> {
  const body = new FormData()
  appendUploadOptions(body, options)
  body.append('file', file)
  try {
    return await uploadJson(
      `/api/spots/${spotId}/images`,
      body,
      imageSchema,
      onProgress,
    )
  } catch (error) {
    if (error instanceof ApiError && uploadStatuses.has(error.status)) {
      throw error
    }
    throw new Error('upload')
  }
}

export async function deleteImage(imageId: string): Promise<void> {
  await request(`/api/images/${imageId}`, { method: 'DELETE' })
}

export function addImageFromUrl(
  spotId: string,
  url: string,
): Promise<SpotImage> {
  return requestJson(`/api/spots/${spotId}/images/from-url`, imageSchema, {
    method: 'POST',
    body: JSON.stringify({ url }),
  })
}

export function addImageFromCommons(
  spotId: string,
  fileTitle: string,
): Promise<SpotImage> {
  return requestJson(`/api/spots/${spotId}/images/from-commons`, imageSchema, {
    method: 'POST',
    body: JSON.stringify({ fileTitle }),
  })
}

export async function listPhotoSuggestions(
  tripId: string,
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<PhotoSuggestion[]> {
  const query = new URLSearchParams({ lat: String(lat), lng: String(lng) })
  const list = await requestJson(
    `/api/trips/${tripId}/photo-suggestions?${query}`,
    photoSuggestionListSchema,
    { signal },
  )
  return list.suggestions
}
