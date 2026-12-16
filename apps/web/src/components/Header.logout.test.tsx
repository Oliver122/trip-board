/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { ApiError } from '../api/http'
import { ThemeProvider } from '../theme'
import { Header } from './Header'

const request = vi.hoisted(() => vi.fn())
vi.mock('../api/http', async (original) => ({
  ...(await original<typeof import('../api/http')>()),
  request,
}))
vi.mock('../dev-login', () => ({ DevLoginBadge: () => null }))
vi.mock('../session', () => ({
  useSession: () => ({
    status: 'ready',
    user: { id: 'u', username: 'ana', avatarUrl: null, appRole: 'user' },
  }),
}))

const assign = vi.fn()

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal('location', { ...window.location, assign })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function logOut() {
  render(
    <ThemeProvider>
      <MemoryRouter>
        <Header />
      </MemoryRouter>
    </ThemeProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: /Account/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Log out' }))
}

describe('log out', () => {
  it('T-55-07 204 goes to /login', async () => {
    request.mockResolvedValue(new Response(null, { status: 204 }))
    await logOut()
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
  })

  it('T-55-07 401 goes to /login', async () => {
    request.mockRejectedValue(new ApiError(401))
    await logOut()
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
  })

  it('T-55-07 500 and a network failure show the toast and stay', async () => {
    request.mockRejectedValue(new ApiError(500))
    await logOut()
    expect(
      await screen.findByText('Could not log out. Try again.'),
    ).toBeVisible()
    expect(assign).not.toHaveBeenCalled()
    cleanup()
    request.mockRejectedValue(new ApiError(0))
    await logOut()
    expect(
      await screen.findByText('Could not log out. Try again.'),
    ).toBeVisible()
    expect(assign).not.toHaveBeenCalled()
  })
})
