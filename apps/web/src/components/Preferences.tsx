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
      <div
        role="group"
        aria-label={t('header.language')}
        className="inline-flex overflow-hidden rounded-[8px] border border-border"
      >
        <LocaleButton
          locale="en"
          current={locale}
          label={t('header.localeEn')}
          onSelect={select}
        />
        <LocaleButton
          locale="de"
          current={locale}
          label={t('header.localeDe')}
          onSelect={select}
        />
      </div>
      {failed ? (
        <Toast
          toast={{ message: t('header.localeError'), kind: 'error' }}
          onClose={() => setFailed(false)}
        />
      ) : null}
    </>
  )
}

function LocaleButton({
  locale,
  current,
  label,
  onSelect,
}: {
  locale: AppLocale
  current: AppLocale
  label: string
  onSelect: (locale: AppLocale) => void
}) {
  const selected = locale === current
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        'min-h-11 min-w-11 cursor-pointer px-3 text-sm',
        selected
          ? 'bg-accent text-accent-foreground'
          : cn(hoverClass.tab, 'bg-card text-foreground'),
      )}
      onClick={() => {
        void onSelect(locale)
      }}
    >
      {label}
    </button>
  )
}

export function ThemeSwitch() {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()
  return (
    <div
      role="group"
      aria-label={t('header.theme')}
      className="inline-flex overflow-hidden rounded-[8px] border border-border"
    >
      {themeOrder.map((choice) => {
        const selected = theme === choice
        return (
          <button
            key={choice}
            type="button"
            aria-pressed={selected}
            className={cn(
              'min-h-11 min-w-11 cursor-pointer px-3 text-sm',
              selected
                ? 'bg-accent text-accent-foreground'
                : cn(hoverClass.tab, 'bg-card text-foreground'),
            )}
            onClick={() => setTheme(choice)}
          >
            {t(themeLabel[choice])}
          </button>
        )
      })}
    </div>
  )
}
