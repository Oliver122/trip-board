import { LocateFixed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Toast, type ToastMessage } from '../components/Toast'
import { Button } from '../components/ui/button'
import { locate } from './locate'

/** *Locate me* with its own error toast, so every page that shows the map gets it (R-55-04). */
export function LocateButton({
  onPosition,
}: {
  onPosition: (position: { lng: number; lat: number }) => void
}) {
  const { t } = useTranslation()
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  return (
    <>
      <Button
        variant="outline"
        className="size-11 px-0"
        aria-label={t('board.locate')}
        onClick={() => {
          void locate({
            isSecureContext: window.isSecureContext,
            geolocation: navigator.geolocation,
          }).then((outcome) => {
            if (!alive.current) return
            if (outcome.kind === 'error') {
              setToast({ message: t(outcome.key), kind: 'error' })
              return
            }
            onPosition({ lng: outcome.lng, lat: outcome.lat })
          })
        }}
      >
        <LocateFixed aria-hidden="true" className="size-4" />
      </Button>
      {toast ? <Toast toast={toast} onClose={() => setToast(null)} /> : null}
    </>
  )
}
