import type { Photo } from '@tripboard/shared'
import { useTranslation } from 'react-i18next'
import { Button } from '../components/ui/button'
import { imageSrc } from '../images/client'
import { PhotoPlaceholder } from './PlaceGroup'

/** Photos with no point and no spot, as one line that opens (R-56-12). */
export function NotPlaced({
  photos,
  open,
  onToggle,
  placingId,
  isShown,
  labelOf,
  onLoad,
  onPlace,
  onPick,
}: {
  photos: Photo[]
  open: boolean
  onToggle: () => void
  placingId: string | null
  isShown: (id: string) => boolean
  labelOf: (photo: Photo) => string
  onLoad: (photo: Photo) => void
  onPlace: (photo: Photo) => void
  onPick: (photo: Photo) => void
}) {
  const { t } = useTranslation()
  return (
    <section
      data-testid="not-placed"
      aria-labelledby="not-placed-title"
      className="flex min-w-0 flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-center gap-3">
        <h2 id="not-placed-title" className="m-0 text-sm font-medium">
          {t('photobook.withoutPlace', { count: photos.length })}
        </h2>
        <Button
          variant="outline"
          data-testid="not-placed-toggle"
          aria-expanded={open}
          aria-controls="not-placed-list"
          onClick={onToggle}
        >
          {t(open ? 'photobook.hideUnplaced' : 'photobook.showUnplaced')}
        </Button>
      </div>
      {/* Closed, no card exists, so no thumbnail is requested. */}
      <ul
        id="not-placed-list"
        hidden={!open}
        className={
          open ? 'm-0 flex list-none gap-3 overflow-x-auto p-1' : undefined
        }
      >
        {open
          ? photos.map((photo) => (
              <li
                key={photo.id}
                id={`not-placed-item-${photo.id}`}
                data-testid={`not-placed-${photo.id}`}
                className="flex w-52 shrink-0 flex-col gap-2 rounded-card border border-border bg-card p-2"
              >
                <div className="h-32">
                  {isShown(photo.id) ? (
                    <img
                      src={imageSrc(photo.url)}
                      alt={photo.caption ?? labelOf(photo)}
                      loading="lazy"
                      draggable={false}
                      className="block size-full rounded-[8px] object-cover"
                    />
                  ) : (
                    <PhotoPlaceholder
                      photo={photo}
                      onLoad={() => onLoad(photo)}
                    />
                  )}
                </div>
                <Button
                  variant="outline"
                  data-testid={`place-on-map-${photo.id}`}
                  aria-pressed={placingId === photo.id}
                  onClick={() => onPlace(photo)}
                >
                  {t('photobook.placeOnMap')}
                </Button>
                <Button
                  variant="outline"
                  data-testid={`pick-spot-${photo.id}`}
                  onClick={() => onPick(photo)}
                >
                  {t('photobook.pickSpot')}
                </Button>
              </li>
            ))
          : null}
      </ul>
    </section>
  )
}
