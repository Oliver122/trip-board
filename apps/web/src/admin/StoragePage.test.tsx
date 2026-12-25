/** @vitest-environment jsdom */
import type {
  AdminOps,
  AdminStorage,
  AdminStorageBackend,
} from '@tripboard/shared'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { StoragePage } from './StoragePage'
import * as client from './client'

vi.mock('./client', () => ({
  getStorage: vi.fn(),
  getStorageBackend: vi.fn(),
  getOps: vi.fn(),
}))

const gb = 1024 * 1024 * 1024

const storage: AdminStorage = {
  dbBytes: 1,
  dbCapacityBytes: gb,
  blobBytes: 1,
  blobCapacityBytes: gb,
  capacityWarnPct: 80,
  dbGrowthBytes: null,
  blobGrowthBytes: null,
  dbFullInDays: null,
  blobFullInDays: null,
  tables: [],
  biggestUsers: [],
  biggestTrips: [],
  served30d: 1.2 * gb,
  servedRatio: 4.3,
}

const backend: AdminStorageBackend = {
  provider: 'minio',
  endpointHost: 'localhost:9000',
  bucket: 'tripboard',
  region: 'us-east-1',
  reachable: true,
  latencyMs: 42,
  error: null,
}

function ops(days: number, reads = 3): AdminOps {
  return {
    startedAt: '2026-12-01T00:00:00.000Z',
    waitingDeletions: { count: 0, oldestAt: null },
    jobs: [],
    days: Array.from({ length: days }, (_, index) => ({
      day: new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10),
      apiStarts: 0,
      http5xx: 0,
      http429: 0,
      imageReads: reads,
      imageBytesServed: reads * 1024 * 1024,
      discordDmSent: 0,
      discordDmRefused: 0,
      discordDmFailed: 0,
    })),
  }
}

function open(url = '/admin/storage') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <StoragePage />
    </MemoryRouter>,
  )
}

const chart = () => screen.getByTestId('chart-traffic')

beforeEach(() => {
  vi.mocked(client.getStorage).mockResolvedValue(storage)
  vi.mocked(client.getStorageBackend).mockResolvedValue(backend)
  vi.mocked(client.getOps).mockImplementation(async (range) =>
    ops(Number.parseInt(range, 10)),
  )
})

afterEach(async () => {
  cleanup()
  vi.resetAllMocks()
  await act(() => i18n.changeLanguage('en'))
})

describe('StoragePage photo storage card', () => {
  it('T-59-08 shows where photos are stored, green when reachable', async () => {
    open()
    const status = await screen.findByTestId('storage-status')
    expect(status).toHaveTextContent('Reachable · 42 ms')
    expect(status).toHaveAttribute('data-status', 'ok')
    const card = within(screen.getByTestId('storage-backend'))
    for (const text of [
      'Photo storage',
      'MinIO (local)',
      'localhost:9000',
      'tripboard',
      'us-east-1',
    ]) {
      expect(card.getByText(text)).toBeInTheDocument()
    }
  })

  it('T-59-08 is amber without the permission to check the bucket', async () => {
    vi.mocked(client.getStorageBackend).mockResolvedValue({
      ...backend,
      provider: 'b2',
      latencyMs: null,
      error: 'AccessDenied',
    })
    open()
    const status = await screen.findByTestId('storage-status')
    expect(status).toHaveTextContent(
      'Reachable · no permission to check the bucket',
    )
    expect(status).toHaveAttribute('data-status', 'denied')
    expect(screen.getByText('Backblaze B2')).toBeInTheDocument()
  })

  it('T-59-08 is red with the error name when not reachable', async () => {
    vi.mocked(client.getStorageBackend).mockResolvedValue({
      ...backend,
      reachable: false,
      latencyMs: null,
      error: 'NoSuchBucket',
    })
    open()
    const status = await screen.findByTestId('storage-status')
    expect(status).toHaveTextContent('Not reachable · NoSuchBucket')
    expect(status).toHaveAttribute('data-status', 'down')
  })

  it('T-59-08 has loading and error states, and refresh asks again', async () => {
    let fail: (error: Error) => void = () => {}
    vi.mocked(client.getStorageBackend).mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject
      }),
    )
    open()
    const card = within(screen.getByTestId('storage-backend'))
    const refresh = card.getByRole('button', { name: 'Refresh' })
    expect(card.getByRole('status')).toBeInTheDocument()
    expect(refresh).toBeDisabled()
    await act(async () => fail(new Error('500')))
    expect(card.getByRole('alert')).toHaveTextContent(
      'The photo storage could not be checked.',
    )
    fireEvent.click(refresh)
    expect(await card.findByTestId('storage-status')).toBeInTheDocument()
    expect(card.queryByRole('alert')).toBeNull()
    expect(client.getStorageBackend).toHaveBeenCalledTimes(2)
  })
})

