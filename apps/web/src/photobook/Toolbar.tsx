import { ImagePlus, Images, LoaderCircle, Map as MapIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../components/ui/button'
import { phoneQuery, useMediaQuery } from '../lib/media'
import { cn } from '../lib/utils'
import type { Uploads } from './use-uploads'

/** The *Big pictures* button; it takes the focus when a picture is gone (R-57-12). */
export const picturesButtonId = 'photobook-pictures'

/**
 * Day bar, *Add photos*, *Big pictures* and *Map* above the scrolling book
 * (R-56-05, R-56-06, R-57-01).
 */
export function Toolbar({
  days,
  currentDay,
  onDay,
  uploads,
  pictures,
  map,
}: {
  /** One entry per day page, in order; the day bar shows from two entries on. */
  days: Array<{ key: string; label: string }>
  /** The day page at the top of the view. */
  currentDay: string | null
  onDay: (key: string) => void
  /** Null for visitors: no *Add photos*. */
  uploads: Uploads | null
  /** The big pictures mode, at every width. */
  pictures: { open: boolean; onToggle: () => void }
  /** Null below 640 px, where the floating button switches the view. */
  map: { open: boolean; onToggle: () => void } | null
}) {
  const { t } = useTranslation()
  const phone = useMediaQuery(phoneQuery)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const bar = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const showDays = days.length >= 2
  const keys = days.map((day) => day.key).join()

  // Only the bar's own scroll: `scrollIntoView` would move the book too.
  useEffect(() => {
    const nav = bar.current
    const entry = nav?.querySelector('[aria-current="true"]')
    if (!nav || !entry) return
    const box = nav.getBoundingClientRect()
    const item = entry.getBoundingClientRect()
    const by =
      item.left < box.left
        ? item.left - box.left
        : Math.max(0, item.right - box.right)
    if (by === 0) return
    nav.scrollTo({
      left: nav.scrollLeft + by,
      behavior: reduced ? 'auto' : 'smooth',
    })
  }, [currentDay, keys, phone, reduced])

  const progress = uploads?.running ? uploads.progress : null
  const progressText = progress
    ? t('photobook.upload.progress', progress)
    : null

  return (
    <div
      data-testid="photobook-toolbar"
      className="shrink-0 border-b border-border bg-card"
    >
      {/* 55 px and the border: 56 in all. */}
      <div className="flex h-[55px] items-center gap-2 px-2">
        {showDays ? (
          <nav
            ref={bar}
            aria-label={t('photobook.days')}
            data-testid="day-bar"
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {days.map((day) => (
              <Button
                key={day.key}
                variant="ghost"
                data-testid={`day-bar-${day.key}`}
                aria-current={day.key === currentDay ? 'true' : undefined}
                className={cn(
                  'min-w-11 shrink-0 rounded-none border-b-2 border-transparent px-3 whitespace-nowrap focus-visible:outline-offset-[-2px]',
                  // The line marks the current day, not the color alone.
                  day.key === currentDay && 'border-accent text-foreground',
                )}
                onClick={() => onDay(day.key)}
              >
                {day.label}
              </Button>
            ))}
          </nav>
        ) : null}
        <div className="ml-auto flex shrink-0 gap-2">
          {uploads ? (
            <>
              <Button
                variant="outline"
                size={phone ? 'icon' : 'default'}
                data-testid="add-photos"
                className="disabled:opacity-60"
                disabled={!uploads.enabled && !uploads.running}
                aria-label={
                  phone ? (progressText ?? t('photobook.addPhotos')) : undefined
                }
                onClick={() => {
                  if (uploads.running) uploads.show()
                  else input.current?.click()
                }}
              >
                {phone && progressText ? (
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-5 animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <ImagePlus aria-hidden="true" className="size-5" />
                )}
                {phone ? null : (progressText ?? t('photobook.addPhotos'))}
              </Button>
              <input
                ref={input}
                data-testid="photo-file-input"
                type="file"
                accept={
                  phone
                    ? 'image/*'
                    : 'image/jpeg,image/png,image/webp,image/heic,.heic'
                }
                multiple
                hidden
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])]
                  event.target.value = ''
                  uploads.take(files)
                }}
              />
            </>
          ) : null}
          <Button
            id={picturesButtonId}
            variant="outline"
            size={phone ? 'icon' : 'default'}
            data-testid="photobook-pictures"
            aria-pressed={pictures.open}
            aria-label={phone ? t('photobook.pictures.toggle') : undefined}
            className={cn(pictures.open && 'border-foreground bg-hover')}
            onClick={pictures.onToggle}
          >
            <Images aria-hidden="true" className="size-5" />
            {phone ? null : t('photobook.pictures.toggle')}
          </Button>
          {map ? (
            <Button
              variant="outline"
              size={phone ? 'icon' : 'default'}
              data-testid="photobook-map"
              aria-pressed={map.open}
              aria-label={phone ? t('photobook.toggleMap') : undefined}
              className={cn(map.open && 'border-foreground bg-hover')}
              onClick={map.onToggle}
            >
              <MapIcon aria-hidden="true" className="size-5" />
              {phone ? null : t('photobook.toggleMap')}
            </Button>
          ) : null}
        </div>
      </div>
      {uploads && !uploads.enabled ? (
        <p data-testid="uploads-paused" className="m-0 px-3 pb-2 text-sm">
          {t('board.uploadsPaused')}
        </p>
      ) : null}
    </div>
  )
}
