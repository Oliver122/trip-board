import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isAuth, request } from '../api/http'
import { clearDrafts } from '../comments/drafts'
import { forgetAll } from '../offline/saved'
import type { ToastMessage } from './Toast'

/**
 * *Log out* (C-APP-05), for the avatar menu and the account page: back to
 * `/login`, or a toast to render when the request fails and the person stays
 * signed in.
 */
export function useLogout() {
  const { t } = useTranslation()
  const [toast, setToast] = useState<ToastMessage | null>(null)

  async function logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' })
    } catch (error) {
      // An expired session is already logged out.
      if (!isAuth(error)) {
        setToast({ message: t('header.logoutError'), kind: 'error' })
        return
      }
    }
    clearDrafts()
    await forgetAll()
    window.location.assign('/login')
  }

  return { logout, toast, closeToast: () => setToast(null) }
}
