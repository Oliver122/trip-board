/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyText } from './copy-text'

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
  })
}

describe('copyText', () => {
  let exec: ReturnType<typeof vi.fn>
  let button: HTMLButtonElement
  let seen: string[]

  beforeEach(() => {
    seen = []
    exec = vi.fn(() => {
      seen.push(document.activeElement?.tagName ?? '')
      return true
    })
    Object.defineProperty(document, 'execCommand', {
      value: exec,
      configurable: true,
    })
    button = document.createElement('button')
    document.body.appendChild(button)
    button.focus()
  })
  afterEach(() => {
    document.body.innerHTML = ''
    setClipboard(undefined)
  })

  it('T-55-01 uses navigator.clipboard when it works', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboard({ writeText })
    expect(await copyText('abc')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('abc')
    expect(exec).not.toHaveBeenCalled()
  })

  it('T-55-01 falls back to the text field when the clipboard is missing', async () => {
    setClipboard(undefined)
    expect(await copyText('abc')).toBe(true)
    expect(exec).toHaveBeenCalledWith('copy')
    expect(seen).toEqual(['TEXTAREA'])
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('T-55-01 falls back when the clipboard rejects', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('no')) })
    expect(await copyText('abc')).toBe(true)
    expect(exec).toHaveBeenCalledWith('copy')
  })

  it('T-55-01 returns false when execCommand fails or throws, and cleans up', async () => {
    exec.mockReturnValueOnce(false)
    expect(await copyText('abc')).toBe(false)
    exec.mockImplementationOnce(() => {
      throw new Error('denied')
    })
    expect(await copyText('abc')).toBe(false)
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('T-55-01 creates the field inside an open dialog', async () => {
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const inner = document.createElement('button')
    dialog.appendChild(inner)
    document.body.appendChild(dialog)
    inner.focus()
    let parent: Element | null = null
    exec.mockImplementationOnce(() => {
      parent = document.querySelector('textarea')?.parentElement ?? null
      return true
    })
    expect(await copyText('abc')).toBe(true)
    expect(parent).toBe(dialog)
    expect(document.activeElement).toBe(inner)
  })
})
