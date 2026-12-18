import { useDataSaver } from '../lib/data-saver'
import { cn } from '../lib/utils'

const sizes = {
  28: { image: 'size-7', initial: 'size-7', text: 'text-sm' },
  40: { image: 'size-10 shrink-0', initial: 'size-10 shrink-0', text: '' },
}

/**
 * The signed-in person's picture, or their initial when there is none or low
 * data is on (C-APP-37). Decorative: the name stands next to it.
 */
export function UserAvatar({
  user,
  size,
}: {
  user: { username: string; avatarUrl: string | null }
  size: keyof typeof sizes
}) {
  const { on: lowData } = useDataSaver()
  const classes = sizes[size]
  if (user.avatarUrl && !lowData) {
    return (
      <img
        src={user.avatarUrl}
        alt=""
        width={size}
        height={size}
        className={cn(classes.image, 'rounded-full object-cover')}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      data-initial={user.username.slice(0, 1).toUpperCase()}
      className={cn(
        'inline-flex items-center justify-center rounded-full bg-border before:content-[attr(data-initial)]',
        classes.initial,
        classes.text,
      )}
    />
  )
}
