/** @vitest-environment jsdom */
import type { PlanEntry } from '@tripboard/shared'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { beforeEach, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { ScheduleList } from './ScheduleList'

const day = (n: number, i: number, visitDate: string | null) => ({
  id: `4000000${n}-0000-0000-0000-00000000000${i}`,
  spotId: `2000000${n}-0000-0000-0000-00000000000${i}`,
  title: `Visit ${n}${i}`,
  visitDate,
  visitTime: null,
  info: null,
  sortOrder: i,
})

const entry: PlanEntry = {
  id: '30000000-0000-0000-0000-000000000001',
  tripId: '10000000-0000-0000-0000-000000000001',
  type: 'bucket',
  title: 'Tokyo',
  startDate: '2026-04-12',
  endDate: '2026-04-14',
  startTime: null,
  endTime: null,
  info: null,
  sortOrder: 0,
  outsideTripDates: false,
  color: null,
  home: null,
  spots: [
    { ...day(1, 1, '2026-04-12'), visitTime: '09:00' },
    day(1, 2, '2026-04-12'),
    day(1, 3, '2026-04-12'),
    day(3, 1, '2026-04-14'),
  ],
}

function renderList(props: {
  onReorder: () => Promise<void>
  onMoveSpot: () => Promise<void>
}) {
  render(
    <ScheduleList
      entries={[entry]}
      spots={[]}
      canEdit
      selectedId={null}
      tripStart="2026-04-12"
      onSelect={() => undefined}
      onEdit={() => undefined}
      onAddSpot={async () => undefined}
      onRemoveSpot={async () => undefined}
      onCreateSpot={() => undefined}
      createdSpot={null}
      {...props}
    />,
  )
}

const fails = () => Promise.reject(new Error('http_500'))

describe('a failed move is not announced', () => {
  beforeEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  it('T-55-09 B4 a failed reorder clears "moved to position"', async () => {
    renderList({ onReorder: fails, onMoveSpot: async () => undefined })
    const [, first] = entry.spots
    fireEvent.click(screen.getByTestId(`row-menu-${first?.id}`))
    fireEvent.click(screen.getByTestId(`move-down-${first?.id}`))
    await waitFor(() =>
      expect(screen.getByTestId('reorder-live')).toBeEmptyDOMElement(),
    )
    expect(screen.getByTestId(`visit-${first?.id}`)).toHaveAttribute(
      'data-highlighted',
      'true',
    )
  })

  it('T-55-09 B4 a failed move to another day clears "Moved to"', async () => {
    renderList({ onReorder: async () => undefined, onMoveSpot: fails })
    const [, second] = entry.spots
    fireEvent.click(screen.getByTestId(`row-menu-${second?.id}`))
    fireEvent.click(screen.getByTestId(`move-to-${second?.id}`))
    fireEvent.click(screen.getByTestId(`move-option-${entry.id}-2026-04-14`))
    await waitFor(() =>
      expect(screen.getByTestId('reorder-live')).toBeEmptyDOMElement(),
    )
  })

  it('T-55-09 B4 a saved move is still announced', async () => {
    renderList({
      onReorder: async () => undefined,
      onMoveSpot: async () => undefined,
    })
    const [, second] = entry.spots
    fireEvent.click(screen.getByTestId(`row-menu-${second?.id}`))
    fireEvent.click(screen.getByTestId(`move-to-${second?.id}`))
    fireEvent.click(screen.getByTestId(`move-option-${entry.id}-2026-04-14`))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.getByTestId('reorder-live')).toHaveTextContent(/Moved to/)
  })
})
