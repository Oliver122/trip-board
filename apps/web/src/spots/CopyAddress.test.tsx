/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { CopyAddress } from './CopyAddress'

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
  })
}

describe('CopyAddress', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('T-07-09 copies the address and shows Copied', async () => {
    render(<CopyAddress address="68 Fukakusa, Kyoto" />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }))
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      '68 Fukakusa, Kyoto',
    )
    // The label is also announced through a live region, so match the button.
    expect(
      await screen.findByRole('button', { name: 'Copied' }),
    ).toBeInTheDocument()
  })

  it('T-55-02 shows Copied, resets after 1.5 s, and announces it', async () => {
    vi.useFakeTimers()
    render(<CopyAddress address="x" iconOnly />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy address' }))
    })
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByRole('button', { name: 'Copy address' })).toBeVisible()
  })

  it('T-55-02 shows the alert and the selected text when copying fails (de)', async () => {
    await i18n.changeLanguage('de')
    setClipboard(undefined)
    Object.defineProperty(document, 'execCommand', {
      value: () => false,
      configurable: true,
    })
    render(<CopyAddress address="68 Fukakusa" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Kopieren nicht möglich',
    )
    const field = screen.getByDisplayValue('68 Fukakusa') as HTMLInputElement
    expect(field.readOnly).toBe(true)
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe('68 Fukakusa'.length)
    expect(field).toHaveFocus()

    // The message floats over the form, so leaving it closes it.
    act(() => field.blur())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
