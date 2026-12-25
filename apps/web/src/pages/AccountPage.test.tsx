/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { ListFollowsMapProvider } from '../list-follows-map'
import { ThemeProvider } from '../theme'
import { AccountPage } from './AccountPage'

const api = vi.hoisted(() => ({
  request: vi.fn(),
  getQuota: vi.fn(),
  listMyQuotaRequests: vi.fn(),
  requestJson: vi.fn(),
  setUser: vi.fn(),
}))
vi.mock('../api/http', async (original) => ({
  ...(await original<typeof import('../api/http')>()),
  request: api.request,
  requestJson: api.requestJson,
}))
vi.mock('../images/client', () => ({ getQuota: api.getQuota }))
vi.mock('../admin/client', () => ({
  bytesFromMb: (mb: number) => mb * 1024 * 1024,
  createQuotaRequest: vi.fn(),
  listMyQuotaRequests: api.listMyQuotaRequests,
}))
vi.mock('../session', () => ({
  useSession: () => ({
    status: 'ready',
    user: {
      id: 'u',
      username: 'ana',
      displayName: 'Ana Lima',
      avatarUrl: null,
      appRole: 'user',
      locale: 'en',
      notifyMessages: false,
      notifyMentions: false,
      discordNotificationsAvailable: true,
      compressPhotos: true,
    },
    setUser: api.setUser,
  }),
}))

const assign = vi.fn()
const quota = {
  usedImages: 2,
  maxImages: 100,
  usedBytes: 1024 * 1024,
  maxBytes: 500 * 1024 * 1024,
}

