import { Component, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isMissingFile, reloadPage } from '../lib/missing-file'
import { hasUnsaved } from '../lib/unsaved'
import { ErrorState } from './states'
import { Button } from './ui/button'
import { useConfirm } from './ui/confirm'
import { EmptyState } from './ui/empty-state'

type Props = {
  /** A new value clears the error, e.g. the path of the page. */
  resetKey?: string
  /** `retry` renders the children again, or reloads for a missing file. */
  fallback: (retry: () => void) => ReactNode
  /** Instead of the plain reload. */
  onReload?: () => void
  children: ReactNode
}

type State = { failure: { error: unknown } | null }

class ErrorBoundary extends Component<Props, State> {
  override state: State = { failure: null }

  static getDerivedStateFromError(error: unknown): State {
    return { failure: { error } }
  }

  override componentDidUpdate(before: Props, stateBefore: State) {
    // An error that arrives together with the new page belongs to that page.
    if (
      this.state.failure &&
      stateBefore.failure &&
      before.resetKey !== this.props.resetKey
    ) {
      this.setState({ failure: null })
    }
  }

  retry = () => {
    if (isMissingFile(this.state.failure?.error)) {
      ;(this.props.onReload ?? reloadPage)()
    } else {
      this.setState({ failure: null })
    }
  }

  override render() {
    return this.state.failure
      ? this.props.fallback(this.retry)
      : this.props.children
  }
}

/** Around the whole app: nothing else is left, so only a reload helps (R-73-05). */
export function AppBoundary({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <ErrorBoundary
      fallback={() => (
        <main className="min-h-dvh bg-background text-foreground sm:pt-[20vh]">
          <div role="alert">
            <EmptyState
              testId="app-error"
              title={t('state.appError')}
              body={t('state.appErrorHint')}
              action={<Button onClick={reloadPage}>{t('state.reload')}</Button>}
            />
          </div>
        </main>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}

/** Around the routed page: the header and the bottom bar stay (R-73-01). */
export function PageBoundary({
  path,
  children,
}: {
  path: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <ErrorBoundary
      resetKey={path}
      fallback={(retry) => (
        <div
          data-testid="page-error"
          className="mx-auto w-full max-w-xl p-4 sm:p-8"
        >
          <ErrorState message={t('state.pageError')} retry={retry} />
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}

/** Around one part of a page. The rest may hold a draft, so a reload asks first. */
export function PartBoundary({
  fallback,
  children,
}: Pick<Props, 'fallback' | 'children'>) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const reload = async () => {
    const ok =
      !hasUnsaved() ||
      (await confirm({
        title: t('confirm.discardTitle'),
        message: t('board.discard'),
        confirmLabel: t('confirm.discardAction'),
        danger: true,
      }))
    if (ok) reloadPage()
  }
  return (
    <ErrorBoundary fallback={fallback} onReload={() => void reload()}>
      {children}
    </ErrorBoundary>
  )
}
