import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isAuth } from '../api/http'
import { CopiedStatus, CopyFailed, useCopy } from '../components/copy'
import { ErrorNotice } from '../components/notice'
import { ErrorState, LoadingState } from '../components/states'
import { Button } from '../components/ui/button'
import { useConfirm } from '../components/ui/confirm'
import {
  getShareLink,
  removeShareLink,
  sharedPlanUrl,
  writeShareLink,
} from './client'

/** The owner's read-only link to the schedule (R-85-06). */
export function ReadOnlyLinkSection({
  tripId,
  onSignedOut,
}: {
  tripId: string
  onSignedOut: () => void
}) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    getShareLink(tripId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return
        setToken(next)
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [attempt, tripId])

  async function change(action: () => Promise<string | null>) {
    setBusy(true)
    setFailed(false)
    try {
      setToken(await action())
    } catch (error) {
      if (isAuth(error)) return onSignedOut()
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  async function renew() {
    const yes = await confirm({
      title: t('shareLink.renewTitle'),
      message: t('shareLink.renewBody'),
      confirmLabel: t('shareLink.renew'),
    })
    if (yes) await change(() => writeShareLink(tripId))
  }

  async function turnOff() {
    const yes = await confirm({
      title: t('shareLink.offTitle'),
      message: t('shareLink.offBody'),
      confirmLabel: t('shareLink.off'),
      danger: true,
    })
    if (yes) {
      await change(async () => {
        await removeShareLink(tripId)
        return null
      })
    }
  }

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
      {failed ? <ErrorNotice>{t('shareLink.saveError')}</ErrorNotice> : null}
      {status === 'loading' ? <LoadingState /> : null}
      {status === 'error' ? (
        <ErrorState
          message={t('shareLink.loadError')}
          retry={() => setAttempt((value) => value + 1)}
        />
      ) : null}
      {status === 'ready' && !token ? (
        <Button
          disabled={busy}
          onClick={() => void change(() => writeShareLink(tripId))}
        >
          {t('shareLink.create')}
        </Button>
      ) : null}
      {status === 'ready' && token ? (
        <>
          <p className="truncate text-sm" data-testid="share-link-url">
            {sharedPlanUrl(token)}
          </p>
          <div className="flex flex-wrap gap-2">
            <CopyLinkButton url={sharedPlanUrl(token)} busy={busy} />
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void renew()}
            >
              {t('shareLink.renew')}
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => void turnOff()}
            >
              {t('shareLink.off')}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  )
}

function CopyLinkButton({ url, busy }: { url: string; busy: boolean }) {
  const { t } = useTranslation()
  const { state, copy } = useCopy(url)
  const copied = state === 'copied'
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={copy}>
        <Copy aria-hidden="true" className="size-4" />
        {copied ? t('invite.copied') : t('shareLink.copy')}
      </Button>
      <CopiedStatus message={copied ? t('invite.copied') : ''} />
      {state === 'failed' ? (
        <CopyFailed text={url} className="order-last" />
      ) : null}
    </>
  )
}
