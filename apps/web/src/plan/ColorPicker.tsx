import { dayColorCount, type PlanDraft } from '@tripboard/shared'
import { Check, Sparkles } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'

type Choice = PlanDraft['color']

/**
 * The *Colour* radio group of the entry dialog (R-64-08): Automatic, then the
 * 8 day colours. Native radios give the arrow keys; each hit area is 44 × 44.
 */
export function ColorPicker({
  value,
  onChange,
}: {
  value: Choice
  onChange: (value: Choice) => void
}) {
  const { t } = useTranslation()
  const labelId = useId()
  const name = useId()
  const choices: Choice[] = [
    null,
    ...Array.from({ length: dayColorCount }, (_, i) => i + 1),
  ] as Choice[]
  return (
    <div className="space-y-1">
      <div id={labelId}>{t('schedule.color')}</div>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="flex flex-wrap gap-1"
      >
        {choices.map((choice) => {
          const label =
            choice == null
              ? t('schedule.colorAuto')
              : t(`schedule.colorNames.${choice}`)
          return (
            <label
              key={choice ?? 'auto'}
              title={label}
              className={cn(
                'relative inline-flex size-11 cursor-pointer items-center justify-center rounded-[8px]',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foreground',
              )}
            >
              <input
                type="radio"
                name={name}
                data-testid={`entry-color-${choice ?? 'auto'}`}
                aria-label={label}
                checked={value === choice}
                onChange={() => onChange(choice)}
                className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
              />
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-8 items-center justify-center rounded-full border text-white',
                  choice == null
                    ? 'border-dashed border-foreground bg-card text-foreground'
                    : 'border-transparent',
                  value === choice && 'ring-2 ring-foreground ring-offset-2',
                )}
                style={
                  choice == null
                    ? undefined
                    : { background: `var(--day-${choice})` }
                }
              >
                {value === choice ? (
                  <Check className="size-4" />
                ) : choice == null ? (
                  <Sparkles className="size-4" />
                ) : null}
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}
