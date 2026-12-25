/** @vitest-environment jsdom */
import type { Photo } from '@tripboard/shared'
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import { uploadPhoto } from './client'
import { DropOverlay, useFileDrop } from './file-drop'
import { Toolbar } from './Toolbar'
import { UploadDialog } from './UploadDialog'
import { locationsKey, useUploads } from './use-uploads'

vi.mock('../images/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../images/client')>()),
  getQuota: () => Promise.resolve({ maxFileBytes: 1_000_000 }),
}))
vi.mock('./client', () => ({ uploadPhoto: vi.fn() }))
vi.mock('../session', () => ({ useSession: () => ({ user: null }) }))

const store = new Map<string, string>()
const onDone = vi.fn()

/** One entry per upload that waits for its answer. */
let pending: Array<{ ok: () => void; fail: (error: Error) => void }> = []

beforeEach(async () => {
  await i18n.changeLanguage('en')
  store.clear()
  pending = []
  onDone.mockReset()
  vi.mocked(uploadPhoto).mockImplementation(
    () =>
      new Promise<Photo>((resolve, reject) => {
        pending.push({ ok: () => resolve({} as Photo), fail: reject })
      }),
  )
  // This Node's jsdom has no usable localStorage.
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  })
})

afterEach(() => {
  cleanup()
})

function Host({ enabled = true }: { enabled?: boolean }) {
  const uploads = useUploads({
    tripId: 't',
    enabled,
    onUploaded: () => undefined,
    onDone,
    onAuthLost: () => undefined,
  })
  return (
    <>
      <Toolbar
        days={[]}
        currentDay={null}
        onDay={() => undefined}
        uploads={uploads}
        pictures={{ open: false, onToggle: () => undefined }}
        map={null}
      />
      <UploadDialog uploads={uploads} />
    </>
  )
}

function pick(names: string[], big = false) {
  const files = names.map(
    (name) =>
      new File(
        [
          big
            ? new Uint8Array(2_000_000)
            : readFileSync(join(process.cwd(), 'src/photobook/fixtures', name)),
        ],
        name,
        { type: name.endsWith('.png') ? 'image/png' : 'image/jpeg' },
      ),
  )
  fireEvent.change(screen.getByTestId('photo-file-input'), {
    target: { files },
  })
}

const three = ['gps-shibuya.jpg', 'gps-kyoto.jpg', 'no-gps.png']

async function startRun(names = three) {
  pick(names)
  await waitFor(() => expect(screen.getByTestId('upload-start')).toBeEnabled())
  fireEvent.click(screen.getByTestId('upload-start'))
}

/** Answers the upload that is waiting. */
async function answer(error?: Error) {
  await waitFor(() => expect(pending).toHaveLength(1))
  const next = pending.shift()
  await act(async () => {
    if (error) next?.fail(error)
    else next?.ok()
    await Promise.resolve()
  })
}

