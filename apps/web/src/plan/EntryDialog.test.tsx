/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlanDraft } from '@tripboard/shared'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import { EntryDialog } from './EntryDialog'

function renderDialog(
  color: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | null = null,
  onSave: (d: PlanDraft) => void = () => undefined,
  onClose: () => void = () => undefined,
) {
  render(
    <ConfirmProvider>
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
        onClose={onClose}
        onSave={onSave}
        onDelete={() => undefined}
      />
    </ConfirmProvider>,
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

describe('entry dialog unsaved changes', () => {
  beforeEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  const ways: Array<[string, () => void]> = [
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['✕', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    [
      'Cancel',
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })),
    ],
    [
      'a click beside it',
      () => {
        fireEvent.mouseDown(document.body)
        fireEvent.click(document.body)
      },
    ],
  ]

  it.each(ways)('T-76-03 %s asks when a field changed', async (_n, leave) => {
    const onClose = vi.fn()
    renderDialog(null, undefined, onClose)
    const title = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(title, { target: { value: 'Late dinner' } })
    leave()
    expect(await screen.findByText('Discard unsaved changes?')).toBeVisible()
    fireEvent.click(screen.getByTestId('confirm-cancel'))
    await vi.waitFor(() =>
      expect(screen.queryByTestId('confirm-dialog')).toBeNull(),
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(title).toHaveValue('Late dinner')

    leave()
    fireEvent.click(await screen.findByTestId('confirm-accept'))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  })

  it.each(ways)('T-76-03 %s closes at once when unchanged', (_n, leave) => {
    const onClose = vi.fn()
    renderDialog(3, undefined, onClose)
    leave()
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('confirm-dialog')).toBeNull()
  })

  it('T-76-03 a changed colour or time counts, a changed-back one does not', async () => {
    const onClose = vi.fn()
    renderDialog(3, undefined, onClose)
    fireEvent.click(screen.getByTestId('entry-color-6'))
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(await screen.findByTestId('confirm-cancel'))
    fireEvent.click(screen.getByTestId('entry-color-3'))
    fireEvent.change(screen.getByLabelText('Start time'), {
      target: { value: '19:00' },
    })
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(await screen.findByTestId('confirm-cancel'))
    fireEvent.change(screen.getByLabelText('Start time'), {
      target: { value: '' },
    })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('T-76-03 dragging the map or selecting text past the edge is no click', () => {
    const onClose = vi.fn()
    renderDialog(null, undefined, onClose)
    fireEvent.mouseDown(document.body, { clientX: 10, clientY: 10 })
    fireEvent.click(document.body, { clientX: 90, clientY: 10 })
    fireEvent.mouseDown(screen.getByRole('textbox', { name: 'Title' }))
    fireEvent.click(document.body)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('entry dialog dates', () => {
  beforeEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  function renderBucket(onSave: (draft: PlanDraft) => void = () => undefined) {
    render(
      <ConfirmProvider>
        <EntryDialog
          mode="create"
          type="bucket"
          initial={{
            type: 'bucket',
            title: 'Osaka',
            startDate: '2026-04-12',
            endDate: '2026-04-16',
            startTime: null,
            endTime: null,
            info: null,
            color: null,
          }}
          visits={[]}
          saving={false}
          onClose={() => undefined}
          onSave={onSave}
        />
      </ConfirmProvider>,
    )
    return [
      screen.getByLabelText('Start date'),
      screen.getByLabelText('End date'),
    ]
  }

  it('T-70-01 leaves digits, arrows and Backspace to the browser', () => {
    for (const input of renderBucket()) {
      for (const key of ['0', '5', '9', 'Backspace', 'ArrowUp', 'ArrowRight']) {
        // fireEvent returns false when a handler called preventDefault
        expect(fireEvent.keyDown(input, { key })).toBe(true)
      }
    }
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-04-12')
    expect(screen.getByLabelText('End date')).toHaveValue('2026-04-16')
  })

  it('T-70-01 saves the date the browser reports, unchanged', () => {
    const saved: PlanDraft[] = []
    const [start, end] = renderBucket((draft) => saved.push(draft))
    fireEvent.change(start!, { target: { value: '2026-04-05' } })
    fireEvent.change(end!, { target: { value: '2026-04-14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(saved.map((draft) => [draft.startDate, draft.endDate])).toEqual([
      ['2026-04-05', '2026-04-14'],
    ])
  })

  it('T-70-01 an incomplete date shows the error on the same field and disables Save', () => {
    const [start] = renderBucket()
    start!.focus()
    // browsers report a half-typed date as an empty value
    fireEvent.change(start!, { target: { value: '' } })
    expect(screen.getByText('Enter a real date.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    // the same element stays, or the parts typed so far would be lost
    expect(screen.getByLabelText('Start date')).toBe(start)
    expect(start).toHaveFocus()
  })
})

describe('entry dialog visits', () => {
  beforeEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  const saved: [string, boolean][] = []

  function renderBucket(visits: { visitDate: string | null }[]) {
    saved.length = 0
    render(
      <ConfirmProvider>
        <EntryDialog
          mode="edit"
          type="bucket"
          initial={{
            type: 'bucket',
            title: 'Tokyo',
            startDate: '2026-04-12',
            endDate: '2026-04-16',
            startTime: null,
            endTime: null,
            info: null,
            color: null,
          }}
          visits={visits}
          saving={false}
          onClose={() => undefined}
          onSave={(draft, moveVisits) =>
            saved.push([draft.startDate, moveVisits])
          }
        />
      </ConfirmProvider>,
    )
  }
  const setDate = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const box = () =>
    screen.queryByRole('checkbox', { name: 'Move visits along' })
  const save = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  it('T-81-04 moves visits along by default and warns only for the rest', () => {
    renderBucket([
      { visitDate: '2026-04-12' },
      { visitDate: '2026-04-16' },
      { visitDate: null },
    ])
    expect(box()).toBeNull()
    setDate('End date', '2026-04-22')
    expect(box()).toBeNull()

    setDate('Start date', '2026-04-19')
    expect(box()).toBeChecked()
    expect(screen.getByTestId('clear-warning')).toHaveTextContent(
      '1 visit date will be cleared',
    )
    setDate('End date', '2026-04-23')
    expect(screen.queryByTestId('clear-warning')).toBeNull()
    save()
    fireEvent.click(box()!)
    expect(screen.getByTestId('clear-warning')).toHaveTextContent(
      '2 visit dates will be cleared',
    )
    save()
    expect(saved).toEqual([
      ['2026-04-19', true],
      ['2026-04-19', false],
    ])
  })

  it('T-81-04 offers nothing without a dated visit', () => {
    renderBucket([{ visitDate: null }])
    setDate('Start date', '2026-04-13')
    expect(box()).toBeNull()
    save()
    expect(saved).toEqual([['2026-04-13', false]])
  })
})
