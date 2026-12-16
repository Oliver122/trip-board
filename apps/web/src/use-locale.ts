import { meResponseSchema } from '@tripboard/shared'
import { useTranslation } from 'react-i18next'
import { activeLocale, chooseLocale } from './i18n'
import type { AppLocale } from './lib/locale'
import { useSession } from './session'

export function useLocaleSwitcher() {
  const { i18n } = useTranslation()
  const session = useSession()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)

  /** Resolves to false when saving failed and the previous language was restored. */
  async function setLocale(next: AppLocale): Promise<boolean> {
    const previous = session.user?.locale ?? locale
    await chooseLocale(next)
    if (session.status !== 'ready' || !session.user) return true
    try {
      const response = await fetch('/api/me', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: next }),
      })
      if (!response.ok) throw new Error(`http_${response.status}`)
      const user = meResponseSchema.parse(await response.json())
      session.setUser(user)
      return true
    } catch {
      await chooseLocale(previous)
      return false
    }
  }

  return { locale, setLocale }
}
