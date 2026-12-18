import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronLeft, MapPin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/utils'
import { DevLoginBadge } from '../dev-login'
import { useSession } from '../session'
import { Toast } from './Toast'
import { DataSaverBadge, DataSaverMenuItem } from './DataSaver'
import { hoverClass } from './ui/hover'
import { Menu, MenuItem, MenuLink } from './ui/menu'
import { useLogout } from './use-logout'
import { UserAvatar } from './UserAvatar'

export function Header({
  tabs,
  news,
  members,
  phone,
}: {
  tabs?: ReactNode
  news?: ReactNode
  members?: ReactNode
  /** Below 640 px: one 48 px row with back link, trip name and avatar menu (R-38-03). */
  phone?: { tripName: string | null } | null
}) {
  const { t } = useTranslation()
  const { user } = useSession()

  if (phone) {
    return (
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border bg-background px-2">
        <Link
          to="/trips"
          aria-label={t('phone.back')}
          className={cn(
            hoverClass.link,
            'inline-flex size-11 shrink-0 items-center justify-center',
          )}
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Link>
        <span
          data-testid="trip-name"
          title={phone.tripName ?? undefined}
          className="min-w-0 flex-1 truncate font-semibold"
        >
          {phone.tripName}
        </span>
        <DataSaverBadge />
        {user ? <AvatarMenu /> : null}
      </header>
    )
  }

  return (
    <header className="flex h-14 items-center gap-x-4 border-b border-border bg-background px-4 md:px-8">
      <Link
        to="/trips"
        className={cn(
          hoverClass.link,
          'inline-flex min-h-11 items-center gap-2 font-semibold',
        )}
      >
        <MapPin aria-hidden="true" className="size-4" />
        {t('appName')}
      </Link>
      <div data-slot="tabs">{tabs}</div>
      <div className="ml-auto flex items-center gap-2">
        {news}
        <div data-slot="members">{members}</div>
        <DevLoginBadge />
        <DataSaverBadge />
        {user ? <AvatarMenu /> : null}
      </div>
    </header>
  )
}

function AvatarMenu() {
  const { t } = useTranslation()
  const { user } = useSession()
  // Outside the menu: its content unmounts when an item is selected.
  const { logout, toast, closeToast } = useLogout()

  if (!user) return null

  return (
    <>
      <Menu
        label={t('header.account')}
        triggerLabel={`${t('header.account')}: ${user.username}`}
        triggerClassName="rounded-full px-1"
        trigger={
          <>
            <UserAvatar user={user} size={28} />
            <span data-testid="username" className="max-lg:sr-only">
              {user.username}
            </span>
          </>
        }
      >
        <MenuLink to="/account">{t('account.title')}</MenuLink>
        <DataSaverMenuItem />
        {user.appRole === 'admin' ? (
          <MenuLink to="/admin">{t('header.admin')}</MenuLink>
        ) : null}
        <MenuItem onSelect={() => void logout()}>{t('header.logout')}</MenuItem>
      </Menu>
      {toast ? <Toast toast={toast} onClose={closeToast} /> : null}
    </>
  )
}
