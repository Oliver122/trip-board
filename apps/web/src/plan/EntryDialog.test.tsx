/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { beforeEach, describe, expect, it } from 'vitest'
import type { PlanDraft } from '@tripboard/shared'
import i18n from '../i18n'
import { EntryDialog } from './EntryDialog'

function renderDialog(
  color: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | null = null,
  onSave: (d: PlanDraft) => void = () => undefined,
) {
  render(
    <EntryDialog
      mode="edit"
      type="single"
      initial={{
        type: 'single',
        title: 'Dinner',
        startDate: '2026-04-12',
        endDate: null,
        startTime: null,
        endTime: null,
        info: null,
        color,
      }}
      visits={[]}
      saving={false}
      onClose={() => undefined}
      onSave={onSave}
      onDelete={() => undefined}
    />,
  )
}

describe('entry dialog delete control', () => {
  beforeEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  it('T-31-07 delete is an icon-only button with a name and title', () => {
    renderDialog()
    const button = screen.getByRole('button', { name: 'Delete entry' })
    expect(button).toHaveAttribute('title', 'Delete entry')
    expect(button.querySelector('svg')).not.toBeNull()
    expect(button.textContent).toBe('')
  })

  it('T-31-07 delete is named in German', async () => {
    await i18n.changeLanguage('de')
    renderDialog()
    expect(
      screen.getByRole('button', { name: 'Eintrag löschen' }),
    ).toHaveAttribute('title', 'Eintrag löschen')
  })

  it('T-31-07 confirm row shows, Cancel returns focus to the trash button', () => {
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }))
    expect(screen.getByTestId('entry-delete-confirm')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('entry-delete-confirm')).toBeNull()
    expect(screen.getByTestId('entry-delete')).toHaveFocus()
  })
})

describe('entry dialog colour', () => {
  beforeEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  it('T-64-08 preselects Automatic, or the stored colour', () => {
    renderDialog()
    expect(screen.getByTestId('entry-color-auto')).toBeChecked()
    cleanup()
    renderDialog(4)
    expect(screen.getByTestId('entry-color-4')).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Green' })).toBeChecked()
    expect(
      screen.getByRole('radiogroup', { name: 'Colour' }),
    ).toBeInTheDocument()
  })

  it('T-64-08 Save passes the picked number, and null for Automatic', () => {
    const saved: PlanDraft[] = []
    renderDialog(null, (draft) => saved.push(draft))
    fireEvent.click(screen.getByTestId('entry-color-6'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByTestId('entry-color-auto'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(saved.map((draft) => draft.color)).toEqual([6, null])
  })
})
