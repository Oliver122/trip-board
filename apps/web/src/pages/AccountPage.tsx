import {
  meResponseSchema,
  type MeResponse,
  type Quota,
  type QuotaRequest,
} from '@tripboard/shared'
import {
  Bell,
  HardDrive,
  Map as MapIcon,
  MapPinned,
  Palette,
  User,
} from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import {
  bytesFromMb,
  createQuotaRequest,
  listMyQuotaRequests,
} from '../admin/client'
import { requestJson } from '../api/http'
import {
  LanguageSwitch,
  SegmentedControl,
  ThemeSwitch,
} from '../components/Preferences'
import { ErrorNotice } from '../components/notice'
import { Toast, type ToastMessage } from '../components/Toast'
import { useLogout } from '../components/use-logout'
import { UserAvatar } from '../components/UserAvatar'
import { Button } from '../components/ui/button'
import { hoverClass } from '../components/ui/hover'
import { SettingsCard, SettingsRow } from '../components/ui/settings-card'
import { Switch } from '../components/ui/switch'
import { getQuota } from '../images/client'
import { megabytes } from '../images/format'
import { useDataSaver, type DataSaverSetting } from '../lib/data-saver'
import { phoneQuery, useMediaQuery } from '../lib/media'
import { cn } from '../lib/utils'
import { useListFollowsMap } from '../list-follows-map'
import { GoogleMapsSection } from '../share/GoogleMapsSection'
import { Dialog } from '../spots/Dialog'
import { useSession } from '../session'

export function AccountPage() {
  const { t } = useTranslation()
  const phone = useMediaQuery(phoneQuery)
  const { user } = useSession()
  const { hash, key } = useLocation()
  const { setting: dataSaver, setSetting: setDataSaver } = useDataSaver()
  const { enabled: listFollowsMap, setEnabled: setListFollowsMap } =
    useListFollowsMap()
  const signedIn = user !== null

  // A link such as the Low data badge's lands on its row (R-62-04).
  useEffect(() => {
    if (!signedIn || !hash) return
    document.getElementById(hash.slice(1))?.scrollIntoView?.()
  }, [signedIn, hash, key])

  if (!user) return null

  const cards = [
    { id: 'profile', title: t('account.cards.profile') },
    { id: 'appearance', title: t('account.cards.appearance') },
    { id: 'map-data', title: t('account.cards.mapData') },
    { id: 'discord-notifications', title: t('account.notifications.title') },
    { id: 'storage', title: t('account.storage') },
    ...(phone
      ? []
      : [{ id: 'google-maps', title: t('account.cards.googleMaps') }]),
  ]

  return (
    // The app shell does not scroll, so the page does; the wrapper inside grows
    // with its content, which keeps the sticky nav in view to the end.
    <main className="min-h-0 w-full flex-1 overflow-y-auto">
      <div className="px-4 py-8 md:px-8 lg:flex lg:justify-center lg:gap-8">
        <SectionNav cards={cards} />
        <div className="mx-auto w-full min-w-0 max-w-[720px] space-y-6 lg:mx-0">
          <h1 className="text-xl font-semibold">{t('account.title')}</h1>
          <ProfileCard />
          <SettingsCard
            id="appearance"
            icon={Palette}
            title={t('account.cards.appearance')}
            description={t('account.cards.appearanceHint')}
          >
            <SettingsRow
              label={t('account.cards.language')}
              hint={t('account.cards.languageHint')}
            >
              <LanguageSwitch />
            </SettingsRow>
            <SettingsRow
              label={t('account.cards.theme')}
              hint={t('account.cards.themeHint')}
            >
              <ThemeSwitch />
            </SettingsRow>
          </SettingsCard>
          <SettingsCard
            id="map-data"
            icon={MapIcon}
            title={t('account.cards.mapData')}
            description={t('account.cards.mapDataHint')}
          >
            <SettingsRow
              id="data-saver"
              testId="data-saver-setting"
              label={t('lowData.settingTitle')}
              hint={t('lowData.settingHint')}
            >
              <SegmentedControl<DataSaverSetting>
                label={t('lowData.settingTitle')}
                value={dataSaver}
                options={[
                  { value: 'auto', label: t('lowData.auto') },
                  { value: 'on', label: t('lowData.on') },
                  { value: 'off', label: t('lowData.off') },
                ]}
                onChange={setDataSaver}
              />
            </SettingsRow>
            {/* The Switch is its own row: its label toggles it (C-APP-40). */}
            <SettingsRow
              className="block sm:block"
              label={
                <Switch
                  checked={listFollowsMap}
                  onChange={setListFollowsMap}
                  testId="list-follows-map"
                  // Below 640 px the switch wraps under the label (R-62-04).
                  className="max-sm:flex-col max-sm:items-start max-sm:gap-2"
                >
                  <span className="block">{t('account.listFollowsMap')}</span>
                  <span className="mt-0.5 block font-normal text-muted">
                    {t('account.cards.listFollowsMapHint')}
                  </span>
                </Switch>
              }
            />
            <CompressPhotosRow />
          </SettingsCard>
          <DiscordNotifications />
          <StorageCard />
          {phone ? null : (
            <SettingsCard
              id="google-maps"
              icon={MapPinned}
              title={t('account.cards.googleMaps')}
              description={t('share.account.title')}
            >
              <GoogleMapsSection />
            </SettingsCard>
          )}
        </div>
      </div>
    </main>
  )
}

