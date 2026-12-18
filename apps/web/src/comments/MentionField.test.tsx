/** @vitest-environment jsdom */
import type { Member } from '@tripboard/shared'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { MentionField } from './MentionField'
import { mentionQuery } from './mention-query'

vi.mock('../session', () => ({ useSession: () => ({ user: { id: 'me' } }) }))
vi.mock('../members/client', () => ({
  listMembers: async () =>
    [
      ['me', 'Me', 'tess'],
      ['a', 'Sven H', 'sven'],
      ['b', 'Tom Travel', 'tom'],
      ['c', 'Aiko', 'aiko'],
    ].map(([userId, name, username]) => ({
      userId,
      name,
      username,
      avatarUrl: null,
      role: 'planner',
    })) as Member[],
}))

function Field() {
  const [value, setValue] = useState('')
  return (
    <MentionField
      tripId="t1"
      aria-label="field"
      value={value}
      onValueChange={setValue}
    />
  )
}

const field = () => screen.getByRole<HTMLTextAreaElement>('textbox')
const type = (value: string, init: object = {}) =>
  fireEvent.input(field(), {
    target: { value, selectionStart: value.length },
    ...init,
  })
const names = () =>
  screen.queryAllByRole('option').map((option) => option.textContent)

describe('mention list', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })
  afterEach(cleanup)

  it('T-60-11 opens only after @ at the start or after whitespace', () => {
    expect(mentionQuery('@t', 2)).toEqual({ start: 0, query: 't' })
    expect(mentionQuery('hi\n@', 4)).toEqual({ start: 3, query: '' })
    expect(mentionQuery('mail@tom.dev', 12)).toBeNull()
    expect(mentionQuery('https://x.dev/@tom', 18)).toBeNull()
    expect(mentionQuery('@tom ', 5)).toBeNull()
  })

  it('T-60-12 is a listbox of the other members tied to the field', async () => {
    render(<Field />)
    type('@')
    const list = await screen.findByRole('listbox', {
      name: 'Trip members to mention',
    })
    expect(names()).toEqual(['@svenSven H', '@tomTom Travel', '@aikoAiko'])
    expect(field()).toHaveAttribute('aria-controls', list.id)
    const options = screen.getAllByRole('option')
    expect(field()).toHaveAttribute('aria-activedescendant', options[0]!.id)
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field()).toHaveAttribute('aria-activedescendant', options[2]!.id)
    expect(options[2]).toHaveAttribute('aria-selected', 'true')
  })

  it.each(['Enter', 'Tab'])('T-60-11 %s inserts the choice', async (key) => {
    render(<Field />)
    type('ask @t')
    await screen.findByRole('listbox')
    fireEvent.keyDown(field(), { key })
    expect(field()).toHaveValue('ask @tom ')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('T-60-11 filters by display name, inserts on click, closes on Escape', async () => {
    render(<Field />)
    type('@trav')
    fireEvent.click(await screen.findByRole('option'))
    expect(field()).toHaveValue('@tom ')
    type('@tom @')
    await screen.findByRole('listbox')
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    type('@tom @s')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('T-60-11 stays closed for autocorrect, composing input and addresses', async () => {
    render(<Field />)
    type('@t', { inputType: 'insertReplacementText' })
    type('@to', { isComposing: true })
    type('mail@tom.dev')
    await Promise.resolve()
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
