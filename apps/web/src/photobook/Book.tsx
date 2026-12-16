import type { Photo } from '@tripboard/shared'
import { useTranslation } from 'react-i18next'
import { hoverClass } from '../components/ui/hover'
import { formatSize } from '../images/format'
import type { AppLocale } from '../lib/locale'
import { cn } from '../lib/utils'
import { formatDayLabel } from '../plan/plan-scene'
import type { DayPage } from './groups'
import { Place } from './PlaceGroup'

/** The day pages: large photos and captions per place (R-56-02). */
export function Book({
  days,
  locale,
  width,
  maxPhotoHeight,
  highlightId,
  isShown,
  nameOf,
  labelOf,
  onOpen,
  onLoad,
}: {
  days: DayPage[]
  locale: AppLocale
  /** Content width in px, 0 before the first measurement. */
  width: number
  maxPhotoHeight: number
  highlightId: string | null
  isShown: (id: string) => boolean
  nameOf: (lat: number, lng: number) => string | null
  labelOf: (photo: Photo) => string
  onOpen: (photo: Photo) => void
  onLoad: (photos: Photo[]) => void
}) {
  const { t, i18n } = useTranslation()
  return (
    <>
      {days.map((day, index) => {
        const held = day.places
          .flatMap((place) => place.photos)
          .filter((photo) => !isShown(photo.id))
        return (
          <section
            key={day.key}
            data-testid={`book-day-${day.key}`}
            aria-labelledby={`book-day-title-${day.key}`}
            className={cn(
              'pt-12 sm:pt-20',
              // So the last day can be scrolled to the top (R-56-06).
              days.length > 1 && index === days.length - 1 && 'min-h-[100cqh]',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <h2
                id={`book-day-title-${day.key}`}
                tabIndex={-1}
                className="m-0 scroll-mt-4 rounded-[8px] text-2xl font-semibold focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-accent sm:text-3xl"
              >
                {day.date
                  ? formatDayLabel(day.date, locale)
                  : t('photobook.noDate')}
              </h2>
              {held.length > 1 ? (
                <button
                  type="button"
                  data-testid={`book-load-all-${day.key}`}
                  className={cn(
                    hoverClass.secondary,
                    'inline-flex min-h-11 items-center rounded-[8px] px-3 text-sm',
                  )}
                  onClick={() => onLoad(held)}
                >
                  {t('lowData.loadAll', {
                    size: formatSize(
                      held.reduce((sum, photo) => sum + photo.bytes, 0),
                      i18n.language,
                    ),
                  })}
                </button>
              ) : null}
            </div>
            {day.places.map((group) => (
              <Place
                key={group.key}
                group={group}
                name={
                  group.lat === null || group.lng === null
                    ? null
                    : nameOf(group.lat, group.lng)
                }
                width={width}
                maxPhotoHeight={maxPhotoHeight}
                highlightId={highlightId}
                isShown={isShown}
                labelOf={labelOf}
                onOpen={onOpen}
                onLoad={onLoad}
              />
            ))}
          </section>
        )
      })}
    </>
  )
}
