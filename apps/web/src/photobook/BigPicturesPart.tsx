import { lazy, Suspense, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { PartBoundary } from '../components/ErrorBoundary'
import { ErrorState } from '../components/states'

const BigPictures = lazy(() =>
  import('./BigPictures').then((mod) => ({ default: mod.BigPictures })),
)

/** The mode's own file; without it the map and the toolbar stay (R-57-15). */
export function BigPicturesPart(props: ComponentProps<typeof BigPictures>) {
  const { t } = useTranslation()
  return (
    <PartBoundary
      fallback={(retry) => (
        <div
          data-testid="pictures-error"
          className="absolute inset-x-4 top-4 z-10 mx-auto max-w-md rounded-card border border-border bg-card p-4 shadow-panel"
        >
          <ErrorState message={t('photobook.pictures.error')} retry={retry} />
        </div>
      )}
    >
      <Suspense fallback={null}>
        <BigPictures {...props} />
      </Suspense>
    </PartBoundary>
  )
}
