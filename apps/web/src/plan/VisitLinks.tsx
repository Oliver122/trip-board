import type { Spot } from '@tripboard/shared'
import { MapPin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'
import { googleMapsUrl } from '../spots/maps-link'

/** A visit's title: opens the spot's panel on the board (R-82-06). */
export function VisitTitle({
  spot,
  title,
  testId,
}: {
  spot: Spot | undefined
  title: string
  testId: string
}) {
  if (!spot) {
    return (
      <span data-testid={testId} className="block font-medium">
        {title}
      </span>
    )
  }
  return (
    <Link
      to={`/trips/${spot.tripId}?spot=${spot.id}`}
      data-testid={testId}
      className={cn(hoverClass.link, 'block w-fit max-w-full font-medium')}
    >
      {title}
    </Link>
  )
}

/** Opens a visit's spot in Google Maps, 44 × 44 px (R-82-06). */
export function VisitMapsLink({
  spot,
  testId,
}: {
  spot: Spot | undefined
  testId: string
}) {
  const { t } = useTranslation()
  if (!spot) return null
  return (
    <a
      href={googleMapsUrl(spot)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      aria-label={t('phone.openSpotInMaps', { title: spot.title })}
      className={cn(
        hoverClass.ghost,
        'inline-flex size-11 shrink-0 items-center justify-center rounded-[8px]',
      )}
    >
      <MapPin aria-hidden="true" className="size-5" />
    </a>
  )
}
