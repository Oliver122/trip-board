import type {
  InviteRole,
  Member,
  MemberRole,
  TripInvite,
  TripRole,
} from '@tripboard/shared'
import { Copy, Ellipsis, Trash2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { CopiedStatus, CopyFailed, useCopy } from '../components/copy'
import { PartBoundary } from '../components/ErrorBoundary'
import { ErrorNotice } from '../components/notice'
import { ErrorState, LoadingState } from '../components/states'
import { Button } from '../components/ui/button'
import { Menu, MenuItem } from '../components/ui/menu'
import { Select } from '../components/ui/select'
import { useDataSaver } from '../lib/data-saver'
import { onMembersRefresh, reportRefetchFailed } from '../live/bus'
import { useSession } from '../session'
import { isAuth } from '../api/http'
import { getTrip } from '../trips/client'
import { DialogFrame } from '../trips/CreateTripDialog'
import { roleName } from '../trips/TripCard'
import {
  createInvite,
  daysUntil,
  inviteUrl,
  leaveTrip,
  listInvites,
  listMembers,
  removeMember,
  revokeInvite,
  transferOwnership,
  updateMemberRole,
} from './client'
import { ReadOnlyLinkFrame } from './ReadOnlyLinkFrame'

// Only the owner sees it, so it is not part of the first load (C-OPS-17).
const ReadOnlyLinkSection = lazy(() =>
  import('./ReadOnlyLinkSection').then((m) => ({
    default: m.ReadOnlyLinkSection,
  })),
)

export function MembersDialog({
  tripId,
  onClose,
}: {
  tripId: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { reload } = useSession()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [role, setRole] = useState<TripRole | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<TripInvite[]>([])
  const [inviteRole, setInviteRole] = useState<InviteRole>('visitor')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<
    | { kind: 'transfer'; userId: string; name: string }
    | { kind: 'remove'; userId: string; name: string }
    | { kind: 'leave' }
    | null
  >(null)
  const [attempt, setAttempt] = useState(0)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // A live refetch keeps the dialog as it is, also an open confirmation.
  const loaded = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    if (!loaded.current) {
      setStatus('loading')
      setError('')
    }
    void (async () => {
      try {
        const trip = await getTrip(tripId, controller.signal)
        const nextRole = trip.role
        const nextMembers = await listMembers(tripId, controller.signal)
        const nextInvites =
          nextRole === 'owner'
            ? await listInvites(tripId, controller.signal)
            : []
        if (controller.signal.aborted) return
        setRole(nextRole)
        setMembers(nextMembers)
        setInvites(nextInvites)
        loaded.current = true
        setStatus('ready')
      } catch (caught) {
        if (controller.signal.aborted) return
        if (isAuth(caught)) {
          reload()
          onCloseRef.current()
          return
        }
        if (loaded.current) reportRefetchFailed(caught)
        else setStatus('error')
      }
    })()
    return () => controller.abort()
  }, [attempt, reload, tripId])

  useEffect(() => onMembersRefresh(() => setAttempt((value) => value + 1)), [])

  // An old message must not carry over into or out of a confirmation.
  function openConfirm(next: NonNullable<typeof confirm>) {
    setError('')
    setConfirm(next)
  }

  function cancelConfirm() {
    setError('')
    setConfirm(null)
  }

  async function run(
    action: () => Promise<void>,
    errorKey:
      | 'members.saveError'
      | 'invite.createError'
      | 'invite.revokeError' = 'members.saveError',
  ) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (caught) {
      if (isAuth(caught)) {
        reload()
        onClose()
        return
      }
      setError(t(errorKey))
    } finally {
      setBusy(false)
    }
  }

  const others = members.filter((member) => member.role !== 'owner')

  return (
    <DialogFrame title={t('members.title')} onClose={onClose}>
      {status === 'loading' ? <LoadingState /> : null}
      {status === 'error' ? (
        <ErrorState
          message={t('members.loadError')}
          retry={() => setAttempt((value) => value + 1)}
        />
      ) : null}
      {status === 'ready' && confirm?.kind === 'transfer' ? (
        <Confirm
          title={t('members.transferTitle')}
          body={t('members.transferBody', { name: confirm.name })}
          confirmLabel={t('members.transferConfirm')}
          busy={busy}
          error={error}
          onCancel={cancelConfirm}
          onConfirm={() => {
            const target = confirm
            void run(async () => {
              const next = await transferOwnership(tripId, target.userId)
              setMembers(next)
              setRole('planner')
              setInvites([])
              setConfirm(null)
            })
          }}
        />
      ) : null}
      {status === 'ready' && confirm?.kind === 'remove' ? (
        <Confirm
          title={t('members.removeTitle')}
          body={t('members.removeBody', { name: confirm.name })}
          confirmLabel={t('members.removeConfirm')}
          danger
          busy={busy}
          error={error}
          onCancel={cancelConfirm}
          onConfirm={() => {
            const target = confirm
            void run(async () => {
              await removeMember(tripId, target.userId)
              setMembers((current) =>
                current.filter((item) => item.userId !== target.userId),
              )
              setConfirm(null)
            })
          }}
        />
      ) : null}
      {status === 'ready' && confirm?.kind === 'leave' ? (
        <Confirm
          title={t('members.leaveTitle')}
          body={t('members.leaveBody')}
          confirmLabel={t('members.leaveConfirm')}
          danger
          busy={busy}
          error={error}
          onCancel={cancelConfirm}
          onConfirm={() => {
            void run(async () => {
              await leaveTrip(tripId)
              onClose()
              navigate('/trips')
            })
          }}
        />
      ) : null}
      {status === 'ready' && !confirm ? (
        <div className="space-y-4">
          {error ? <ErrorNotice>{error}</ErrorNotice> : null}
          <ul className="space-y-2" aria-label={t('members.title')}>
            {members.map((member) => (
              <li
                key={member.userId}
                className="flex items-center gap-3"
                data-testid={`member-${member.userId}`}
              >
                <Avatar member={member} />
                <span className="min-w-0 flex-1 truncate">{member.name}</span>
                {role === 'owner' && member.role !== 'owner' ? (
                  <>
                    <Select
                      id={`role-${member.userId}`}
                      label={t('members.changeRole', {
                        name: member.name,
                      })}
                      hideLabel
                      value={member.role}
                      disabled={busy}
                      onChange={(event) => {
                        const next = event.target.value
                        if (!isMemberRole(next)) return
                        void run(async () => {
                          const updated = await updateMemberRole(
                            tripId,
                            member.userId,
                            next,
                          )
                          setMembers((current) =>
                            current.map((item) =>
                              item.userId === updated.userId ? updated : item,
                            ),
                          )
                        })
                      }}
                    >
                      <option value="admin">{t('trips.roles.admin')}</option>
                      <option value="planner">
                        {t('trips.roles.planner')}
                      </option>
                      <option value="visitor">
                        {t('trips.roles.visitor')}
                      </option>
                    </Select>
                    <Menu
                      label={t('members.actions', { name: member.name })}
                      trigger={
                        <Ellipsis aria-hidden="true" className="size-4" />
                      }
                    >
                      <MenuItem
                        onSelect={() =>
                          openConfirm({
                            kind: 'remove',
                            userId: member.userId,
                            name: member.name,
                          })
                        }
                      >
                        {t('members.removeFromTrip')}
                      </MenuItem>
                    </Menu>
                  </>
                ) : (
                  <span className="text-muted">{roleName(t, member.role)}</span>
                )}
              </li>
            ))}
          </ul>
          {role === 'owner' ? (
            <section className="space-y-3 border-t border-border pt-4">
              <h3 className="font-semibold">{t('invite.section')}</h3>
              <p className="text-sm text-muted">{t('invite.singleUse')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  id="invite-role"
                  label={t('invite.role')}
                  hideLabel
                  value={inviteRole}
                  disabled={busy}
                  onChange={(event) => {
                    const next = event.target.value
                    if (next === 'planner' || next === 'visitor')
                      setInviteRole(next)
                  }}
                >
                  <option value="visitor">{t('trips.roles.visitor')}</option>
                  <option value="planner">{t('trips.roles.planner')}</option>
                </Select>
                <Button
                  disabled={busy}
                  onClick={() => {
                    void run(async () => {
                      const created = await createInvite(tripId, inviteRole)
                      setInvites((current) => [created, ...current])
                    }, 'invite.createError')
                  }}
                >
                  {t('invite.create')}
                </Button>
              </div>
              {invites.length === 0 ? (
                <p className="text-muted">{t('invite.empty')}</p>
              ) : (
                <ul className="space-y-3">
                  {invites.map((invite) => {
                    const url = inviteUrl(invite.code)
                    return (
                      <li
                        key={invite.id}
                        className="rounded-[8px] border border-border p-3"
                        data-testid="invite-card"
                      >
                        <p className="font-mono" data-testid="invite-code">
                          {invite.code}
                        </p>
                        <p className="text-sm text-muted">
                          {t('invite.expiresIn', {
                            count: daysUntil(invite.expiresAt),
                          })}
                        </p>
                        <p data-testid="invite-role">
                          {roleName(t, invite.role)}
                        </p>
                        <p
                          className="truncate text-sm"
                          data-testid="invite-url"
                        >
                          {url}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <CopyInviteButton url={url} busy={busy} />
                          <Button
                            variant="danger"
                            aria-label={t('invite.revoke')}
                            disabled={busy}
                            onClick={() => {
                              void run(async () => {
                                await revokeInvite(invite.id)
                                setInvites((current) =>
                                  current.filter(
                                    (item) => item.id !== invite.id,
                                  ),
                                )
                              }, 'invite.revokeError')
                            }}
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                          </Button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          ) : null}
          {role === 'owner' ? (
            <PartBoundary
              fallback={(retry) => (
                <ReadOnlyLinkFrame>
                  <ErrorState
                    message={t('shareLink.loadError')}
                    retry={retry}
                  />
                </ReadOnlyLinkFrame>
              )}
            >
              <Suspense
                fallback={
                  <ReadOnlyLinkFrame>
                    <LoadingState />
                  </ReadOnlyLinkFrame>
                }
              >
                <ReadOnlyLinkSection
                  tripId={tripId}
                  onSignedOut={() => {
                    reload()
                    onClose()
                  }}
                />
              </Suspense>
            </PartBoundary>
          ) : null}
          {role === 'owner' ? (
            <section
              aria-labelledby="owner-title"
              className="space-y-3 border-t border-border pt-4"
            >
              <h3 id="owner-title" className="font-semibold">
                {t('members.ownerTitle')}
              </h3>
              {others.length > 0 ? (
                <TransferForm
                  members={others}
                  busy={busy}
                  onTransfer={(userId, name) =>
                    openConfirm({ kind: 'transfer', userId, name })
                  }
                />
              ) : null}
              <p className="text-sm text-muted">
                {t('members.ownerCannotLeave')}
              </p>
            </section>
          ) : null}
          {role === 'owner' ? null : (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => openConfirm({ kind: 'leave' })}
            >
              {t('members.leave')}
            </Button>
          )}
        </div>
      ) : null}
    </DialogFrame>
  )
}

function CopyInviteButton({ url, busy }: { url: string; busy: boolean }) {
  const { t } = useTranslation()
  const { state, copy } = useCopy(url)
  const copied = state === 'copied'
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={copy}>
        <Copy aria-hidden="true" className="size-4" />
        {copied ? t('invite.copied') : t('invite.copy')}
      </Button>
      <CopiedStatus message={copied ? t('invite.copied') : ''} />
      {state === 'failed' ? (
        <CopyFailed text={url} className="order-last" />
      ) : null}
    </>
  )
}

function isMemberRole(value: string): value is MemberRole {
  return value === 'admin' || value === 'planner' || value === 'visitor'
}

function TransferForm({
  members,
  busy,
  onTransfer,
}: {
  members: Member[]
  busy: boolean
  onTransfer: (userId: string, name: string) => void
}) {
  const { t } = useTranslation()
  const selectId = useId()
  const [userId, setUserId] = useState(members[0]?.userId ?? '')

  return (
    <div className="flex flex-wrap items-end gap-2">
      <Select
        id={selectId}
        label={t('members.newOwner')}
        value={userId}
        disabled={busy}
        onChange={(event) => setUserId(event.target.value)}
      >
        {members.map((member) => (
          <option key={member.userId} value={member.userId}>
            {member.name}
          </option>
        ))}
      </Select>
      <Button
        variant="outline"
        disabled={busy || !userId}
        onClick={() => {
          const member = members.find((item) => item.userId === userId)
          if (member) onTransfer(member.userId, member.name)
        }}
      >
        {t('members.transfer')}
      </Button>
    </div>
  )
}

function Confirm({
  title,
  body,
  confirmLabel,
  busy,
  error,
  danger = false,
  onCancel,
  onConfirm,
}: {
  title: string
  body: string
  confirmLabel: string
  busy: boolean
  error: string
  danger?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  return (
    <div>
      <h3 className="mb-2 font-semibold">{title}</h3>
      <p className="mb-4">{body}</p>
      {error ? (
        <div className="mb-4">
          <ErrorNotice>{error}</ErrorNotice>
        </div>
      ) : null}
      <div className="flex gap-2">
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          {t('members.cancel')}
        </Button>
        <Button
          variant={danger ? 'dangerSolid' : 'default'}
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  )
}

function Avatar({ member }: { member: Member }) {
  const { on: lowData } = useDataSaver()
  if (member.avatarUrl && !lowData) {
    return (
      <img
        src={member.avatarUrl}
        alt=""
        width={28}
        height={28}
        className="size-7 rounded-full object-cover"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-7 items-center justify-center rounded-full bg-border text-sm"
    >
      {member.name.slice(0, 1).toUpperCase()}
    </span>
  )
}