describe('photobook upload review', () => {
  it('T-47-08 summarises located and unlocated files and obeys the switch', async () => {
    render(<Host />)
    pick(three)
    await waitFor(() =>
      expect(screen.getByTestId('upload-summary')).toHaveTextContent(
        '2 with location · 1 without',
      ),
    )
    expect(screen.getAllByTestId('upload-item')).toHaveLength(3)
    fireEvent.click(screen.getByTestId('photo-locations-switch'))
    expect(screen.getByTestId('upload-summary')).toHaveTextContent(
      '0 with location · 3 without',
    )
    expect(window.localStorage.getItem(locationsKey)).toBe('0')
  })

  it('T-47-08 lists a file over the limit as skipped and keeps the others ready', async () => {
    render(<Host />)
    pick(['gps-shibuya.jpg'])
    await waitFor(() =>
      expect(screen.getByTestId('upload-item')).toHaveAttribute(
        'data-status',
        'ready',
      ),
    )
    cleanup()
    render(<Host />)
    pick(['huge.jpg'], true)
    await waitFor(() =>
      expect(screen.getByTestId('upload-item')).toHaveAttribute(
        'data-status',
        'skipped',
      ),
    )
    expect(screen.getByTestId('upload-item')).toHaveTextContent('larger than')
    expect(screen.getByTestId('upload-start')).toBeDisabled()
  })

  it('R-56-10 disables the button and says so while uploads are paused', () => {
    render(<Host enabled={false} />)
    expect(screen.getByTestId('add-photos')).toBeDisabled()
    expect(screen.getByTestId('uploads-paused')).toHaveTextContent(
      'Uploads are paused',
    )
  })

  it('R-56-11 goes on when closed, reopens from the button and closes when all are done', async () => {
    render(<Host />)
    await startRun()
    fireEvent.click(screen.getByText('Close', { selector: 'button' }))
    expect(screen.queryByTestId('upload-review')).toBeNull()
    expect(screen.getByTestId('add-photos')).toHaveTextContent(
      'Uploading 1 of 3',
    )
    await answer()
    fireEvent.click(screen.getByTestId('add-photos'))
    expect(screen.getByTestId('upload-progress')).toBeInTheDocument()
    await answer()
    await answer()
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(3))
    expect(screen.queryByTestId('upload-review')).toBeNull()
    expect(screen.getByTestId('add-photos')).toHaveTextContent('Add photos')
  })

  it('R-56-11 opens again with the failed file and its reason', async () => {
    render(<Host />)
    await startRun()
    fireEvent.click(screen.getByText('Close', { selector: 'button' }))
    await answer()
    await answer(new ApiError(429, { error: 'rate_limited' }))
    await answer()
    await waitFor(() =>
      expect(screen.getByTestId('upload-review')).toBeInTheDocument(),
    )
    const failed = screen.getAllByTestId('upload-item')[1]
    expect(failed).toHaveAttribute('data-status', 'failed')
    expect(failed).toHaveTextContent('Too many uploads')
    expect(onDone).not.toHaveBeenCalled()
  })

  it('R-56-11 keeps the dialog when a file was skipped', async () => {
    render(<Host />)
    const good = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    const bad = new File(['x'], 'a.txt', { type: 'text/plain' })
    fireEvent.change(screen.getByTestId('photo-file-input'), {
      target: { files: [good, bad] },
    })
    await waitFor(() =>
      expect(screen.getByTestId('upload-start')).toBeEnabled(),
    )
    fireEvent.click(screen.getByTestId('upload-start'))
    await answer()
    expect(screen.getByTestId('upload-review')).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('R-56-11 does not bring back files after closing during the read', async () => {
    render(<Host />)
    pick(['gps-shibuya.jpg'])
    fireEvent.click(screen.getByText('Cancel', { selector: 'button' }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
    expect(screen.queryByTestId('upload-review')).toBeNull()
  })
})

describe('file drop (R-56-10)', () => {
  const onFiles = vi.fn()

  function Area({ active = true }: { active?: boolean }) {
    const drop = useFileDrop({ active, onFiles })
    return (
      <div data-testid="area" {...drop.handlers}>
        <span data-testid="child" />
        {drop.dragging ? <DropOverlay /> : null}
      </div>
    )
  }

  const transfer = (...types: string[]) => ({
    types,
    files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
    dropEffect: 'copy',
  })
  const area = () => screen.getByTestId('area')

  /** jsdom has no DragEvent, so `relatedTarget` has to be set by hand. */
  function leave(to: Element) {
    const event = createEvent.dragLeave(area())
    Object.defineProperty(event, 'relatedTarget', { value: to })
    fireEvent(area(), event)
  }

  beforeEach(() => {
    onFiles.mockReset()
  })

  it('shows the overlay for files, keeps it over children and takes the drop', () => {
    render(<Area />)
    const dataTransfer = transfer('Files')
    fireEvent.dragEnter(area(), { dataTransfer })
    expect(screen.getByTestId('drop-overlay')).toHaveTextContent(
      'Drop photos to add them',
    )
    leave(screen.getByTestId('child'))
    expect(screen.getByTestId('drop-overlay')).toBeInTheDocument()
    leave(document.body)
    expect(screen.queryByTestId('drop-overlay')).toBeNull()
    fireEvent.dragOver(area(), { dataTransfer })
    // False means the default was prevented.
    expect(fireEvent.drop(area(), { dataTransfer })).toBe(false)
    expect(onFiles).toHaveBeenCalledWith(dataTransfer.files)
    expect(screen.queryByTestId('drop-overlay')).toBeNull()
  })

  it.each([
    ['text', ['text/plain']],
    ['a link', ['text/uri-list', 'text/plain']],
    ['an image of the page', ['Files', 'text/uri-list', 'text/html']],
  ])('leaves %s alone', (_name, types) => {
    render(<Area />)
    const dataTransfer = transfer(...types)
    expect(fireEvent.dragOver(area(), { dataTransfer })).toBe(true)
    expect(screen.queryByTestId('drop-overlay')).toBeNull()
    expect(fireEvent.drop(area(), { dataTransfer })).toBe(true)
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('takes nothing when not active, and still keeps the browser on the page', () => {
    const { rerender } = render(<Area />)
    const dataTransfer = transfer('Files')
    fireEvent.dragOver(area(), { dataTransfer })
    rerender(<Area active={false} />)
    expect(screen.queryByTestId('drop-overlay')).toBeNull()
    expect(fireEvent.dragOver(area(), { dataTransfer })).toBe(false)
    expect(dataTransfer.dropEffect).toBe('none')
    expect(fireEvent.drop(area(), { dataTransfer })).toBe(false)
    expect(onFiles).not.toHaveBeenCalled()
  })
})
