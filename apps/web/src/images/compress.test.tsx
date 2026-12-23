/** @vitest-environment jsdom */
import type { Photo } from '@tripboard/shared'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hoverClass } from '../components/ui/hover'
import i18n from '../i18n'
import { uploadPhoto } from '../photobook/client'
import { UploadDialog } from '../photobook/UploadDialog'
import { useUploads } from '../photobook/use-uploads'
import { addImageFromCommons, addImageFromUrl, uploadImage } from './client'
import { DraftPhotos } from './DraftPhotos'
import { sendQueuedPhotos, type QueuedPhoto } from './queue'

const session = vi.hoisted(() => ({ compressPhotos: true }))
vi.mock('../session', () => ({
  useSession: () => ({ user: { compressPhotos: session.compressPhotos } }),
}))
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  getQuota: () => Promise.resolve({ maxFileBytes: 25 * 1024 * 1024 }),
  uploadImage: vi.fn(),
  addImageFromUrl: vi.fn(),
  addImageFromCommons: vi.fn(),
}))
vi.mock('../photobook/client', () => ({ uploadPhoto: vi.fn() }))
vi.mock('./Suggestions', () => ({ Suggestions: () => null }))

let pending: Array<() => void> = []

beforeEach(async () => {
  await i18n.changeLanguage('en')
  session.compressPhotos = true
  pending = []
  vi.mocked(uploadPhoto).mockImplementation(
    () =>
      new Promise<Photo>((resolve) => {
        pending.push(() => resolve({} as Photo))
      }),
  )
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const jpeg = (name: string, bytes = 1_000_000) =>
  new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' })

function Review() {
  const uploads = useUploads({
    tripId: 't',
    enabled: true,
    onUploaded: () => undefined,
    onDone: () => undefined,
    onAuthLost: () => undefined,
  })
  return (
    <>
      <input
        type="file"
        data-testid="pick"
        onChange={(event) => uploads.take([...(event.target.files ?? [])])}
      />
      <button
        type="button"
        data-testid="reopen"
        className={hoverClass.link}
        onClick={uploads.show}
      />
      <UploadDialog uploads={uploads} />
    </>
  )
}

async function pick(...files: File[]) {
  fireEvent.change(screen.getByTestId('pick'), { target: { files } })
  await waitFor(() => expect(screen.getByTestId('upload-start')).toBeEnabled())
}

const reviewSwitch = () => screen.getByTestId('compress-switch')
const sent = () =>
  vi.mocked(uploadPhoto).mock.calls.map(([, body]) => body.get('compress'))

async function answer() {
  await waitFor(() => expect(pending).toHaveLength(1))
  await act(async () => {
    pending.shift()?.()
    await Promise.resolve()
  })
}

describe('compress switch in the review dialog', () => {
  it.each([true, false])(
    'T-67-19 starts at the setting %s',
    async (setting) => {
      session.compressPhotos = setting
      render(<Review />)
      await pick(jpeg('a.jpg'))
      expect(reviewSwitch()).toHaveAttribute('aria-checked', String(setting))
    },
  )

  it('T-67-19 shows the size of the files only while off', async () => {
    render(<Review />)
    await pick(jpeg('a.jpg'), jpeg('b.jpg'))
    expect(screen.queryByTestId('compress-switch-size')).toBeNull()
    fireEvent.click(reviewSwitch())
    expect(screen.getByTestId('compress-switch-size')).toHaveTextContent(
      'Originals: 2.0 MB',
    )
    fireEvent.click(reviewSwitch())
    expect(screen.queryByTestId('compress-switch-size')).toBeNull()
  })

  it('T-67-19 every file of a batch sends the value from its start, before the file', async () => {
    render(<Review />)
    await pick(jpeg('a.jpg'), jpeg('b.jpg'))
    fireEvent.click(reviewSwitch())
    fireEvent.click(screen.getByTestId('upload-start'))
    await waitFor(() => expect(pending).toHaveLength(1))
    expect(reviewSwitch()).toBeDisabled()
    // Opened again during the run: still the run's value, not the setting.
    fireEvent.click(screen.getByText('Close', { selector: 'button' }))
    fireEvent.click(screen.getByTestId('reopen'))
    expect(reviewSwitch()).toHaveAttribute('aria-checked', 'false')
    await answer()
    await answer()
    expect(sent()).toEqual(['false', 'false'])
    const names = [...vi.mocked(uploadPhoto).mock.calls[0]![1].keys()]
    expect(names.indexOf('compress')).toBeLessThan(names.indexOf('file'))
  })

  it('T-67-19 goes back to the setting when the dialog is opened again', async () => {
    render(<Review />)
    await pick(jpeg('a.jpg'))
    fireEvent.click(reviewSwitch())
    fireEvent.click(screen.getByText('Cancel', { selector: 'button' }))
    await pick(jpeg('a.jpg'))
    expect(reviewSwitch()).toHaveAttribute('aria-checked', 'true')
  })
})

let queued: QueuedPhoto[] = []

function Draft() {
  const [photos, setPhotos] = useState<QueuedPhoto[]>([])
  queued = photos
  return (
    <DraftPhotos
      tripId="t"
      lat={0}
      lng={0}
      photos={photos}
      onChange={setPhotos}
      autoOpenSuggestions={false}
    />
  )
}

const draftSwitch = () => screen.getByTestId('draft-compress-switch')

async function drop(data: Record<string, string>, files: File[] = []) {
  const count = queued.length
  fireEvent.drop(screen.getByTestId('draft-image-drop'), {
    dataTransfer: {
      files,
      types: files.length ? ['Files'] : Object.keys(data),
      getData: (type: string) => data[type] ?? '',
    },
  })
  await waitFor(() => expect(queued.length).toBeGreaterThan(count))
}

describe('compress switch in add mode', () => {
  it.each([true, false])(
    'T-67-19 starts at the setting %s and sends it',
    async (setting) => {
      session.compressPhotos = setting
      render(<Draft />)
      expect(draftSwitch()).toHaveAttribute('aria-checked', String(setting))
      await drop({}, [jpeg('a.jpg')])
      await sendQueuedPhotos('s', queued, i18n.t)
      expect(uploadImage).toHaveBeenCalledWith(
        's',
        expect.any(File),
        expect.any(Function),
        { compress: setting, fromWeb: undefined },
      )
    },
  )

  it('T-67-19 a later toggle applies to the queued files, with the size line', async () => {
    render(<Draft />)
    await drop({}, [jpeg('a.jpg')])
    expect(screen.queryByTestId('draft-compress-switch-size')).toBeNull()
    fireEvent.click(draftSwitch())
    expect(screen.getByTestId('draft-compress-switch-size')).toHaveTextContent(
      'Originals: 1.0 MB',
    )
    await drop({}, [jpeg('b.jpg')])
    await sendQueuedPhotos('s', queued, i18n.t)
    expect(
      vi.mocked(uploadImage).mock.calls.map((call) => call[3]?.compress),
    ).toEqual([false, false])
  })

  it('R-67-07 marks a dropped data: image as from the web, not as an original', async () => {
    session.compressPhotos = false
    render(<Draft />)
    await drop({ 'text/plain': 'data:image/png;base64,iVBORw0KGgo=' })
    expect(queued[0]).toMatchObject({ kind: 'file', fromWeb: true })
    expect(screen.queryByTestId('draft-compress-switch-size')).toBeNull()
    await sendQueuedPhotos('s', queued, i18n.t)
    expect(vi.mocked(uploadImage).mock.calls[0]![3]).toMatchObject({
      fromWeb: true,
    })
    expect(addImageFromUrl).not.toHaveBeenCalled()
    expect(addImageFromCommons).not.toHaveBeenCalled()
  })
})
