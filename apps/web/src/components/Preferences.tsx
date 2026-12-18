import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppLocale } from '../lib/locale'
import { cn } from '../lib/utils'
import { useTheme, type ThemeChoice } from '../theme'
import { useLocaleSwitcher } from '../use-locale'
import { Toast } from './Toast'
import { hoverClass } from './ui/hover'

const themeOrder: ThemeChoice[] = ['light', 'dark', 'system']

const themeLabel: Record<ThemeChoice, string> = {
  light: 'header.themeLight',
  dark: 'header.themeDark',
  system: 'header.themeSystem',
}

/** One choice out of a few, as a group of `aria-pressed` buttons (C-APP-40). */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex overflow-hidden rounded-[8px] border border-border"
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            className={cn(
              'min-h-11 min-w-11 cursor-pointer px-3 text-sm',
              selected
                ? 'bg-accent text-accent-foreground'
                : cn(hoverClass.tab, 'bg-card text-foreground'),
            )}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function LanguageSwitch() {
  const { t } = useTranslation()
  const { locale, setLocale } = useLocaleSwitcher()
  // A flag, not a string: the text is looked up again in the restored language.
  const [failed, setFailed] = useState(false)
  async function select(next: AppLocale) {
    setFailed(!(await setLocale(next)))
  }
  return (
    <>
      <SegmentedControl<AppLocale>
        label={t('header.language')}
        value={locale}
        options={[
          { value: 'en', label: t('header.localeEn') },
          { value: 'de', label: t('header.localeDe') },
        ]}
        onChange={(next) => void select(next)}
      />
      {failed ? (
        <Toast
          toast={{ message: t('header.localeError'), kind: 'error' }}
          onClose={() => setFailed(false)}
        />
      ) : null}
    </>
  )
}

export function ThemeSwitch() {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()
  return (
    <SegmentedControl<ThemeChoice>
      label={t('header.theme')}
      value={theme}
      options={themeOrder.map((choice) => ({
        value: choice,
        label: t(themeLabel[choice]),
      }))}
      onChange={setTheme}
    />
  )
}
