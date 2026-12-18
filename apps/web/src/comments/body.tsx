import type { Mention } from '@tripboard/shared'
import { Fragment, type ReactNode } from 'react'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'

const linkPattern = /(https?:\/\/[^\s<>"']+)/gi
const trailingPunctuation = /[.,;:!?)\]]+$/

/** `@name` at a place where `parseMentions` counts it (R-60-04). */
const mentionPattern = /(?<=^|[\s(])@([a-z0-9._]+)/gi

/**
 * The text with the matched mentions highlighted (R-60-08). `atStart` is false
 * for text that follows a link, where the first character starts no mention.
 */
function withMentions(
  text: string,
  mentions: Mention[],
  atStart: boolean,
): ReactNode[] {
  const nodes: ReactNode[] = []
  let done = 0
  for (const match of text.matchAll(mentionPattern)) {
    if (match.index === 0 && !atStart) continue
    const name = match[1]!.replace(/\.+$/, '')
    const mention = mentions.find(
      (item) => item.username.toLowerCase() === name.toLowerCase(),
    )
    if (!mention) continue
    const end = match.index + 1 + name.length
    nodes.push(
      text.slice(done, match.index),
      <span
        key={match.index}
        data-testid="mention"
        title={mention.displayName}
        className="rounded bg-hover px-0.5 font-semibold text-foreground"
      >
        {text.slice(match.index, end)}
      </span>,
    )
    done = end
  }
  nodes.push(text.slice(done))
  return nodes
}

/**
 * Comment text as plain text: line breaks are kept, `http(s)` URLs become
 * links, and anything else (HTML included) is shown as typed.
 */
export function CommentBody({
  body,
  className,
  mentions = [],
}: {
  body: string
  mentions?: Mention[]
  className?: string
}) {
  const parts = body.split(linkPattern)
  return (
    <p className={cn('whitespace-pre-wrap break-words', className)}>
      {parts.map((part, index) => {
        if (index % 2 === 0) {
          return (
            <Fragment key={index}>
              {withMentions(part, mentions, index === 0)}
            </Fragment>
          )
        }
        const trailing = trailingPunctuation.exec(part)?.[0] ?? ''
        const href = trailing ? part.slice(0, -trailing.length) : part
        return (
          <Fragment key={index}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={cn(hoverClass.link, 'underline underline-offset-2')}
            >
              {href}
            </a>
            {trailing}
          </Fragment>
        )
      })}
    </p>
  )
}
