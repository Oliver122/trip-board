/** @vitest-environment jsdom */
import type { PlanEntry, PlanLink, Spot } from '@tripboard/shared'
import { cleanup, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { ScheduleList } from './ScheduleList'
import { TodayBlock } from './TodayBlock'
import type { TodayPlan } from './today'

const tripId = '10000000-0000-0000-0000-000000000001'

const spot: Spot = {
  id: '20000000-0000-0000-0000-000000000001',
  tripId,
  title: 'Shibuya Sky',
  address: 'Shibuya',
  lat: 35.6584,
  lng: 139.7022,
  baseCategory: 'kind',
  displayCategory: 'planned',
  kinds: [],
  planCount: 1,
  firstScheduledAt: '2026-04-13T18:00:00',
  stayFrom: null,
  stayTo: null,
  primary: false,
  info: null,
  link: null,
  createdBy: null,
  commentCount: 0,
  unreadComments: 0,
  voteCount: 0,
  voted: false,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
}

const visit: PlanLink = {
  id: '40000000-0000-0000-0000-000000000001',
  spotId: spot.id,
  title: spot.title,
  visitDate: '2026-04-13',
  visitTime: '18:00',
  info: 'Tickets are in the mail',
  sortOrder: 0,
}

const empty: TodayPlan = {
  date: '2026-04-13',
  stops: [],
  anyDay: [],
  home: null,
  nextDate: null,
}

function renderBlock(plan: Partial<TodayPlan>, locale: 'en' | 'de' = 'en') {
  render(
    <MemoryRouter>
      <TodayBlock plan={{ ...empty, ...plan }} spots={[spot]} locale={locale} />
    </MemoryRouter>,
  )
}

const mapsUrl =
  'https://www.google.com/maps/search/?api=1&query=35.6584,139.7022'

describe('the Today block', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })
  afterEach(cleanup)

  it('T-82-02 shows a stop with number, time, info and the home', () => {
    renderBlock({
      stops: [{ link: visit, stopNumber: 2, colorIndex: 1 }],
      home: { spotId: spot.id, title: 'Hotel Gracery' },
    })
    expect(
      screen.getByRole('region', { name: 'Today · Mon 13 Apr' }),
    ).toBeVisible()
    const row = screen.getByTestId(`today-visit-${visit.id}`)
    expect(row).toHaveTextContent('2Shibuya Sky18:00Tickets are in the mail')
    expect(screen.getByTestId('today-home')).toHaveTextContent('Hotel Gracery')
    expect(screen.queryByTestId('today-empty')).toBeNull()
    expect(screen.queryByTestId('today-any-day')).toBeNull()
  })

  it('T-82-02 lists undated visits as Any day', () => {
    renderBlock({ anyDay: [{ ...visit, visitDate: null, visitTime: null }] })
    expect(screen.getByRole('heading', { name: 'Any day' })).toBeVisible()
    expect(screen.getByTestId('today-any-day')).toHaveTextContent('Shibuya Sky')
    expect(screen.queryByTestId('today-empty')).toBeNull()
  })

  it('T-82-02 says that nothing is planned and names the next day', async () => {
    renderBlock({ nextDate: '2026-04-15' })
    expect(screen.getByTestId('today-empty')).toHaveTextContent(
      'No stops planned for today. Next planned day: Wed 15 Apr',
    )
    cleanup()
    renderBlock({})
    expect(screen.getByTestId('today-empty')).toHaveTextContent(
      /^No stops planned for today\.$/,
    )
    cleanup()
    await i18n.changeLanguage('de')
    renderBlock({}, 'de')
    expect(screen.getByRole('region', { name: /^Heute · Mo/ })).toBeVisible()
  })

  it('T-82-04 links a stop to its spot on the board and to Google Maps', () => {
    renderBlock({ stops: [{ link: visit, stopNumber: 1, colorIndex: 0 }] })
    expect(screen.getByRole('link', { name: 'Shibuya Sky' })).toHaveAttribute(
      'href',
      `/trips/${tripId}?spot=${spot.id}`,
    )
    expect(
      screen.getByRole('link', { name: 'Open Shibuya Sky in Google Maps' }),
    ).toHaveAttribute('href', mapsUrl)
  })
})

describe('visit rows of the entries', () => {
  afterEach(cleanup)

  const entry: PlanEntry = {
    id: '30000000-0000-0000-0000-000000000001',
    tripId,
    type: 'bucket',
    title: 'Tokyo',
    startDate: '2026-04-12',
    endDate: '2026-04-16',
    startTime: null,
    endTime: null,
    info: null,
    sortOrder: 0,
    outsideTripDates: false,
    color: null,
    home: null,
    spots: [
      visit,
      { ...visit, id: `${visit.id.slice(0, -1)}2`, visitDate: '2026-04-14' },
    ],
  }

  function renderList(today: string | null) {
    render(
      <MemoryRouter>
        <ScheduleList
          entries={[entry]}
          spots={[spot]}
          canEdit={false}
          selectedId={null}
          today={today}
          onSelect={() => undefined}
          onEdit={() => undefined}
          onAddSpot={async () => undefined}
          onRemoveSpot={async () => undefined}
          onReorder={async () => undefined}
          onCreateSpot={() => undefined}
          createdSpot={null}
        />
      </MemoryRouter>,
    )
  }

  it('T-82-04 give a visitor both links', async () => {
    await i18n.changeLanguage('en')
    renderList(null)
    const row = within(screen.getByTestId(`visit-${visit.id}`))
    expect(row.getByRole('link', { name: 'Shibuya Sky' })).toHaveAttribute(
      'href',
      `/trips/${tripId}?spot=${spot.id}`,
    )
    expect(
      row.getByRole('link', { name: 'Open Shibuya Sky in Google Maps' }),
    ).toHaveAttribute('href', mapsUrl)
  })

  it('T-82-03 mark only the header of today, in words', async () => {
    await i18n.changeLanguage('en')
    renderList('2026-04-14')
    expect(screen.getAllByTestId('today-mark')).toHaveLength(1)
    expect(
      screen.getByRole('button', { name: /^Tue 14 Apr · 1 stop\s*Today$/ }),
    ).toBeVisible()
    cleanup()
    renderList(null)
    expect(screen.queryByTestId('today-mark')).toBeNull()
  })
})
