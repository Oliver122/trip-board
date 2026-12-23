/** @vitest-environment jsdom */
import type { Photo } from '@tripboard/shared'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { Book } from './Book'
import { Cover } from './Cover'
import { groupBook } from './groups'
import { NotPlaced } from './NotPlaced'

function photo(id: string, change: Partial<Photo> = {}): Photo {
  return {
    id,
    tripId: 't',
    url: `/images/${id}/file`,
    width: 300,
    height: 200,
    bytes: 40_000,
    lat: 35.66,
    lng: 139.7,
    takenAt: '2026-04-13T10:00:00',
    spotId: null,
    spotTitle: null,
    placeSource: 'exif',
    caption: null,
    uploadedBy: { id: 'u', name: 'Aiko' },
    createdAt: '2026-05-01T00:00:00.000Z',
    zoom: null,
    original: null,
    ...change,
  }
}

const photos = [
  photo('a', { spotId: 's', spotTitle: 'Shibuya Sky' }),
  photo('b', { takenAt: '2026-04-18T08:05:00', lat: 35.0116, lng: 135.7681 }),
  photo('c', { takenAt: null, lat: null, lng: null }),
]

function renderBook(
  isShown: (id: string) => boolean,
  { list = photos, width = 960, onLoad = vi.fn() } = {},
) {
  const { days } = groupBook(list)
  render(
    <Book
      days={days}
      locale="en"
      width={width}
      maxPhotoHeight={600}
      highlightId="b"
      isShown={isShown}
      nameOf={() => null}
      labelOf={(item) => `Photo ${item.id}`}
      onOpen={() => undefined}
      onLoad={onLoad}
    />,
  )
  return onLoad
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
})

describe('photobook book', () => {
  it('R-47-06 shows a page per day with the spot title or the coordinates as place line', () => {
    renderBook(() => true)
    const day = screen.getByTestId('book-day-2026-04-13')
    expect(within(day).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Mon 13 Apr',
    )
    expect(within(day).getByTestId('book-place-line')).toHaveTextContent(
      'Shibuya Sky',
    )
    const kyoto = screen.getByTestId('book-day-2026-04-18')
    expect(within(kyoto).getByTestId('book-place-line')).toHaveTextContent(
      '35.012, 135.768',
    )
    expect(screen.getByTestId('book-photo-b')).toHaveAttribute(
      'data-highlighted',
      'true',
    )
    expect(screen.getByTestId('book-photo-a')).toHaveAttribute(
      'data-highlighted',
      'false',
    )
  })

  it('T-47-10 shows placeholders and no image in low data, and Load all loads the page', () => {
    const shown = new Set<string>()
    const onLoad = renderBook((id) => shown.has(id))
    expect(document.querySelectorAll('img')).toHaveLength(0)
    expect(screen.getAllByTestId('photo-placeholder')).toHaveLength(3)
    // One photo per page: no Load all (it needs more than one held photo).
    expect(screen.queryByTestId('book-load-all-2026-04-13')).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Load photo' })[0]!)
    expect(onLoad).toHaveBeenCalledTimes(1)
  })
})

describe('photobook captions', () => {
  it('T-56-02 prints a caption under its photo and nothing for a photo without one', () => {
    renderBook(() => true, {
      list: [photo('a', { caption: 'Crossing from above' }), photo('b')],
    })
    const caption = screen.getByTestId('book-caption-a')
    expect(caption.tagName).toBe('FIGCAPTION')
    expect(caption).toHaveTextContent('Crossing from above')
    expect(caption.closest('figure')).toContainElement(
      screen.getByTestId('book-photo-a'),
    )
    expect(screen.queryByTestId('book-caption-b')).toBeNull()
    expect(
      screen.getByTestId('book-photo-b').closest('figure')!.children,
    ).toHaveLength(1)
    expect(screen.getByTestId('book-photo-a')).toHaveAccessibleName('Photo a')
  })

  it('R-56-02 shows the headings and no photo before the width is known', () => {
    renderBook(() => true, { width: 0 })
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3)
    expect(document.querySelectorAll('img')).toHaveLength(0)
  })
})

const noDates = { name: 'Japan 2026', startDate: null, endDate: null }

function renderCover(
  list: Photo[],
  trip: Parameters<typeof Cover>[0]['trip'] = noDates,
  isShown: (id: string) => boolean = () => true,
) {
  cleanup()
  render(
    <Cover
      trip={trip}
      days={groupBook(list).days}
      locale="en"
      isShown={isShown}
    />,
  )
}

const coverSrc = () => screen.getByTestId('cover-photo').getAttribute('src')

