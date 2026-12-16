import { meResponseSchema, type PatchMeBody } from '@tripboard/shared'
import { useTranslation } from 'react-i18next'
import { requestJson } from './api/http'
import { activeLocale, chooseLocale } from './i18n'
import type { AppLocale } from './lib/locale'
import { useSession } from './session'

export function useLocaleSwitcher() {
  const { i18n } = useTranslation()
  const session = useSession()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)

  async function setLocale(next: AppLocale) {
    const previous = session.user?.locale ?? locale
    await chooseLocale(next)
    if (session.status !== 'ready' || !session.user) return
    const body: PatchMeBody = { locale: next }
    try {
      const user = await requestJson('/api/me', meResponseSchema, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      session.setUser(user)
    } catch {
      // A failed save, a lost connection or an unreadable reply all revert (R-53-02).
      await chooseLocale(previous)
    }
  }

  return { locale, setLocale }
}