describe('StoragePage photo traffic', () => {
  it('T-59-08 follows the range and shows the table with the toggle', async () => {
    open()
    const toggle = await screen.findByRole('button', { name: 'Show as table' })
    expect(client.getOps).toHaveBeenLastCalledWith('30d', expect.anything())
    expect(chart()).toHaveAttribute('data-points', '30')
    expect(await screen.findByTestId('served-30d')).toHaveTextContent(
      'Served in the last 30 days: 1.2 GB · 4.3 × stored',
    )
    fireEvent.click(toggle)
    const table = within(chart()).getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(31)
    expect(within(table).getAllByText('3 MB')).toHaveLength(30)

    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await screen.findByRole('button', { name: 'Show as table' })
    expect(client.getOps).toHaveBeenLastCalledWith('7d', expect.anything())
    expect(chart()).toHaveAttribute('data-points', '7')
  })

  it('T-59-08 reads the range from the URL', async () => {
    open('/admin/storage?range=90d')
    await screen.findByRole('button', { name: 'Show as table' })
    expect(client.getOps).toHaveBeenCalledWith('90d', expect.anything())
    expect(chart()).toHaveAttribute('data-points', '90')
  })

  it('T-59-08 shows the empty state and no ratio with nothing stored', async () => {
    vi.mocked(client.getOps).mockResolvedValue(ops(30, 0))
    vi.mocked(client.getStorage).mockResolvedValue({
      ...storage,
      served30d: 0,
      servedRatio: null,
    })
    open()
    expect(
      await screen.findByText('No photos served in this range'),
    ).toBeInTheDocument()
    const served = await screen.findByTestId('served-30d')
    expect(served).toHaveTextContent('Served in the last 30 days: 0 MB')
    expect(served).not.toHaveTextContent('×')
  })

  it('T-59-08 has its own loading and error states', async () => {
    vi.mocked(client.getOps).mockRejectedValueOnce(new Error('500'))
    open()
    expect(within(chart()).getByRole('status')).toBeInTheDocument()
    const alert = await within(chart()).findByRole('alert')
    expect(alert).toHaveTextContent('Photo traffic could not be loaded.')
    // the card does not depend on the traffic request
    expect(await screen.findByTestId('storage-status')).toBeInTheDocument()
    fireEvent.click(within(chart()).getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByRole('button', { name: 'Show as table' }),
    ).toBeInTheDocument()
  })

  it('T-59-08 shows the German texts', async () => {
    await act(() => i18n.changeLanguage('de'))
    open()
    expect(await screen.findByTestId('storage-status')).toHaveTextContent(
      'Erreichbar · 42 ms',
    )
    expect(screen.getByText('Fotospeicher')).toBeInTheDocument()
    expect(screen.getByText('MinIO (lokal)')).toBeInTheDocument()
    expect(await screen.findByTestId('served-30d')).toHaveTextContent(
      'In den letzten 30 Tagen ausgeliefert: 1,2 GB · 4,3 × des Speicherbestands',
    )
    expect(screen.getByText('Fotoverkehr')).toBeInTheDocument()
  })
})
