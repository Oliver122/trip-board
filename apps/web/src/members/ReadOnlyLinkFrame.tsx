import { Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../components/ui/button'

/**
 * Heading and text of the read-only link section. An invisible copy of its
 * tallest content keeps the height the same while the file and the link load,
 * without a link and with one: the dialog is centred, so it would move under
 * the pointer.
 */
export function ReadOnlyLinkFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <section
      aria-labelledby="share-link-title"
      data-testid="share-link"
      className="space-y-3 border-t border-border pt-4"
    >
      <h3 id="share-link-title" className="font-semibold">
        {t('shareLink.section')}
      </h3>
      <p className="text-sm text-muted">{t('shareLink.intro')}</p>
      <div className="grid grid-cols-1">
        <div
          aria-hidden="true"
          className="invisible col-start-1 row-start-1 space-y-3"
        >
          <p className="text-sm">&nbsp;</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled>
              <Copy className="size-4" />
              {t('shareLink.copy')}
            </Button>
            <Button variant="outline" disabled>
              {t('shareLink.renew')}
            </Button>
            <Button variant="danger" disabled>
              {t('shareLink.off')}
            </Button>
          </div>
        </div>
        <div className="col-start-1 row-start-1 space-y-3">{children}</div>
      </div>
    </section>
  )
}