function media(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query === '(max-width: 639px)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

beforeEach(() => {
  media(false)
  vi.stubGlobal('location', { ...window.location, assign })
  api.getQuota.mockResolvedValue(quota)
  api.listMyQuotaRequests.mockResolvedValue({ requests: [] })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function open() {
  render(
    <ThemeProvider>
      <ListFollowsMapProvider>
        <MemoryRouter initialEntries={['/account']}>
          <AccountPage />
        </MemoryRouter>
      </ListFollowsMapProvider>
    </ThemeProvider>,
  )
}

const headings = () =>
  screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

describe('account page cards', () => {
  it('T-62-03 shows the cards in order, each a named region with a description', async () => {
    open()
    await screen.findByTestId('account-quota')
    expect(headings()).toEqual([
      'Profile',
      'Appearance',
      'Map and data',
      'Discord notifications',
      'Storage',
      'Google Maps',
    ])
    const descriptions = {
      Profile: 'The account you are signed in with.',
      Appearance: 'How Trip Board looks and which language it speaks.',
      'Map and data':
        'How much the app downloads and how the list and map work together.',
      'Discord notifications': 'Direct messages from the Trip Board bot.',
      Storage: 'Your photo storage and how to get more.',
      'Google Maps': 'Send places from Google Maps',
    }
    for (const [name, description] of Object.entries(descriptions)) {
      expect(screen.getByRole('region', { name })).toHaveTextContent(
        description,
      )
    }
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '#profile',
      '#appearance',
      '#map-data',
      '#discord-notifications',
      '#storage',
      '#google-maps',
    ])
  })

  it('T-62-03 a section link focuses the card heading', () => {
    open()
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    fireEvent.click(within(nav).getByRole('link', { name: 'Storage' }))
    expect(screen.getByRole('heading', { name: 'Storage' })).toHaveFocus()
  })

  it('T-62-03 has no Google Maps card or link on a phone', () => {
    media(true)
    open()
    expect(screen.queryByRole('region', { name: 'Google Maps' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Google Maps' })).toBeNull()
  })

  it('T-62-03 the profile card shows who is signed in and logs out', async () => {
    api.request.mockResolvedValue(new Response(null, { status: 204 }))
    open()
    const card = screen.getByTestId('profile-card')
    expect(card).toHaveTextContent('Ana Lima')
    expect(card).toHaveTextContent('@ana')
    fireEvent.click(within(card).getByRole('button', { name: 'Log out' }))
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(api.request).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
    })
  })

  it('T-62-03 a failed log out shows the toast and stays', async () => {
    api.request.mockRejectedValue(new Error('offline'))
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(
      await screen.findByText('Could not log out. Try again.'),
    ).toBeVisible()
    expect(assign).not.toHaveBeenCalled()
  })

  it('T-62-03 a pending quota shows a skeleton and blocks no other card', () => {
    api.getQuota.mockReturnValue(new Promise(() => {}))
    open()
    expect(screen.getByTestId('storage-skeleton')).toHaveAttribute(
      'aria-busy',
      'true',
    )
    expect(screen.queryByText('Loading storage')).toBeNull()
    expect(screen.getByRole('region', { name: 'Appearance' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Map and data' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Google Maps' })).toBeVisible()
  })

  it('T-62-03 a failed quota offers Try again, which loads the meter', async () => {
    api.getQuota.mockRejectedValueOnce(new Error('down'))
    open()
    expect(
      await screen.findByText('Could not load storage usage.'),
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('storage-meter')).toBeInTheDocument()
    expect(api.getQuota).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('account page controls', () => {
  it('T-62-04 uses segmented buttons and a switch, no radios', () => {
    open()
    for (const name of ['Language', 'Theme', 'Low data']) {
      const group = screen.getByRole('group', { name })
      for (const button of within(group).getAllByRole('button')) {
        expect(button).toHaveAttribute('aria-pressed')
      }
    }
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(
      screen.getByRole('switch', { name: /List follows map/ }),
    ).toHaveAttribute('aria-checked', 'false')
  })

  it('T-62-04 pressing On stores low data', () => {
    open()
    const group = screen.getByRole('group', { name: 'Low data' })
    const on = within(group).getByRole('button', { name: 'On' })
    fireEvent.click(on)
    expect(on).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('dataSaver')).toBe('on')
  })

  it('T-62-04 nothing imports SettingControlRow or the DataSaverSetting component', () => {
    const root = resolve(import.meta.dirname, '..')
    const offenders = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => {
        const source = readFileSync(join(root, file), 'utf8')
        const imports = source.matchAll(
          /^import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/gm,
        )
        return [...imports].some(
          ([, names = '', from = '']) =>
            /\bSettingControlRow\b/.test(names) ||
            // The type of the same name in lib/data-saver stays.
            (from.endsWith('/DataSaver') && /\bDataSaverSetting\b/.test(names)),
        )
      })
    expect(offenders).toEqual([])
  })
})

describe('account page compress setting', () => {
  const compress = () => screen.getByRole('switch', { name: /Compress photos/ })

  it('T-67-18 is on, sits in Map and data and saves at once', async () => {
    api.requestJson.mockResolvedValue({ compressPhotos: false })
    open()
    const card = screen.getByRole('region', { name: 'Map and data' })
    expect(within(card).getByRole('switch', { name: /Compress photos/ })).toBe(
      compress(),
    )
    expect(compress()).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(compress())
    await vi.waitFor(() =>
      expect(api.setUser).toHaveBeenCalledWith(
        expect.objectContaining({ compressPhotos: false }),
      ),
    )
    expect(api.requestJson).toHaveBeenCalledWith('/api/me', expect.anything(), {
      method: 'PATCH',
      body: JSON.stringify({ compressPhotos: false }),
    })
  })

  it('T-67-18 turns back with a toast when the save fails', async () => {
    api.requestJson.mockRejectedValue(new Error('offline'))
    open()
    fireEvent.click(compress())
    expect(
      await screen.findByText('The setting could not be saved.'),
    ).toBeVisible()
    expect(compress()).toHaveAttribute('aria-checked', 'true')
    expect(api.setUser).not.toHaveBeenCalled()
  })
})