describe('photobook cover', () => {
  it('T-56-02 prefers the trip dates, then the capture dates, else no date line', () => {
    renderCover(photos, {
      ...noDates,
      startDate: '2026-04-10',
      endDate: '2026-04-20',
    })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Japan 2026',
    )
    expect(screen.getByTestId('cover-dates')).toHaveTextContent(/10.+20/)
    renderCover(photos)
    expect(screen.getByTestId('cover-dates')).toHaveTextContent(/13.+–.+18/)
    renderCover([photo('a')])
    expect(screen.getByTestId('cover-dates')).not.toHaveTextContent('–')
    renderCover([photo('c', { takenAt: null })])
    expect(screen.queryByTestId('cover-dates')).toBeNull()
  })

  it.each([
    [
      'en',
      '3 photos · 2 days · 2 places',
      '1 photo · 1 day · 1 place',
      '1 photo',
    ],
    ['de', '3 Fotos · 2 Tage · 2 Orte', '1 Foto · 1 Tag · 1 Ort', '1 Foto'],
  ])(
    'T-56-02 counts in %s with plurals and leaves out zeros',
    async (language, many, one, zeros) => {
      await i18n.changeLanguage(language)
      renderCover(photos)
      expect(screen.getByTestId('cover-counts').textContent).toBe(many)
      renderCover([photo('a')])
      expect(screen.getByTestId('cover-counts').textContent).toBe(one)
      renderCover([photo('c', { takenAt: null, lat: null, lng: null })])
      expect(screen.getByTestId('cover-counts').textContent).toBe(zeros)
    },
  )

  it('T-56-02 counts a place once over all days', () => {
    renderCover([photo('a'), photo('b', { takenAt: '2026-04-14T10:00:00' })])
    expect(screen.getByTestId('cover-counts')).toHaveTextContent('1 place')
  })

  const tall = { width: 200, height: 300 }

  it('T-56-02 takes the first landscape photo with a caption', () => {
    renderCover([
      photo('a'),
      photo('b', { ...tall, caption: 'Tall' }),
      photo('c', { caption: 'Wide' }),
    ])
    expect(coverSrc()).toContain('/images/c/')
    expect(screen.getByTestId('cover-photo')).toHaveAttribute('alt', '')
  })

  it('T-56-02 takes the first landscape photo without any caption', () => {
    renderCover([photo('a', tall), photo('b')])
    expect(coverSrc()).toContain('/images/b/')
  })

  it('T-56-02 takes the first photo when none is landscape', () => {
    renderCover([photo('a', tall), photo('b', tall)])
    expect(coverSrc()).toContain('/images/a/')
  })

  it('R-56-17 shows no cover photo until it is loaded', () => {
    renderCover(photos, noDates, () => false)
    expect(screen.queryByTestId('cover-photo')).toBeNull()
  })

  it('R-56-01 shows only the name and trip dates without photos', () => {
    renderCover([], { ...noDates, startDate: '2026-04-10' })
    expect(screen.getByTestId('cover-dates')).toBeInTheDocument()
    expect(screen.queryByTestId('cover-counts')).toBeNull()
    expect(screen.queryByTestId('cover-photo')).toBeNull()
  })
})

describe('photobook not placed', () => {
  const props = {
    photos: [photo('c', { lat: null, lng: null })],
    open: true,
    onToggle: vi.fn(),
    placingId: null,
    isShown: () => true,
    labelOf: (item: Photo) => `Photo ${item.id}`,
    onLoad: vi.fn(),
    onPlace: vi.fn(),
    onPick: vi.fn(),
  }

  it('R-47-09 gives planners the place and pick buttons', () => {
    render(<NotPlaced {...props} />)
    fireEvent.click(screen.getByTestId('place-on-map-c'))
    expect(props.onPlace).toHaveBeenCalled()
    expect(screen.getByTestId('pick-spot-c')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Photo c' })).toBeInTheDocument()
  })

  it('R-56-12 is one line with Show while closed', () => {
    render(<NotPlaced {...props} open={false} />)
    expect(screen.getByRole('heading')).toHaveTextContent(
      '1 photo without a place',
    )
    const toggle = screen.getByRole('button', { name: 'Show' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('not-placed-c')).toBeNull()
    expect(document.querySelectorAll('img')).toHaveLength(0)
    fireEvent.click(toggle)
    expect(props.onToggle).toHaveBeenCalled()
  })

  it('R-56-17 offers Load photo instead of a thumbnail in low data', () => {
    render(<NotPlaced {...props} isShown={() => false} />)
    expect(document.querySelectorAll('img')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Load photo' }))
    expect(props.onLoad).toHaveBeenCalledWith(props.photos[0])
  })
})
