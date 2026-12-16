import { type JoinPreview } from '@tripboard/shared'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { LanguageSwitch } from '../components/Preferences'
import { ErrorNotice } from '../components/notice'
import { ErrorState, LoadingState } from '../components/states'
import { Button, buttonVariants } from '../components/ui/button'
import { EmptyState } from '../components/ui/empty-state'
import { cn } from '../lib/utils'
import { ApiError, isAuth } from '../api/http'
import { acceptJoin, previewJoin } from '../members/client'
import { useSession } from '../session'
import { roleName } from '../trips/TripCard'

type JoinState = 'loading' | 'ready' | 'expired' | 'used' | 'unknown' | 'error'

export function JoinPage() {
  const { t } = useTranslation()
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const session = useSession()
  const [state, setState] = useState<JoinState>('loading')
  const [preview, setPreview] = useState<JoinPreview | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState('')
  const [rateLimited, setRateLimited] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setState('loading')
    setPreview(null)
    setJoinError('')
    setRateLimited(false)
    void previewJoin(code, controller.signal)
      .then((next) => {
        setPreview(next)
        setState('ready')
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof Error && error.name === 'AbortError') return
        if (error instanceof ApiError && error.status === 410) {
          setState(error.code === 'used' ? 'used' : 'expired')
          return
        }
        if (error instanceof ApiError && [400, 404].includes(error.status)) {
          setState('unknown')
          return
        }
        setRateLimited(error instanceof ApiError && error.status === 429)
        setState('error')
      })
    return () => controller.abort()
  }, [attempt, code])

  async function join() {
    setJoining(true)
    setJoinError('')
    try {
      const tripId = await acceptJoin(code)
      navigate(`/trips/${tripId}`)
    } catch (error) {
      if (isAuth(error)) {
        session.reload()
        return
      }
      if (error instanceof ApiError && error.status === 410) {
        setState(error.code === 'used' ? 'used' : 'expired')
      } else if (error instanceof ApiError && error.status === 404) {
        setState('unknown')
      } else if (error instanceof ApiError && error.status === 429) {
        setJoinError(t('join.rateLimited'))
      } else {
        setJoinError(t('join.joinError'))
      }
      setJoining(false)
    }
  }

  const next = `/join/${code}`

  if (state === 'unknown') {
    return (
      <main className="flex-1 overflow-auto">
        <EmptyState
          testId="join-invalid"
          title={t('join.unknown')}
          body={t('join.unknownHint')}
          action={
            <Link
              to="/trips"
              className={cn(buttonVariants(), 'w-full sm:w-auto')}
            >
              {t('phone.back')}
            </Link>
          }
        />
      </main>
    )
  }

  return (
    <main className="grid flex-1 place-items-center bg-background px-4 py-8">
      <section className="w-full max-w-md rounded-card border border-border bg-card p-6 text-foreground shadow-panel">
        <div className="mb-4">
          <LanguageSwitch />
        </div>
        {state === 'loading' ? <LoadingState /> : null}
        {state === 'error' ? (
          <ErrorState
            message={rateLimited ? t('join.rateLimited') : t('join.loadError')}
            retry={() => setAttempt((value) => value + 1)}
          />
        ) : null}
        {state === 'expired' ? (
          <>
            <h1 className="mb-2 text-xl font-semibold">{t('join.title')}</h1>
            <p>{t('invite.expired')}</p>
          </>
        ) : null}
        {state === 'used' ? (
          <>
            <h1 className="mb-2 text-xl font-semibold">{t('join.title')}</h1>
            <p>{t('invite.used')}</p>
          </>
        ) : null}
        {state === 'ready' && preview ? (
          <>
            <h1 className="mb-2 text-xl font-semibold">
              {t('join.invited', { trip: preview.tripName })}
            </h1>
            <p className="mb-3 text-muted">
              {t('join.by', {
                name: preview.ownerName,
                count: preview.memberCount,
              })}
            </p>
            <p className="mb-4 inline-flex min-h-8 items-center rounded-full border border-border px-3 text-sm">
              {roleName(t, preview.role)}
            </p>
            {joinError ? (
              <ErrorNotice className="mb-3">{joinError}</ErrorNotice>
            ) : null}
            {session.status === 'loading' ? <LoadingState /> : null}
            {session.status === 'anonymous' || session.status === 'error' ? (
              <a
                className={cn(buttonVariants(), 'bg-[#5865F2] text-white')}
                href={`/api/auth/discord?next=${encodeURIComponent(next)}`}
              >
                {t('login.continue')}
              </a>
            ) : null}
            {session.status === 'ready' ? (
              <Button disabled={joining} onClick={() => void join()}>
                {t('join.join')}
              </Button>
            ) : null}
          </>
        ) : null}
      </section>
    </main>
  )
}
