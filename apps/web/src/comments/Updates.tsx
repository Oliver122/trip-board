import { tripUpdateLimits, type TripUpdate } from '@tripboard/shared'
import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { isAuth } from '../api/http'
import { ErrorState, LoadingState } from '../components/states'
import { Toast } from '../components/Toast'
import { Button } from '../components/ui/button'
import { activeLocale } from '../i18n'
import { useSession } from '../session'
import { CommentBody } from './body'
import { onUpdatesChanged } from './bus'
import { createUpdate, listUpdates } from './client'
import { useKeptText } from './drafts'
import { MentionField } from './MentionField'
import { Avatar } from './SpotDiscussion'
import { fullDate, relativeTime } from './time'

const isPending = (update: TripUpdate) => update.id.startsWith('temp-')

/** The trip updates at the top of the News panel (R-60-07). */
export function Updates({
  tripId,
  canPost,
}: {
  tripId: string
  canPost: boolean
}) {
  const { t, i18n } = useTranslation()
  const { user, reload } = useSession()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const headingId = useId()
  const composeId = useId()
  const fieldId = useId()
  const [updates, setUpdates] = useState<TripUpdate[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [draft, setDraft] = useKeptText(`update:${tripId}`)
  const [busy, setBusy] = useState(false)
  const [sendFailed, setSendFailed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    listUpdates(tripId, controller.signal)
      .then((loaded) => {
        setFailed(false)
        // One still on its way stays on top of a refetch.
        setUpdates((current) => [
          ...(current ?? []).filter(isPending),
          ...loaded,
        ])
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (isAuth(error)) reload()
        else setFailed(true)
      })
    return () => controller.abort()
  }, [tripId, reloadToken, reload])

  useEffect(
    () => onUpdatesChanged(() => setReloadToken((value) => value + 1)),
    [],
  )

  const length = draft.trim().length
  const canSend = length > 0 && length <= tripUpdateLimits.body && !busy

  async function send() {
    if (!canSend) return
    const body = draft.trim()
    const tempId = `temp-${Date.now()}`
    const optimistic: TripUpdate = {
      id: tempId,
      tripId,
      body,
      createdAt: new Date().toISOString(),
      author: user
        ? {
            id: user.id,
            displayName: user.displayName ?? user.username,
            avatarUrl: user.avatarUrl,
          }
        : null,
      mentions: [],
    }
    setUpdates((current) => [optimistic, ...(current ?? [])])
    setDraft('')
    setSendFailed(false)
    setBusy(true)
    try {
      const created = await createUpdate(tripId, body)
      setUpdates((current) =>
        (current ?? [])
          // A refetch may have brought it already.
          .filter((item) => item.id !== created.id)
          .map((item) => (item.id === tempId ? created : item)),
      )
    } catch (error) {
      setUpdates(
        (current) => current?.filter((item) => item.id !== tempId) ?? null,
      )
      setDraft((current) => (current === '' ? body : current))
      if (isAuth(error)) reload()
      else setSendFailed(true)
    } finally {
      setBusy(false)
    }
  }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      void send()
    }
  }

  const list = (updates ?? []).slice(0, tripUpdateLimits.list)
  const shown = showAll ? list : list.slice(0, tripUpdateLimits.shown)

  return (
    <section
      aria-labelledby={headingId}
      data-testid="news-updates"
      className="space-y-3 border-b border-border pb-4"
    >
      <h3 id={headingId} className="font-semibold">
        {t('news.updates.title')}
      </h3>
      {canPost ? (
        <div className="space-y-2">
          <h4 id={composeId} className="text-sm font-semibold">
            {t('news.updates.compose')}
          </h4>
          <label htmlFor={fieldId} className="sr-only">
            {t('news.updates.label')}
          </label>
          <MentionField
            tripId={tripId}
            id={fieldId}
            value={draft}
            rows={2}
            placeholder={t('news.updates.placeholder')}
            onValueChange={setDraft}
            onKeyDown={onKey}
            className="w-full rounded-[8px] border border-border bg-card px-3 py-2 text-foreground"
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted">
              {draft.length >= tripUpdateLimits.counterFrom
                ? t('news.updates.counter', { count: draft.length })
                : null}
            </p>
            <Button
              type="button"
              disabled={!canSend}
              onClick={() => void send()}
            >
              {t('news.updates.send')}
            </Button>
          </div>
        </div>
      ) : null}
      {updates === null ? (
        failed ? (
          <ErrorState
            message={t('news.updates.loadError')}
            retry={() => {
              setFailed(false)
              setReloadToken((value) => value + 1)
            }}
          />
        ) : (
          <LoadingState />
        )
      ) : list.length === 0 ? (
        <p className="text-muted" data-testid="updates-empty">
          {t('news.updates.empty')}
        </p>
      ) : (
        <ul className="m-0 list-none space-y-3 p-0">
          {shown.map((update) => {
            const name = update.author?.displayName ?? t('news.updates.former')
            return (
              <li key={update.id} data-testid="update" className="flex gap-2">
                <Avatar name={name} url={update.author?.avatarUrl ?? null} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-semibold">{name}</span>
                    <time
                      dateTime={update.createdAt}
                      title={fullDate(update.createdAt, locale)}
                      className="text-muted"
                    >
                      {relativeTime(update.createdAt, locale)}
                    </time>
                  </p>
                  <CommentBody body={update.body} mentions={update.mentions} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {list.length > tripUpdateLimits.shown ? (
        <Button variant="outline" onClick={() => setShowAll((value) => !value)}>
          {t(showAll ? 'news.updates.showFewer' : 'news.updates.showAll')}
        </Button>
      ) : null}
      {sendFailed ? (
        <Toast
          toast={{ message: t('news.updates.sendError'), kind: 'error' }}
          onClose={() => setSendFailed(false)}
        />
      ) : null}
    </section>
  )
}
