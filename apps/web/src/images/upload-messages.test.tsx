/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { UploadDialog } from '../photobook/UploadDialog'
import { useUploads } from '../photobook/use-uploads'
import { Gallery } from './Gallery'

// The upload places read the *Compress photos* setting (R-67-22).
vi.mock('../session', () => ({
  useSession: () => ({ user: { compressPhotos: true }, reload: vi.fn() }),
}))

/** The photobook's upload without its toolbar: a file input and the dialog. */
function PhotobookUpload({ onAuthLost }: { onAuthLost: () => void }) {
  const uploads = useUploads({
    tripId: 't',
    enabled: true,
    onUploaded: () => undefined,
    onDone: () => undefined,
    onAuthLost,
  })
  return (
    <>
      <input
        type="file"
        data-testid="photo-file-input"
        onChange={(event) => uploads.take([...(event.target.files ?? [])])}
      />
      <UploadDialog uploads={uploads} />
    </>
  )
}

type Reply = { status: number; body?: unknown } | 'network'

let reply: Reply = 'network'

class FakeXhr {
  status = 0
  responseText = ''
  withCredentials = false
  upload: { onprogress: ((event: unknown) => void) | null } = {
    onprogress: null,
  }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  open() {}
  send() {
    queueMicrotask(() => {
      if (reply === 'network') {
        this.onerror?.()
        return
      }
      this.status = reply.status
      this.responseText =
        reply.body === undefined ? '' : JSON.stringify(reply.body)
      this.onload?.()
    })
  }
}

const quota = {
  usedImages: 0,
  maxImages: 20,
  usedBytes: 0,
  maxBytes: 100_000_000,
  maxFileBytes: 20 * 1024 * 1024,
}

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string) => {
      const body = path.endsWith('/quota')
        ? quota
        : { images: [], uploadsEnabled: true }
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
    }),
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  stubFetch()
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const file = () =>
  new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })

const failing = (status: number, body?: unknown): Reply => ({ status, body })

const generic = 'Could not upload the image.'
const tooLarge = 'The image is larger than 5 MB.'

// The gallery and the photobook (R-53-03): what each shows per failure.
const galleryRows: Array<[string, Reply, string]> = [
  ['network failure', 'network', generic],
  ['400', failing(400, { error: 'invalid' }), generic],
  ['401', failing(401, { error: 'unauthorized' }), generic],
  [
    '413 too_large',
    failing(413, { error: 'too_large', maxFileBytes: 5 * 1024 * 1024 }),
    tooLarge,
  ],
  [
    '413 quota_exceeded',
    failing(413, { error: 'quota_exceeded' }),
    'Image limit reached',
  ],
  ['415', failing(415, { error: 'unsupported_type' }), generic],
  ['429', failing(429, { error: 'rate_limited' }), generic],
  ['500', failing(500, { error: 'internal' }), generic],
  ['503', failing(503, { error: 'uploads_paused' }), 'Uploads are paused'],
]

describe('gallery upload messages', () => {
  it.each(galleryRows)(
    'T-53-03 %s shows its message',
    async (_name, next, message) => {
      reply = next
      const { container } = render(<Gallery spotId="s" canEdit />)
      await waitFor(() =>
        expect(screen.getByTestId('image-drop')).toBeVisible(),
      )
      await waitFor(() =>
        expect(screen.getByTestId('quota-counter')).toBeVisible(),
      )
      const input = container.querySelector(
        'input[type=file]',
      ) as HTMLInputElement
      fireEvent.change(input, { target: { files: [file()] } })
      await waitFor(() =>
        expect(screen.getAllByText(message, { exact: false })[0]).toBeVisible(),
      )
      const dropZone = screen.getByTestId('image-drop')
      if (next !== 'network' && next.status === 503) {
        expect(dropZone).toHaveAttribute('aria-disabled', 'true')
      } else {
        expect(dropZone).not.toHaveAttribute('aria-disabled', 'true')
      }
    },
  )
})

// 401 signs out instead of showing a message; 503 and a full quota stop the run.
const photobookRows: Array<[string, Reply, string | null]> = [
  ['network failure', 'network', generic],
  ['400', failing(400, { error: 'invalid' }), generic],
  ['401', failing(401, { error: 'unauthorized' }), null],
  [
    '413 too_large',
    failing(413, { error: 'too_large', maxFileBytes: 5 * 1024 * 1024 }),
    tooLarge,
  ],
  [
    '413 quota_exceeded',
    failing(413, { error: 'quota_exceeded' }),
    'Image limit reached',
  ],
  [
    '415',
    failing(415, { error: 'unsupported_type' }),
    'This is not a supported image type.',
  ],
  [
    '429',
    failing(429, { error: 'rate_limited' }),
    'Too many uploads, try again in a moment.',
  ],
  ['500', failing(500, { error: 'internal' }), generic],
  ['503', failing(503, { error: 'uploads_paused' }), 'Uploads are paused'],
]

describe('photobook upload messages', () => {
  it.each(photobookRows)(
    'T-53-03 %s shows its message',
    async (_name, next, message) => {
      reply = next
      const onAuthLost = vi.fn()
      render(<PhotobookUpload onAuthLost={onAuthLost} />)
      fireEvent.change(screen.getByTestId('photo-file-input'), {
        target: { files: [file()] },
      })
      await waitFor(() =>
        expect(screen.getByTestId('upload-item')).toHaveAttribute(
          'data-status',
          'ready',
        ),
      )
      fireEvent.click(screen.getByTestId('upload-start'))
      if (message === null) {
        await waitFor(() => expect(onAuthLost).toHaveBeenCalledTimes(1))
        return
      }
      await waitFor(() =>
        expect(screen.getAllByText(message, { exact: false })[0]).toBeVisible(),
      )
      expect(onAuthLost).not.toHaveBeenCalled()
    },
  )
})
