/** @vitest-environment jsdom */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  listImages: vi.fn(),
  getQuota: vi.fn(),
  deleteImage: vi.fn(),
  uploadImage: vi.fn(),
}))

const account = vi.hoisted(() => ({ compressPhotos: true }))
const saver = vi.hoisted(() => ({ on: false }))
vi.mock('../lib/data-saver', () => ({ useDataSaver: () => saver }))
vi.mock('../session', () => ({ useSession: () => ({ user: account }) }))

import { deleteImage, getQuota, listImages, uploadImage } from './client'
import { Gallery } from './Gallery'

const image = {
  id: '50000000-0000-4000-8000-000000000001',
  tripId: '10000000-0000-4000-8000-000000000001',
  spotId: '20000000-0000-4000-8000-000000000001',
  url: '/images/1/file',
  bytes: 1000,
  width: 10,
  height: 10,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  sourceUrl: null,
  credit: null,
  license: null,
  lat: null,
  lng: null,
  takenAt: null,
  placeSource: null,
  caption: null,
  zoom: null,
  original: null,
}
const quota = {
  usedImages: 1,
  maxImages: 10,
  usedBytes: 1000,
  maxBytes: 100000,
  maxFileBytes: 5000,
}

describe('Gallery errors', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.mocked(getQuota).mockResolvedValue(quota)
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('T-55-09 B3 a failed load says the photos could not be loaded', async () => {
    vi.mocked(listImages).mockRejectedValue(new Error('500'))
    render(<Gallery spotId={image.spotId} canEdit />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The photos could not be loaded.',
    )
    expect(screen.queryByText('Could not upload the image.')).toBeNull()
  })

  it('T-71-02 a refetch keeps the gallery on screen, also when it fails', async () => {
    vi.mocked(listImages).mockResolvedValue({
      images: [image],
      uploadsEnabled: true,
    })
    const page = render(<Gallery spotId={image.spotId} canEdit />)
    const remove = await screen.findByRole('button', { name: 'Delete image' })

    vi.mocked(listImages).mockRejectedValue(new Error('500'))
    await act(async () => {
      page.rerender(<Gallery spotId={image.spotId} canEdit revision={1} />)
      expect(remove).toBeInTheDocument()
    })
    expect(listImages).toHaveBeenCalledTimes(2)
    expect(remove).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('T-55-09 B3 a failed delete says the photo could not be deleted and keeps the photo (de)', async () => {
    await i18n.changeLanguage('de')
    vi.mocked(listImages).mockResolvedValue({
      images: [image],
      uploadsEnabled: true,
    })
    vi.mocked(deleteImage).mockRejectedValue(new Error('offline'))
    render(<Gallery spotId={image.spotId} canEdit />)
    const remove = await screen.findByRole('button', { name: 'Bild löschen' })
    await act(async () => {
      fireEvent.click(remove)
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Das Foto konnte nicht gelöscht werden. Versuche es erneut.',
    )
    expect(
      screen.getByRole('button', { name: 'Bild löschen' }),
    ).toBeInTheDocument()
  })
})

describe('gallery compress switch', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.mocked(getQuota).mockResolvedValue(quota)
    vi.mocked(listImages).mockResolvedValue({
      images: [],
      uploadsEnabled: true,
    })
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
    account.compressPhotos = true
  })

  const files = ['a.jpg', 'b.jpg'].map(
    (name) => new File(['x'], name, { type: 'image/jpeg' }),
  )
  const toggle = () => screen.getByRole('switch', { name: /Compress photos/ })

  it('T-67-19 the gallery switch starts at the setting and a running batch keeps its value', async () => {
    account.compressPhotos = false
    let finish = () => undefined as void
    vi.mocked(uploadImage).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(image)
        }),
    )
    const view = render(<Gallery spotId={image.spotId} canEdit />)
    await screen.findByTestId('gallery-compress')
    expect(toggle()).not.toBeChecked()
    fireEvent.change(view.container.querySelector('input[type=file]')!, {
      target: { files },
    })
    await waitFor(() => expect(uploadImage).toHaveBeenCalledTimes(1))
    expect(toggle()).toBeDisabled()
    account.compressPhotos = true
    view.rerender(<Gallery spotId={image.spotId} canEdit />)
    await act(async () => finish())
    await waitFor(() => expect(uploadImage).toHaveBeenCalledTimes(2))
    await act(async () => finish())
    expect(
      vi.mocked(uploadImage).mock.calls.map((call) => call[3]?.compress),
    ).toEqual([false, false])
  })

  it('T-67-19 the gallery switch changes only the uploads made there', async () => {
    vi.mocked(uploadImage).mockResolvedValue(image)
    const view = render(<Gallery spotId={image.spotId} canEdit />)
    await screen.findByTestId('gallery-compress')
    expect(toggle()).toBeChecked()
    fireEvent.click(toggle())
    await act(async () => {
      fireEvent.change(view.container.querySelector('input[type=file]')!, {
        target: { files: [files[0]] },
      })
    })
    expect(vi.mocked(uploadImage).mock.calls[0]?.[3]?.compress).toBe(false)
    expect(account.compressPhotos).toBe(true)
  })
})

describe('gallery viewer', () => {
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
    vi.unstubAllGlobals()
    saver.on = false
  })

  it('T-67-14 with low data the viewer shows the preview of a new upload', async () => {
    await i18n.changeLanguage('en')
    saver.on = true
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:preview' }),
    )
    const uploaded = { ...image, id: '50000000-0000-4000-8000-000000000002' }
    vi.mocked(getQuota).mockResolvedValue(quota)
    vi.mocked(listImages)
      .mockResolvedValueOnce({ images: [], uploadsEnabled: true })
      .mockResolvedValue({ images: [uploaded], uploadsEnabled: true })
    vi.mocked(uploadImage).mockResolvedValue(uploaded)
    const view = render(
      <ConfirmProvider>
        <Gallery spotId={image.spotId} canEdit />
      </ConfirmProvider>,
    )
    await screen.findByTestId('gallery-compress')
    fireEvent.change(view.container.querySelector('input[type=file]')!, {
      target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Photo' }))
    expect(await screen.findByTestId('viewer-photo')).toHaveAttribute(
      'src',
      'blob:preview',
    )
  })
})
