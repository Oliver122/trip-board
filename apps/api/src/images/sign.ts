import { createHmac, timingSafeEqual } from 'node:crypto'

const signedUrlTtlSeconds = 10 * 60

/** R-67-10: which stored file a signed URL is for. */
export type SignedFile = 'display' | 'zoom'

const paths = { display: 'file', zoom: 'zoom' } as const

export function signImagePath(
  id: string,
  secret: string,
  now: Date,
  file: SignedFile = 'display',
): string {
  const exp = Math.floor(now.getTime() / 1000) + signedUrlTtlSeconds
  const sig = signature(id, exp, secret, file)
  return `/images/${id}/${paths[file]}?exp=${exp}&sig=${sig}`
}

export function imageSignatureValid(
  id: string,
  exp: number,
  sig: string,
  secret: string,
  now: Date,
  file: SignedFile = 'display',
): boolean {
  if (!Number.isSafeInteger(exp)) return false
  if (exp <= Math.floor(now.getTime() / 1000)) return false
  const expected = signature(id, exp, secret, file)
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

// The display file keeps its signature of before step 67.
function signature(
  id: string,
  exp: number,
  secret: string,
  file: SignedFile,
): string {
  const input = file === 'zoom' ? `${id}.${exp}.zoom` : `${id}.${exp}`
  return createHmac('sha256', secret).update(input).digest('base64url')
}
