/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  listMembers: vi.fn().mockResolvedValue([]),
  createInvite: vi.fn(),
  revokeInvite: vi.fn(),
  updateMemberRole: vi.fn(),
  transferOwnership: vi.fn(),
  listInvites: vi.fn().mockResolvedValue([
    {
      id: 'i1',
      code: 'ABCD',
      role: 'visitor',
      expiresAt: new Date(Date.now() + 86_400_000 * 3).toISOString(),
    },
  ]),
}))
vi.mock('../trips/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../trips/client')>()),
  getTrip: vi.fn().mockResolvedValue({ role: 'owner' }),
}))
// It has its own test and its own requests.
const section = vi.hoisted(() => ({ broken: false }))
vi.mock('./ReadOnlyLinkSection', () => ({
  ReadOnlyLinkSection: () => {
    if (section.broken) throw new Error('section')
    return null
  },
}))
const reload = vi.fn()
vi.mock('../session', () => ({ useSession: () => ({ reload }) }))

import {
  createInvite,
  listMembers,
  revokeInvite,
  transferOwnership,
  updateMemberRole,
} from './client'
import { emitMembersRefresh } from '../live/bus'
import { MembersDialog } from './MembersDialog'

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
  })
}

async function open() {
  render(
    <MemoryRouter>
      <ConfirmProvider>
        <MembersDialog tripId="t1" onClose={() => undefined} />
      </ConfirmProvider>
    </MemoryRouter>,
  )
  return screen.findByRole('button', { name: /copy link|link kopieren/i })
}

describe('MembersDialog copy link', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('T-85-03 keeps the dialog when the read-only link section breaks', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    section.broken = true
    try {
      await open()
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not load the read-only link.',
      )
      expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled()
      section.broken = false
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(screen.queryByRole('alert')).toBeNull()
    } finally {
      section.broken = false
      quiet.mockRestore()
    }
  })

  it('T-55-02 shows Copied and resets after 1.5 s', async () => {
    setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) })
    const button = await open()
    vi.useFakeTimers()
    await act(async () => {
      fireEvent.click(button)
    })
    expect(screen.getByRole('button', { name: /Copied/ })).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByRole('button', { name: /Copy link/ })).toBeVisible()
  })

  it('T-55-02 shows the copy alert, not the save error, when copying fails (de)', async () => {
    await i18n.changeLanguage('de')
    setClipboard(undefined)
    Object.defineProperty(document, 'execCommand', {
      value: () => false,
      configurable: true,
    })
    const button = await open()
    await act(async () => {
      fireEvent.click(button)
    })
    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent('Kopieren nicht möglich')
    const field = screen.getByDisplayValue(/\/join\/ABCD|ABCD/)
    expect((field as HTMLInputElement).readOnly).toBe(true)
  })

  it('T-55-09 B2 a failed create shows the create error, the next success clears it', async () => {
    vi.mocked(createInvite)
      .mockRejectedValueOnce(new Error('500'))
      .mockResolvedValueOnce({
        id: 'i2',
        code: 'WXYZ',
        role: 'visitor',
        expiresAt: new Date(Date.now() + 86_400_000 * 3).toISOString(),
      } as never)
    await open()
    const create = screen.getByRole('button', { name: 'Create' })
    await act(async () => {
      fireEvent.click(create)
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not create the invite. Try again.',
    )
    expect(screen.queryByText('Could not update members.')).toBeNull()
    await act(async () => {
      fireEvent.click(create)
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('T-55-09 B2 a failed revoke shows the revoke error (de)', async () => {
    await i18n.changeLanguage('de')
    vi.mocked(revokeInvite).mockRejectedValueOnce(new Error('offline'))
    await open()
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Einladung widerrufen' }),
      )
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Die Einladung konnte nicht widerrufen werden. Versuche es erneut.',
    )
  })

  it('T-55-09 B2 a failed member action keeps the members save error', async () => {
    vi.mocked(listMembers).mockResolvedValueOnce([
      { userId: 'u2', name: 'Aiko', role: 'visitor', avatarUrl: null },
    ] as never)
    vi.mocked(updateMemberRole).mockRejectedValueOnce(new Error('500'))
    await open()
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox', { name: /Aiko/ }), {
        target: { value: 'planner' },
      })
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not update members.',
    )
  })

  it('T-55-09 B11 a failed transfer shows its error in the confirmation', async () => {
    vi.mocked(listMembers).mockResolvedValueOnce([
      { userId: 'u2', name: 'Aiko', role: 'visitor', avatarUrl: null },
    ] as never)
    vi.mocked(transferOwnership).mockRejectedValueOnce(new Error('500'))
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Transfer' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not update members.',
    )
    // Back in the list the message is gone.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('T-71-02 a live refetch keeps an open confirmation', async () => {
    vi.mocked(listMembers).mockResolvedValue([
      { userId: 'u2', name: 'Aiko', role: 'visitor', avatarUrl: null },
    ] as never)
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership' }))
    const confirm = screen.getByRole('button', { name: 'Transfer' })
    const calls = vi.mocked(listMembers).mock.calls.length
    act(() => emitMembersRefresh())
    expect(confirm).toBeInTheDocument()
    await act(async () => undefined)
    expect(listMembers).toHaveBeenCalledTimes(calls + 1)
    expect(confirm).toBeInTheDocument()
    vi.mocked(listMembers).mockResolvedValue([])
  })
})
