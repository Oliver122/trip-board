import type { Spot, Trip } from '@tripboard/shared'
import { Heart } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../comments/SpotDiscussion'
import { Button } from '../components/ui/button'

/** The *I want to go* toggle with the count and everyone who voted (R-83-04). */
export function SpotVote({
  spot,
  voterIds,
  members,
  onVote,
}: {
  spot: Pick<Spot, 'voteCount' | 'voted'>
  voterIds: string[]
  members: Trip['members']
  onVote: (wanted: boolean) => void
}) {
  const { t } = useTranslation()
  const count = spot.voteCount
  const voters = voterIds.flatMap((id) => {
    const member = members.find((item) => item.id === id)
    return member ? [member] : []
  })
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="outline"
        aria-pressed={spot.voted}
        data-testid="vote-button"
        onClick={() => onVote(!spot.voted)}
      >
        <Heart
          aria-hidden="true"
          className="size-4"
          fill={spot.voted ? 'currentColor' : 'none'}
        />
        {t('votes.want')}
        {count > 0 ? (
          <span aria-hidden="true" data-testid="vote-count">
            {count}
          </span>
        ) : null}
      </Button>
      {count > 0 ? (
        <ul
          aria-label={t('votes.count', { count })}
          data-testid="voters"
          className="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0 text-sm"
        >
          {voters.map((member) => (
            <li key={member.id} className="flex items-center gap-1">
              <Avatar name={member.name} url={member.avatarUrl} />
              {member.name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
