import type { LucideIcon } from 'lucide-react'
import { forwardRef, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * A titled group of settings on the account page (R-62-03): a `section`
 * labelled by its `h2`, an 18 px icon before the title, one muted line saying
 * what the card is for, then its rows separated by a 1 px line.
 */
export const SettingsCard = forwardRef<
  HTMLHeadingElement,
  {
    /** The section's id, the target of the section links (R-62-05). */
    id: string
    icon: LucideIcon
    title: string
    description: string
    children: ReactNode
    testId?: string
    className?: string
  }
>(function SettingsCard(
  { id, icon: Icon, title, description, children, testId, className },
  headingRef,
) {
  const headingId = `${id}-title`
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-testid={testId}
      className={cn(
        'scroll-mt-4 rounded-[10px] border border-border bg-card',
        className,
      )}
    >
      <div className="px-4 pb-3 pt-4">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={-1}
          className="flex items-center gap-2 text-base font-semibold focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          <Icon aria-hidden="true" className="size-[18px] shrink-0" />
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted">{description}</p>
      </div>
      <div className="divide-y divide-border border-t border-border">
        {children}
      </div>
    </section>
  )
})

/**
 * One setting (R-62-04): label and an optional one-line hint on the left, the
 * control on the right, at least 56 px high. Below 640 px the control wraps
 * under the label, left-aligned.
 */
export function SettingsRow({
  label,
  hint,
  children,
  id,
  testId,
  className,
}: {
  label: ReactNode
  hint?: ReactNode
  /** The control; omit for a row that only shows content in `label`/`hint`. */
  children?: ReactNode
  id?: string
  testId?: string
  className?: string
}) {
  return (
    <div
      id={id}
      data-testid={testId}
      data-settings-row=""
      className={cn(
        'flex min-h-14 scroll-mt-4 flex-col items-start gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4',
        className,
      )}
    >
      <div className="min-w-0 text-sm">
        <div className="font-medium">{label}</div>
        {hint ? <p className="mt-0.5 text-muted">{hint}</p> : null}
      </div>
      {children !== undefined ? (
        <div className="max-w-full shrink-0">{children}</div>
      ) : null}
    </div>
  )
}
