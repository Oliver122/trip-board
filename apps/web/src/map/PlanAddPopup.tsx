import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../components/ui/button'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'
import { activeLocale } from '../i18n'
import { addTargetDay, type AddTarget } from '../plan/add-target'
import { formatDayLabel } from '../plan/plan-scene'

/**
 * The popup at a normal pin of the schedule map: adds the spot to the open
 * entry, or says why it cannot (R-64-01..R-64-06).
 */
export function PlanAddPopup({
  spotTitle,
  target,
  busy,
  onAdd,
  onClose,
}: {
  spotTitle: string
  target: AddTarget
  busy: boolean
  onAdd: () => void
  /** `restoreFocus`: Escape and the close button hand focus back to the pin. */
  onClose: (restoreFocus: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // R-64-06: focus moves in on open, Escape closes. The listener is on the
  // document and prevents the default, so the day focus (C-MAP-20) stays.
  useEffect(() => {
    // The marker joins the document after this effect first runs: retry a
    // few frames until the focus has landed.
    let frame = 0
    let tries = 0
    const focusIn = () => {
      const dialog = dialogRef.current
      const button = dialog?.querySelector<HTMLElement>(
        '[data-testid="plan-add-button"]',
      )
      ;(button ?? dialog)?.focus()
      if (dialog?.contains(document.activeElement)) return
      if (++tries < 30) frame = requestAnimationFrame(focusIn)
    }
    focusIn()
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      closeRef.current(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const day = addTargetDay(target)
  const dayText = day ? formatDayLabel(day, locale) : ''
  let body
  if (target.kind === 'add' || target.kind === 'move') {
    const label =
      target.kind === 'move'
        ? t('planMap.moveTo', { day: dayText })
        : day
          ? t('planMap.addToDay', { entry: target.entryTitle, day: dayText })
          : t('planMap.addTo', { entry: target.entryTitle })
    body = (
      <Button data-testid="plan-add-button" disabled={busy} onClick={onAdd}>
        {label}
      </Button>
    )
  } else if (target.kind === 'already') {
    body = (
      <p className="m-0 text-sm" data-testid="plan-add-hint">
        {t('planMap.alreadyIn', { entry: target.entryTitle })}
      </p>
    )
  } else {
    body = (
      <p className="m-0 text-sm" data-testid="plan-add-hint">
        {t(
          target.kind === 'noEntries'
            ? 'planMap.noEntriesHint'
            : 'planMap.openEntryHint',
        )}
      </p>
    )
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label={t('planMap.popupLabel', { spot: spotTitle })}
      tabIndex={-1}
      data-testid="plan-add-popup"
      className="relative flex w-64 max-w-[80vw] flex-col gap-2 rounded-card border border-border bg-card p-3 pr-11 text-foreground shadow-panel"
    >
      <button
        type="button"
        aria-label={t('planMap.closePopup')}
        data-testid="plan-add-close"
        className={cn(
          hoverClass.item,
          'absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-full border-0 bg-transparent p-0 text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
        )}
        onClick={() => onClose(true)}
      >
        <X aria-hidden="true" className="size-4" />
      </button>
      <p className="m-0 break-words font-semibold">{spotTitle}</p>
      {body}
    </div>
  )
}
