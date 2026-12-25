/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { isMissingFile, reloadPage } from '../lib/missing-file'
import { useUnsaved } from '../lib/unsaved'
import { AppShell } from './AppShell'
import { AppBoundary, PartBoundary } from './ErrorBoundary'
import { Button } from './ui/button'
import { ConfirmProvider } from './ui/confirm'

vi.mock('../lib/missing-file', async (original) => ({
  ...(await original<typeof import('../lib/missing-file')>()),
  reloadPage: vi.fn(),
}))
let headerError: Error | null = null
vi.mock('./Header', () => ({
  Header: ({ tabs }: { tabs?: ReactNode }) => {
    if (headerError) throw headerError
    return <header>{tabs}</header>
  },
}))
vi.mock('../comments/News', () => ({
  NewsButton: () => null,
  NewsPanel: () => null,
}))
vi.mock('../comments/useTripUnread', () => ({ useTripUnread: () => 0 }))
vi.mock('../trips/client', () => ({ getTrip: () => new Promise(() => {}) }))

const missing = new TypeError(
  'Failed to fetch dynamically imported module: http://x/assets/Page-1.js',
)
let pageError: Error | null = null
const words = { board: 'the board', draft: 'the draft', retry: 'Try again' }

function Failing({ text }: { text: string }) {
  if (pageError) throw pageError
  return <p>{text}</p>
}

function Draft() {
  useUnsaved(true)
  return <p>{words.draft}</p>
}

function renderApp() {
  return render(
    <AppBoundary>
      <MemoryRouter initialEntries={['/trips/t1/photos']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/trips/:id" element={<p>{words.board}</p>} />
            <Route
              path="/trips/:id/photos"
              element={<Failing text="the photobook" />}
            />
            <Route
              path="/trips/:id/settings"
              element={<Failing text="the settings" />}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </AppBoundary>,
  )
}

const failed = 'This page could not be loaded.'
const link = (name: string) => screen.getByRole('link', { name })
const tryAgain = () => screen.getByRole('button', { name: 'Try again' })

describe('error boundaries', () => {
  beforeEach(async () => {
    // React reports every caught error on the console.
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    headerError = null
    pageError = null
    await i18n.changeLanguage('en')
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.mocked(reloadPage).mockClear()
  })

  it('T-73-01 a page that throws keeps the header, and navigation clears the error', () => {
    pageError = new Error('render failed')
    renderApp()
    expect(screen.getByRole('alert')).toHaveTextContent(failed)

    fireEvent.click(link('Board'))
    expect(screen.getByText('the board')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()

    // From one failing page to another: the error of the new page shows.
    fireEvent.click(link('Photobook'))
    expect(screen.getByRole('alert')).toHaveTextContent(failed)
    fireEvent.click(link('Trip settings'))
    expect(screen.getByRole('alert')).toHaveTextContent(failed)
    pageError = null
    fireEvent.click(link('Photobook'))
    expect(screen.getByText('the photobook')).toBeInTheDocument()
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('T-73-01 Try again renders the page again after a rendering error', () => {
    pageError = new Error('render failed')
    renderApp()
    pageError = null
    fireEvent.click(tryAgain())
    expect(screen.getByText('the photobook')).toBeInTheDocument()
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('T-73-01 for a missing file only Try again reloads, never the app itself', () => {
    pageError = missing
    renderApp()
    expect(reloadPage).not.toHaveBeenCalled()
    fireEvent.click(tryAgain())
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['en', 'Something went wrong', 'Reload'],
    ['de', 'Etwas ist schiefgelaufen', 'Neu laden'],
    ['fr', 'Something went wrong', 'Reload'],
  ])(
    'T-73-01 an error in the shell shows the full-page message (%s)',
    async (language, title, button) => {
      await i18n.changeLanguage(language)
      headerError = new Error('header failed')
      renderApp()
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
      expect(screen.queryByRole('banner')).toBeNull()
      expect(document.body).toHaveFocus()
      fireEvent.click(screen.getByRole('button', { name: button }))
      expect(reloadPage).toHaveBeenCalledTimes(1)
    },
  )

  it('T-73-01 a part asks before a reload discards an unsaved draft', async () => {
    pageError = missing
    const part = (draft: boolean) => (
      <ConfirmProvider>
        {draft ? <Draft /> : null}
        <PartBoundary
          fallback={(retry) => <Button onClick={retry}>{words.retry}</Button>}
        >
          <Failing text="the map" />
        </PartBoundary>
      </ConfirmProvider>
    )
    const { rerender } = render(part(true))
    fireEvent.click(tryAgain())
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(reloadPage).not.toHaveBeenCalled()
    expect(screen.getByText('the draft')).toBeInTheDocument()

    fireEvent.click(tryAgain())
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1))

    rerender(part(false))
    fireEvent.click(tryAgain())
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('T-73-01 knows a missing file by the words of each browser', () => {
    for (const message of [
      missing.message,
      'error loading dynamically imported module: http://x/assets/Page-1.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/TripMap-1.css',
    ]) {
      expect(isMissingFile(new TypeError(message)), message).toBe(true)
    }
    expect(isMissingFile(new TypeError('x is not a function'))).toBe(false)
    expect(isMissingFile(null)).toBe(false)
  })
})