/** Links to every card shown, from 1024 px (R-62-05). */
function SectionNav({ cards }: { cards: { id: string; title: string }[] }) {
  const { t } = useTranslation()

  function jump(event: MouseEvent, id: string) {
    event.preventDefault()
    window.history.replaceState(window.history.state, '', `#${id}`)
    document.getElementById(id)?.scrollIntoView?.()
    document.getElementById(`${id}-title`)?.focus({ preventScroll: true })
  }

  return (
    <nav
      aria-label={t('account.cards.nav')}
      data-testid="settings-nav"
      className="hidden w-48 shrink-0 self-start lg:sticky lg:top-4 lg:block"
    >
      <ul>
        {cards.map((card) => (
          <li key={card.id}>
            <a
              href={`#${card.id}`}
              onClick={(event) => jump(event, card.id)}
              className={cn(
                hoverClass.link,
                'flex min-h-11 items-center text-sm',
              )}
            >
              {card.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Who is signed in, with the avatar menu's Log out (R-62-03, C-APP-05). */
function ProfileCard() {
  const { t } = useTranslation()
  const { user } = useSession()
  const { logout, toast, closeToast } = useLogout()

  if (!user) return null

  return (
    <>
      <SettingsCard
        id="profile"
        testId="profile-card"
        icon={User}
        title={t('account.cards.profile')}
        description={t('account.cards.profileHint')}
      >
        <SettingsRow
          label={
            <span className="flex items-center gap-3">
              <UserAvatar user={user} size={40} />
              <span className="min-w-0 break-words">
                <span className="block">
                  {user.displayName ?? user.username}
                </span>
                <span className="block font-normal text-muted">
                  {t('account.cards.username', { username: user.username })}
                </span>
              </span>
            </span>
          }
        >
          <Button variant="outline" onClick={() => void logout()}>
            {t('header.logout')}
          </Button>
        </SettingsRow>
      </SettingsCard>
      {toast ? <Toast toast={toast} onClose={closeToast} /> : null}
    </>
  )
}

/** Storage usage and quota requests; only this card waits for them (R-62-06). */
function StorageCard() {
  const { t } = useTranslation()
  const [quota, setQuota] = useState<Quota | null>(null)
  const [requests, setRequests] = useState<QuotaRequest[]>([])
  const [requestOpen, setRequestOpen] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      getQuota(controller.signal),
      listMyQuotaRequests(controller.signal),
    ])
      .then(([next, page]) => {
        if (controller.signal.aborted) return
        setQuota(next)
        setRequests(page.requests)
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [attempt])

  const pending = requests.some((item) => item.status === 'pending')

  return (
    <SettingsCard
      id="storage"
      icon={HardDrive}
      title={t('account.storage')}
      description={t('account.cards.storageHint')}
    >
      {status === 'loading' ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t('state.loading')}
          data-testid="storage-skeleton"
          className="space-y-3 px-4 py-4"
        >
          <div aria-hidden="true" className="h-2 rounded-full bg-border" />
          <div aria-hidden="true" className="h-4 w-2/3 rounded bg-border" />
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="space-y-3 px-4 py-3">
          <ErrorNotice>{t('account.quotaError')}</ErrorNotice>
          <Button
            variant="outline"
            onClick={() => {
              setStatus('loading')
              setAttempt((value) => value + 1)
            }}
          >
            {t('state.retry')}
          </Button>
        </div>
      ) : null}
      {status === 'ready' && quota ? (
        <>
          <SettingsRow
            className="items-stretch sm:flex-col sm:items-stretch"
            label={
              <div className="space-y-2">
                <progress
                  aria-label={t('account.storage')}
                  value={quota.usedBytes}
                  max={Math.max(quota.maxBytes, 1)}
                  className="sr-only"
                />
                {/* The look of the meter (R-42-29); the progress above carries its value. */}
                <div
                  aria-hidden="true"
                  data-testid="storage-meter"
                  className="h-2 w-full overflow-hidden rounded-full bg-border"
                >
                  <div
                    data-testid="storage-meter-fill"
                    className="h-full rounded-full bg-accent"
                    style={{
                      width: `${Math.min(100, (quota.usedBytes / Math.max(quota.maxBytes, 1)) * 100)}%`,
                    }}
                  />
                </div>
                <p data-testid="account-quota">
                  {t('account.quota', {
                    used: quota.usedImages,
                    max: quota.maxImages,
                    usedMb: megabytes(quota.usedBytes),
                    maxMb: megabytes(quota.maxBytes),
                  })}
                </p>
              </div>
            }
          />
          <SettingsRow
            // With no request yet the button stands alone: no gap above it.
            className={requests.length === 0 ? 'gap-0' : undefined}
            label={
              <>
                <RequestStatus requests={requests} />
                {pending ? <p>{t('account.requestPending')}</p> : null}
              </>
            }
          >
            {pending ? undefined : (
              <Button variant="outline" onClick={() => setRequestOpen(true)}>
                {t('account.requestMore')}
              </Button>
            )}
          </SettingsRow>
        </>
      ) : null}
      {requestOpen ? (
        <RequestDialog
          onClose={() => setRequestOpen(false)}
          onCreated={(created) => {
            setRequests((current) => [created, ...current])
            setRequestOpen(false)
          }}
        />
      ) : null}
    </SettingsCard>
  )
}

/** R-67-20: the account's *Compress photos*; saves at once. */
function CompressPhotosRow() {
  const { t } = useTranslation()
  const { user, setUser } = useSession()
  // The value shown while its save runs; dropping it reverts to the stored one.
  const [pending, setPending] = useState<boolean | null>(null)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const latest = useRef<MeResponse | null>(user)
  latest.current = user

  if (!user) return null

  async function save(value: boolean) {
    if (pending !== null) return
    setPending(value)
    setToast(null)
    try {
      const saved = await requestJson('/api/me', meResponseSchema, {
        method: 'PATCH',
        body: JSON.stringify({ compressPhotos: value }),
      })
      // Only this flag: a reply may be older than another switch's save.
      if (latest.current) {
        setUser({ ...latest.current, compressPhotos: saved.compressPhotos })
      }
    } catch {
      setToast({ kind: 'error', message: t('compress.saveFailed') })
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      {/* The Switch is its own row: its label toggles it (C-APP-40). */}
      <SettingsRow
        className="block sm:block"
        label={
          <Switch
            checked={pending ?? user.compressPhotos}
            onChange={(value) => void save(value)}
            testId="compress-photos-setting"
            // Below 640 px the switch wraps under the label (R-62-04).
            className="max-sm:flex-col max-sm:items-start max-sm:gap-2"
          >
            <span className="block">{t('compress.label')}</span>
            <span className="mt-0.5 block font-normal text-muted">
              {t('compress.hint')}
            </span>
          </Switch>
        }
      />
      {toast ? <Toast toast={toast} onClose={() => setToast(null)} /> : null}
    </>
  )
}

type NotificationKey = 'notifyMessages' | 'notifyMentions'

/** R-60-03: the two Discord switches. Each saves on its own and at once. */
function DiscordNotifications() {
  const { t } = useTranslation()
  const { user, setUser } = useSession()
  // The value shown while its save runs; dropping it reverts to the stored one.
  const [pending, setPending] = useState<
    Partial<Record<NotificationKey, boolean>>
  >({})
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const latest = useRef<MeResponse | null>(user)
  latest.current = user

  if (!user) return null
  const available = user.discordNotificationsAvailable

  async function save(key: NotificationKey, value: boolean) {
    if (pending[key] !== undefined) return
    setPending((current) => ({ ...current, [key]: value }))
    setToast(null)
    try {
      const saved = await requestJson('/api/me', meResponseSchema, {
        method: 'PATCH',
        body: JSON.stringify({ [key]: value }),
      })
      // Only this flag: a reply may be older than the other switch's save.
      if (latest.current) {
        latest.current = { ...latest.current, [key]: saved[key] }
        setUser(latest.current)
      }
    } catch {
      setToast({
        kind: 'error',
        message: t('account.notifications.saveError'),
      })
    } finally {
      setPending((current) => {
        const rest = { ...current }
        delete rest[key]
        return rest
      })
    }
  }

  const rows = [
    {
      key: 'notifyMessages',
      testId: 'notify-messages',
      label: t('account.notifications.messages'),
      hint: t('account.notifications.messagesHint'),
    },
    {
      key: 'notifyMentions',
      testId: 'notify-mentions',
      label: t('account.notifications.mentions'),
      hint: t('account.notifications.mentionsHint', {
        username: user.username,
      }),
    },
  ] as const

  return (
    <>
      <SettingsCard
        id="discord-notifications"
        testId="discord-notifications"
        icon={Bell}
        title={t('account.notifications.title')}
        description={t('account.cards.discordHint')}
      >
        {rows.map((row) => (
          // The Switch is its own row: its label toggles it (C-APP-40).
          <SettingsRow
            key={row.key}
            className="block sm:block"
            label={
              <Switch
                checked={pending[row.key] ?? user[row.key]}
                onChange={(value) => void save(row.key, value)}
                disabled={!available}
                dimLabel={false}
                testId={row.testId}
                // Below 640 px the switch wraps under the label (R-62-04).
                className="max-sm:flex-col max-sm:items-start max-sm:gap-2"
              >
                <span className="block">{row.label}</span>
                <span className="mt-0.5 block font-normal text-muted">
                  {row.hint}
                </span>
              </Switch>
            }
          />
        ))}
        <SettingsRow
          label={
            <span className="font-normal text-muted">
              {available
                ? t('account.notifications.help')
                : t('account.notifications.unavailable')}
            </span>
          }
        />
      </SettingsCard>
      {toast ? <Toast toast={toast} onClose={() => setToast(null)} /> : null}
    </>
  )
}

function RequestStatus({ requests }: { requests: QuotaRequest[] }) {
  const { t } = useTranslation()
  const latest = requests.find((request) => request.status !== 'pending')
  if (!latest || latest.status === 'pending') return null
  if (latest.status === 'rejected') {
    return (
      <div>
        <p>{t('account.requestRejected')}</p>
        {latest.decisionNote ? (
          <p>{t('account.requestNote', { note: latest.decisionNote })}</p>
        ) : null}
      </div>
    )
  }
  return (
    <div>
      <p>{t('account.requestApproved', { change: changeLabel(t, latest) })}</p>
      {latest.decisionNote ? (
        <p>{t('account.requestNote', { note: latest.decisionNote })}</p>
      ) : null}
    </div>
  )
}

function RequestDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (request: QuotaRequest) => void
}) {
  const { t } = useTranslation()
  const [images, setImages] = useState('')
  const [storage, setStorage] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <Dialog
      title={t('account.requestTitle')}
      closeLabel={t('trips.cancel')}
      onClose={onClose}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          const body: { images?: number; bytes?: number; message?: string } = {}
          if (images.trim()) body.images = Number(images)
          if (storage.trim()) body.bytes = bytesFromMb(Number(storage))
          if (message.trim()) body.message = message.trim()
          if (!body.images && !body.bytes) {
            setError(t('account.requestInvalid'))
            return
          }
          setError(null)
          void createQuotaRequest(body)
            .then(onCreated)
            .catch((reason: unknown) => {
              const code = reason instanceof Error ? reason.message : 'save'
              setError(
                code === 'invalid'
                  ? t('account.requestInvalid')
                  : t('account.requestError'),
              )
            })
        }}
      >
        <label className="block">
          {t('account.requestImages')}
          <input
            type="number"
            min={1}
            value={images}
            onChange={(event) => setImages(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-[8px] border border-border bg-card px-3"
          />
        </label>
        <label className="block">
          {t('account.requestBytes')}
          <input
            type="number"
            min={1}
            value={storage}
            onChange={(event) => setStorage(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-[8px] border border-border bg-card px-3"
          />
        </label>
        <label className="block">
          {t('account.requestMessage')}
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="mt-1 min-h-24 w-full rounded-[8px] border border-border bg-card px-3 py-2"
          />
        </label>
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        <Button type="submit">{t('account.requestSubmit')}</Button>
      </form>
    </Dialog>
  )
}

function changeLabel(
  t: (key: string, options?: Record<string, unknown>) => string,
  request: QuotaRequest,
) {
  const parts: string[] = []
  if (request.requestedImages) {
    parts.push(t('account.plusImages', { count: request.requestedImages }))
  }
  if (request.requestedBytes) {
    parts.push(
      t('account.plusMb', { count: megabytes(request.requestedBytes) }),
    )
  }
  return parts.join(', ')
}
