/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { ApiError } from '../api/http'
import * as client from '../members/client'
import { JoinPage } from './JoinPage'

vi.mock('../members/client', () => ({
  previewJoin: vi.fn(),
  acceptJoin: vi.fn(),
}))
vi.mock('../session', () => ({
  useSession: () => ({ status: 'ready', user: { id: 'u' }, reload: vi.fn() }),
}))

const preview = {
  tripName: 'Sardinia',
  ownerName: 'Ana',
  memberCount: 2,
  role: 'editor',
}

function open() {
  render(
    <MemoryRouter initialEntries={['/join/abc']}>
      <Routes>
        <Route path="/join/:code" element={<JoinPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('join page failures', () => {
  async function join(error: ApiError) {
    vi.mocked(client.previewJoin).mockResolvedValue(preview as never)
    vi.mocked(client.acceptJoin).mockRejectedValue(error)
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Join trip' }))
  }

  it('T-55-07 a 410 used from Join trip shows the used text', async () => {
    await join(new ApiError(410, { error: 'used' } as never))
    expect(await screen.findByText(/already been used|used/i)).toBeVisible()
  })

  it('T-55-07 a 410 expired from Join trip shows the expired text', async () => {
    await join(new ApiError(410, { error: 'expired' } as never))
    expect(await screen.findByText(/expired/i)).toBeVisible()
  })

  it('T-55-07 Join trip works again after a 429', async () => {
    await join(new ApiError(429))
    await screen.findByText(/Too many attempts/)
    vi.mocked(client.acceptJoin).mockResolvedValue('t1')
    fireEvent.click(screen.getByRole('button', { name: 'Join trip' }))
    await vi.waitFor(() => expect(client.acceptJoin).toHaveBeenCalledTimes(2))
  })

  it('T-55-07 Try again loads the invite after a 429', async () => {
    vi.mocked(client.previewJoin).mockRejectedValueOnce(new ApiError(429))
    open()
    await screen.findByText(/Too many attempts/)
    vi.mocked(client.previewJoin).mockResolvedValue(preview as never)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByRole('button', { name: 'Join trip' }),
    ).toBeVisible()
  })

  it('T-55-07 a 410 expired or revoked shows the expired text', async () => {
    await join(new ApiError(410, { error: 'revoked' } as never))
    expect(await screen.findByText(/expired/i)).toBeVisible()
  })

  it('T-55-07 a 404 from Join trip shows the invalid-invite page', async () => {
    await join(new ApiError(404))
    expect(await screen.findByTestId('join-invalid')).toBeVisible()
  })

  it('T-55-07 a 429 from Join trip says wait, and the button stays usable', async () => {
    await join(new ApiError(429))
    expect(await screen.findByText(/Too many attempts/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Join trip' })).toBeEnabled()
  })

  it('T-55-07 a 429 on loading says wait and offers Retry', async () => {
    vi.mocked(client.previewJoin).mockRejectedValue(new ApiError(429))
    open()
    expect(await screen.findByText(/Too many attempts/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })
})
