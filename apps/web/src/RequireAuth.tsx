import { Navigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, LoadingState } from './components/states'
import { useSession } from './session'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { status, offline, reload } = useSession()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <main className="px-4 py-8 md:px-8">
        <LoadingState />
      </main>
    )
  }
  if (status === 'error') {
    return (
      <main className="px-4 py-8 md:px-8">
        <ErrorState retry={reload} />
      </main>
    )
  }
  if (status === 'anonymous') {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
  }
  // Only trips are saved on the device (R-84-02); other pages need the server.
  if (offline && !/^\/trips(\/|$)/.test(location.pathname)) {
    return (
      <main className="px-4 py-8 md:px-8">
        <ErrorState message={t('offline.page')} retry={reload} />
      </main>
    )
  }
  return children
}
