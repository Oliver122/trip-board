/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  listImages: vi.fn(),
  getQuota: vi.fn(),
  deleteImage: vi.fn(),
}))

import { deleteImage, getQuota, listImages } from './client'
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
