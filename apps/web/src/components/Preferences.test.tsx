/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { LanguageSwitch } from './Preferences'

const session = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}))
vi.mock('../session', () => ({ useSession: () => session.current }))

const fetchMock = vi.fn()
const setUser = vi.fn()

function signedIn(locale: 'en' | 'de') {
  session.current = {
    status: 'ready',
    user: { id: 'u', locale },
    setUser,
  }
}

async function start(locale: 'en' | 'de') {
  await i18n.changeLanguage(locale)
  signedIn(locale)
  render(<LanguageSwitch />)
}

const english = 'The language could not be saved. Try again.'
const german =
  'Die Sprache konnte nicht gespeichert werden. Versuche es erneut.'

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  await i18n.changeLanguage('en')
})

describe('LanguageSwitch when saving fails', () => {
  it('T-55-09 B1 a 500 restores English and shows the toast in English', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }))
    await start('en')
    fireEvent.click(screen.getByRole('button', { name: 'DE' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(english)
    expect(i18n.language).toBe('en')
    expect(setUser).not.toHaveBeenCalled()
  })

  it('T-55-09 B1 offline restores German and shows the toast in German', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await start('de')
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(german)
    expect(i18n.language).toBe('de')
  })

  it('T-55-09 B1 an invalid body restores the language and shows the toast', async () => {
    fetchMock.mockResolvedValue(new Response('{"nope":1}', { status: 200 }))
    await start('en')
    fireEvent.click(screen.getByRole('button', { name: 'DE' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(english)
    expect(i18n.language).toBe('en')
    expect(setUser).not.toHaveBeenCalled()
  })

  it('T-55-09 B1 signed out switches without a request or a toast', async () => {
    session.current = { status: 'anonymous', user: null, setUser }
    await i18n.changeLanguage('en')
    render(<LanguageSwitch />)
    fireEvent.click(screen.getByRole('button', { name: 'DE' }))
    await vi.waitFor(() => expect(i18n.language).toBe('de'))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
