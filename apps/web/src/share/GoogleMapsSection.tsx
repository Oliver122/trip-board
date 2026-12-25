import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { CopyFailed, useCopy } from '../components/copy'
import { Button, buttonVariants } from '../components/ui/button'
import { bookmarkletCode } from './bookmarklet'

/**
 * How to send places from Google Maps (R-33-10): the body of the account
 * page's *Google Maps* card, which brings the heading (R-62-03).
 */
export function GoogleMapsSection() {
  const { t } = useTranslation()
  const linkRef = useRef<HTMLAnchorElement>(null)
  const code = bookmarkletCode(window.location.origin)

  // React 19 refuses javascript: URLs in href, so the attribute is set here.
  useEffect(() => {
    linkRef.current?.setAttribute('href', code)
  }, [code])

  const { state, copy } = useCopy(code)

  return (
    <div data-testid="google-maps-section" className="space-y-3 px-4 py-3">
      <p>{t('share.account.intro')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          ref={linkRef}
          draggable
          data-testid="bookmarklet"
          className={buttonVariants({ variant: 'outline' })}
        >
          {t('share.account.bookmarklet')}
        </a>
        <Button variant="outline" onClick={copy}>
          {t('share.account.copy')}
        </Button>
        <span role="status">
          {state === 'copied' ? t('share.account.copied') : null}
        </span>
        {state === 'failed' ? <CopyFailed text={code} /> : null}
      </div>
      <h3 className="text-sm font-semibold">{t('share.account.desktop')}</h3>
      <p>{t('share.account.desktopHow')}</p>
      <h3 className="text-sm font-semibold">{t('share.account.android')}</h3>
      <p>{t('share.account.androidHow')}</p>
      <h3 className="text-sm font-semibold">{t('share.account.iphone')}</h3>
      <p>{t('share.account.iphoneHow')}</p>
    </div>
  )
}
