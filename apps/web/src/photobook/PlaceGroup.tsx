// One place of a day page: its line and the blocks of photos (R-56-02, R-56-03).
import type { Photo } from '@tripboard/shared'
import { ImageIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { hoverClass } from '../components/ui/hover'
import { imageSrc } from '../images/client'
import { formatSize } from '../images/format'
import { cn } from '../lib/utils'
import type { PlaceGroup } from './groups'
import {
  captionHeight,
  layoutPage,
  pageGap,
  type PageBlock,
  type PageCell,
} from './layout-page'
import { formatPoint } from './time'

/**
 * A photo held back by low data, as big as the photo would be (R-56-17). The
 * whole box is the button, so it works in the smallest cell of a row too.
 */
export function PhotoPlaceholder({
  photo,
  highlighted = false,
  className,
  onLoad,
}: {
  photo: Photo
  highlighted?: boolean
  className?: string
  onLoad: () => void
}) {
  const { t, i18n } = useTranslation()
  const size = formatSize(photo.bytes, i18n.language)
  // In a narrow box the words stay for screen readers only.
  const words = '[@container(max-width:96px)]:sr-only'
  return (
    <div
      data-testid="photo-placeholder"
      data-highlighted={highlighted ? 'true' : 'false'}
      role="group"
      aria-label={t('lowData.photoPlaceholder', { size })}
      className={cn('size-full [container-type:inline-size]', className)}
    >
      <button
        type="button"
        aria-label={t('lowData.loadPhoto')}
        className={cn(
          hoverClass.secondary,
          'flex size-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-[8px] p-0.5 text-center text-xs',
        )}
        onClick={onLoad}
      >
        <ImageIcon aria-hidden="true" className="size-5 shrink-0 text-muted" />
        <span className={cn(words, 'text-muted')}>{size}</span>
        <span className={words}>{t('lowData.loadPhoto')}</span>
      </button>
    </div>
  )
}

type PhotoProps = {
  highlightId: string | null
  isShown: (id: string) => boolean
  labelOf: (photo: Photo) => string
  onOpen: (photo: Photo) => void
  onLoad: (photos: Photo[]) => void
}

/** A photo with its caption printed under it. */
function Figure({
  photo,
  cell,
  highlightId,
  isShown,
  labelOf,
  onOpen,
  onLoad,
}: PhotoProps & { photo: Photo; cell: PageCell }) {
  const highlighted = highlightId === photo.id
  const ring =
    'rounded-[8px] data-[highlighted=true]:outline data-[highlighted=true]:outline-2 data-[highlighted=true]:outline-offset-2 data-[highlighted=true]:outline-accent'
  return (
    <figure className="m-0 shrink-0" style={{ width: cell.width }}>
      <div
        id={`book-tile-${photo.id}`}
        className="scroll-mt-4"
        style={{ height: cell.height }}
      >
        {isShown(photo.id) ? (
          <button
            type="button"
            data-testid={`book-photo-${photo.id}`}
            data-highlighted={highlighted ? 'true' : 'false'}
            aria-label={labelOf(photo)}
            className={cn(
              hoverClass.card,
              ring,
              // No border: it would shrink the image and crop it.
              'block size-full overflow-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
            )}
            onClick={() => onOpen(photo)}
          >
            <img
              src={imageSrc(photo.url)}
              alt=""
              loading="lazy"
              draggable={false}
              className="block size-full object-cover"
            />
          </button>
        ) : (
          <PhotoPlaceholder
            photo={photo}
            highlighted={highlighted}
            className={ring}
            onLoad={() => onLoad([photo])}
          />
        )}
      </div>
      {photo.caption ? (
        <figcaption
          data-testid={`book-caption-${photo.id}`}
          className="overflow-hidden pt-1 text-sm leading-5 text-muted"
          style={{ height: captionHeight }}
        >
          <span className="line-clamp-2 break-words">{photo.caption}</span>
        </figcaption>
      ) : null}
    </figure>
  )
}

function Block({
  block,
  byId,
  ...props
}: PhotoProps & { block: PageBlock; byId: Map<string, Photo> }) {
  const figure = (cell: PageCell) => {
    const photo = byId.get(cell.id)
    return photo ? (
      <Figure key={cell.id} photo={photo} cell={cell} {...props} />
    ) : null
  }
  const gap = { gap: pageGap }
  if (block.kind === 'single') {
    return <div className="flex justify-center">{figure(block.large)}</div>
  }
  if (block.kind === 'split') {
    // The large photo stays first in the DOM when it stands on the right.
    return (
      <div
        className={cn(
          'flex items-start',
          block.side === 'right' && 'flex-row-reverse',
        )}
        style={gap}
      >
        {figure(block.large)}
        <div className="flex flex-col" style={gap}>
          {block.column.map(figure)}
        </div>
      </div>
    )
  }
  return (
    <div
      className="mx-auto flex flex-col"
      // Rows under a large photo are as wide as the photo.
      style={{ ...gap, width: block.large?.width ?? '100%' }}
    >
      {block.large ? figure(block.large) : null}
      {block.rows.map((row) => (
        <div key={row[0]?.id} className="flex items-start" style={gap}>
          {row.map(figure)}
        </div>
      ))}
    </div>
  )
}

function PlaceLine({
  group,
  name,
}: {
  group: PlaceGroup
  name: string | null
}) {
  const { t } = useTranslation()
  const text = group.spotTitle
    ? group.spotTitle
    : group.lat === null || group.lng === null
      ? t('photobook.notPlaced')
      : name
        ? t('photobook.near', { place: name })
        : formatPoint(group.lat, group.lng)
  return (
    <h3 data-testid="book-place-line" className="m-0 text-base font-medium">
      {text}
    </h3>
  )
}

export function Place({
  group,
  name,
  width,
  maxPhotoHeight,
  ...props
}: PhotoProps & {
  group: PlaceGroup
  name: string | null
  width: number
  maxPhotoHeight: number
}) {
  const byId = new Map(group.photos.map((photo) => [photo.id, photo]))
  return (
    <div data-testid="book-place" className="mt-8 flex flex-col gap-3">
      <PlaceLine group={group} name={name} />
      <div className="flex flex-col gap-6">
        {layoutPage(group.photos, width, maxPhotoHeight).map((block) => (
          <Block
            key={
              block.large?.id ??
              (block.kind === 'rows' ? block.rows[0]?.[0]?.id : null)
            }
            block={block}
            byId={byId}
            {...props}
          />
        ))}
      </div>
    </div>
  )
}
