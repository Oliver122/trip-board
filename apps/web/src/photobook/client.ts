import {
  photoListSchema,
  photoSchema,
  type PatchImageBody,
  type Photo,
  type PhotoList,
} from '@tripboard/shared'
import { requestJson } from '../api/http'
import { uploadJson } from '../api/upload'

export function listPhotos(
  tripId: string,
  signal?: AbortSignal,
): Promise<PhotoList> {
  return requestJson(`/api/trips/${tripId}/photos`, photoListSchema, {
    signal,
  })
}

export function patchPhoto(
  imageId: string,
  body: PatchImageBody,
): Promise<Photo> {
  return requestJson(`/api/images/${imageId}`, photoSchema, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

/** One photo with upload progress; every failure is an `ApiError` (status 0 = network). */
export function uploadPhoto(
  tripId: string,
  body: FormData,
  onProgress: (ratio: number) => void,
): Promise<Photo> {
  return uploadJson(
    `/api/trips/${tripId}/photos`,
    body,
    photoSchema,
    onProgress,
  )
}
