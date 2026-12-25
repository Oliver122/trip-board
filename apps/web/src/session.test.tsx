/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts, useKeptText } from './comments/drafts'
import { LanguageSwitch } from './components/Preferences'
import { DevLoginProvider, useDevLogin } from './dev-login'
import i18n from './i18n'
import { LoginPage } from './pages/LoginPage'
import { SessionProvider, useSession } from './session'
import { useLocaleSwitcher } from './use-locale'

const me = {
  id: '00000000-0000-4000-8000-000000000001',
  discordId: '100000000000000001',
  username: 'sven',
  displayName: 'Sven',
  avatarUrl: null,
  locale: 'en',
  appRole: 'admin',
  notifyMessages: false,
  notifyMentions: false,
  discordNotificationsAvailable: false,
  compressPhotos: true,
}

const devUsers = {
  users: [
    {
      discordId: '100000000000000001',
      username: 'sven',
      displayName: 'Sven',
      appRole: 'user',
    },
  ],
}

type Reply = number | 'network' | { status: number; body: unknown }
type Routes = Record<string, Reply>

/** Answers `METHOD /path` from `routes`; anything else is a 404. */
function stubApi(routes: Routes) {
  const fetchStub = vi.fn((path: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${path}`
    const reply = routes[key] ?? 404
    if (reply === 'network') return Promise.reject(new TypeError('offline'))
    const { status, body } =
      typeof reply === 'number' ? { status: reply, body: {} } : reply
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    )
  })
  vi.stubGlobal('fetch', fetchStub)
  return fetchStub
}

const ok = (body: unknown): Reply => ({ status: 200, body })

function Probe() {
  const session = useSession()
  const { locale } = useLocaleSwitcher()
  return (
    <div>
      <span data-testid="status">{session.status}</span>
      <span data-testid="locale">{locale}</span>
      <LanguageSwitch />
    </div>
  )
}

function DevProbe() {
  return <span data-testid="dev">{useDevLogin().status}</span>
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('session', () => {
  it('T-53-02 treats 401 from /api/me as signed out', async () => {
    stubApi({ 'GET /api/me': 401 })
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('anonymous'),
    )
  })

  it.each<[string, Reply]>([
    ['500', 500],
    ['a lost connection', 'network'],
    ['an invalid body', ok({ id: 1 })],
  ])('T-53-02 shows the error state for %s from /api/me', async (_n, reply) => {
    stubApi({ 'GET /api/me': reply })
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('error'),
    )
  })

  it('T-53-02 signs in with a valid /api/me', async () => {
    stubApi({ 'GET /api/me': ok(me) })
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('ready'),
    )
  })
})

describe('kept text', () => {
  function Draft() {
    const [text, setText] = useKeptText('comment:s1')
    return (
      <input
        data-testid="draft"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    )
  }

  it('T-76-04 an expired session clears it, a reload of the session does not', async () => {
    function Reload() {
      const { reload } = useSession()
      return <input data-testid="reload" type="checkbox" onChange={reload} />
    }
    stubApi({ 'GET /api/me': ok(me) })
    render(
      <SessionProvider>
        <Probe />
        <Reload />
        <Draft />
      </SessionProvider>,
    )
    const status = screen.getByTestId('status')
    await waitFor(() => expect(status).toHaveTextContent('ready'))
    fireEvent.change(screen.getByTestId('draft'), {
      target: { value: 'Half' },
    })
    fireEvent.click(screen.getByTestId('reload'))
    await waitFor(() => expect(status).toHaveTextContent('ready'))
    expect(screen.getByTestId('draft')).toHaveValue('Half')

    stubApi({ 'GET /api/me': 401 })
    fireEvent.click(screen.getByTestId('reload'))
    await waitFor(() => expect(status).toHaveTextContent('anonymous'))
    expect(screen.getByTestId('draft')).toHaveValue('')
    clearDrafts()
  })
})

describe('language save', () => {
  async function ready() {
    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('ready'),
    )
  }

  it('T-53-02 keeps the new language after a saved PATCH', async () => {
    stubApi({
      'GET /api/me': ok(me),
      'PATCH /api/me': ok({ ...me, locale: 'de' }),
    })
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'DE' }))
    await waitFor(() =>
      expect(screen.getByTestId('locale')).toHaveTextContent('de'),
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.getByTestId('locale')).toHaveTextContent('de')
  })

  it.each<[string, Reply]>([
    ['500', 500],
    ['a lost connection', 'network'],
    ['an invalid body', ok({ nope: true })],
  ])('T-53-02 restores the previous language after %s', async (_n, reply) => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const fetchStub = stubApi({ 'GET /api/me': ok(me), 'PATCH /api/me': reply })
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'DE' }))
    await waitFor(() =>
      expect(fetchStub).toHaveBeenCalledWith(
        '/api/me',
        expect.objectContaining({ method: 'PATCH' }),
      ),
    )
    await waitFor(() =>
      expect(screen.getByTestId('locale')).toHaveTextContent('en'),
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })
})

describe('dev login', () => {
  it('T-53-02 hides the dev login when the user list is 404', async () => {
    stubApi({ 'GET /api/auth/dev/users': 404 })
    render(
      <DevLoginProvider>
        <DevProbe />
      </DevLoginProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('dev')).toHaveTextContent('off'),
    )
  })

  it('T-53-02 shows the dev users when the list is served', async () => {
    stubApi({ 'GET /api/auth/dev/users': ok(devUsers) })
    render(
      <DevLoginProvider>
        <DevProbe />
      </DevLoginProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('dev')).toHaveTextContent('on'),
    )
  })

  it('T-53-02 shows the error when the dev login answers 403', async () => {
    const fetchStub = stubApi({
      'GET /api/me': 401,
      'GET /api/auth/dev/users': ok(devUsers),
      'POST /api/auth/dev/login': { status: 403, body: { error: 'forbidden' } },
    })
    render(
      <MemoryRouter>
        <SessionProvider>
          <DevLoginProvider>
            <LoginPage />
          </DevLoginProvider>
        </SessionProvider>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Sven' }))
    expect(await screen.findByTestId('dev-login-error')).toBeVisible()
    expect(fetchStub).toHaveBeenCalledWith(
      '/api/auth/dev/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ discordId: devUsers.users[0]!.discordId }),
      }),
    )
  })
})
