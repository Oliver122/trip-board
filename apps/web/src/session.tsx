import { meResponseSchema, type MeResponse } from '@tripboard/shared'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { isAuth, isUnreachable, requestJson } from './api/http'
import { clearDrafts } from './comments/drafts'
import { syncLocale } from './i18n'
import { browserLanguages, detectLocale } from './lib/locale'
import { forgetAll, savedUser, saveUser } from './offline/saved'
import { useReconnect } from './offline/use-reconnect'

type SessionState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  /** `offline`: the user saved on this device, the server did not answer (R-84-03). */
  | { status: 'ready'; user: MeResponse; offline?: boolean }
  | { status: 'error'; user: null }

type SessionContextValue = SessionState & {
  offline?: boolean
  reload: () => void
  setUser: (user: MeResponse) => void
}

const SessionContext = createContext<SessionContextValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({
    status: 'loading',
    user: null,
  })
  const [attempt, setAttempt] = useState(0)

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const user = await requestJson('/api/me', meResponseSchema, { signal })
      void saveUser(user)
      await syncLocale(user.locale)
      if (!signal.aborted) setState({ status: 'ready', user })
    } catch (error) {
      if (signal.aborted) return
      if (isAuth(error)) {
        clearDrafts()
        void forgetAll()
        await syncLocale(detectLocale(undefined, browserLanguages()))
        if (!signal.aborted) setState({ status: 'anonymous', user: null })
        return
      }
      const saved = isUnreachable(error) ? await savedUser() : null
      if (saved) await syncLocale(saved.locale)
      if (signal.aborted) return
      setState((current) => {
        // A failed retry leaves the saved data on screen.
        if (current.status === 'ready' && current.offline) return current
        return saved
          ? { status: 'ready', user: saved, offline: true }
          : { status: 'error', user: null }
      })
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [attempt, load])

  useReconnect(state.status === 'ready' && state.offline === true, load)

  const reload = useCallback(() => {
    setState({ status: 'loading', user: null })
    setAttempt((value) => value + 1)
  }, [])

  const setUser = useCallback((user: MeResponse) => {
    void saveUser(user)
    setState({ status: 'ready', user })
  }, [])

  return (
    <SessionContext.Provider value={{ ...state, reload, setUser }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const value = useContext(SessionContext)
  if (!value) throw new Error('SessionProvider is missing')
  return value
}
