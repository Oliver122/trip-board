import { ApiError, parseErrorBody, type Schema } from './http'

/**
 * POSTs a form with upload progress, which `fetch` cannot report. Every failure
 * is an `ApiError`: status 0 for the network, 500 for a 201 with a bad body.
 */
export function uploadJson<T>(
  path: string,
  body: FormData,
  schema: Schema<T>,
  onProgress: (ratio: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', path)
    xhr.withCredentials = true
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total)
      }
    }
    xhr.onload = () => {
      let parsed: unknown = null
      try {
        parsed = JSON.parse(xhr.responseText)
      } catch {
        /* an empty or non-JSON body */
      }
      if (xhr.status === 201) {
        try {
          resolve(schema.parse(parsed))
        } catch {
          reject(new ApiError(500))
        }
        return
      }
      reject(new ApiError(xhr.status, parseErrorBody(parsed)))
    }
    xhr.onerror = () => reject(new ApiError(0))
    onProgress(0)
    xhr.send(body)
  })
}
