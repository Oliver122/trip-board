import { CloudOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { fullDate } from '../comments/time'
import { activeLocale } from '../i18n'

/** Says that saved data is on screen and how old it is (R-84-04). */
export function OfflineBanner({ savedAt }: { savedAt: number }) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  return (
    <p
      role="status"
      data-testid="offline-banner"
      className="m-0 flex shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-2 text-sm font-semibold"
    >
      <CloudOff aria-hidden="true" className="size-4 shrink-0" />
      {t('offline.banner', {
        time: fullDate(new Date(savedAt).toISOString(), locale),
      })}
    </p>
  )
}
