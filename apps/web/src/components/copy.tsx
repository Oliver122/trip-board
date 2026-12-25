import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { copyText } from '../lib/copy-text'
import { cn } from '../lib/utils'
import { ErrorNotice } from './notice'

const copiedMs = 1500

type CopyState = 'idle' | 'copied' | 'failed'

/** Copy state for one button: "copied" resets after 1.5 s (R-55-02). */
export function useCopy(text: string) {
  const [state, setState] = useState<CopyState>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = useCallback(() => {
    window.clearTimeout(timer.current)
    void copyText(text).then((ok) => {
      setState(ok ? 'copied' : 'failed')
      if (ok) {
        timer.current = window.setTimeout(() => setState('idle'), copiedMs)
      }
    })
  }, [text])

  const dismiss = useCallback(() => setState('idle'), [])

  return { state, copy, dismiss }
}

/** Live region for "Copied"; it stays in the page so the change is announced. */
export function CopiedStatus({ message }: { message: string }) {
  return (
    <span role="status" className="sr-only">
      {message}
    </span>
  )
}

/** When copying is impossible: the text, selected, to copy by hand. */
export function CopyFailed({
  text,
  className,
  onLeave,
}: {
  text: string
  className?: string
  /** For a floating message: called when the field loses focus. */
  onLeave?: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // select() alone does not focus the field in every browser.
    ref.current?.focus()
    ref.current?.select()
  }, [text])
  return (
    <div className={cn('w-full space-y-2', className)}>
      <ErrorNotice>{t('ui.copyFailed')}</ErrorNotice>
      <input
        ref={ref}
        readOnly
        value={text}
        aria-label={t('ui.copyFailed')}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={onLeave}
        className="min-h-11 w-full rounded-[8px] border border-border bg-card px-3 text-base text-foreground"
      />
    </div>
  )
}
