import type { Member } from '@tripboard/shared'
import {
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type TextareaHTMLAttributes,
} from 'react'
import { useTranslation } from 'react-i18next'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'
import { listMembers } from '../members/client'
import { useSession } from '../session'
import { insertMention, matchMembers, mentionQuery } from './mention-query'

/** A username as typed, not text to translate. */
const handle = (member: Member) => `@${member.username}`

/**
 * A textarea that offers the trip's other members after `@` (R-60-08). While
 * the list is open it takes the arrows, Enter, Tab and Escape before anything
 * else sees them, so Escape does not also close the panel around the field.
 */
export function MentionField({
  tripId,
  value,
  onValueChange,
  ...textarea
}: {
  tripId: string
  value: string
  onValueChange: (value: string) => void
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const { t } = useTranslation()
  const { user } = useSession()
  const listId = useId()
  const ref = useRef<HTMLTextAreaElement>(null)
  const [members, setMembers] = useState<Member[] | null>(null)
  const [at, setAt] = useState<{ start: number; query: string } | null>(null)
  const [active, setActive] = useState(0)
  // The `@` whose list Escape closed; typing on does not reopen it.
  const dismissed = useRef<number | null>(null)
  const caretAfterInsert = useRef<number | null>(null)

  const wanted = at !== null
  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    listMembers(tripId, controller.signal)
      .then(setMembers)
      // Without the list the field still works; the next `@` tries again.
      .catch(() => undefined)
    return () => controller.abort()
  }, [wanted, tripId])

  const options =
    at && members
      ? matchMembers(
          members.filter((member) => member.userId !== user?.id),
          at.query,
        )
      : []
  const open = options.length > 0
  const current = Math.min(active, options.length - 1)

  function close() {
    setAt(null)
    setActive(0)
  }

  function follow(text: string, caret: number) {
    const next = mentionQuery(text, caret)
    if (!next) {
      dismissed.current = null
      close()
      return
    }
    if (next.start === dismissed.current) return
    if (next.query !== at?.query || next.start !== at.start) setActive(0)
    setAt(next)
  }

  function onChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const { value: text, selectionStart } = event.target
    onValueChange(text)
    const input = event.nativeEvent as Partial<InputEvent>
    // Autocorrect and composing keyboards open nothing; an open list follows.
    if (
      !open &&
      (input.isComposing || input.inputType === 'insertReplacementText')
    ) {
      return
    }
    follow(text, selectionStart)
  }

  function choose(member: Member) {
    const field = ref.current
    if (!at || !field) return
    const next = insertMention(
      value,
      at.start,
      at.start + 1 + at.query.length,
      member.username,
    )
    caretAfterInsert.current = next.caret
    onValueChange(next.text)
    close()
    field.focus()
  }

  useEffect(() => {
    const caret = caretAfterInsert.current
    if (caret === null) return
    caretAfterInsert.current = null
    ref.current?.setSelectionRange(caret, caret)
  }, [value])

  // A sent or cleared draft takes its list with it.
  useEffect(() => {
    if (value === '') close()
  }, [value])

  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keyRef.current = (event) => {
    if (event.target !== ref.current || event.isComposing) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) {
      setActive((current + step + options.length) % options.length)
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      if (event.shiftKey) return
      choose(options[current]!)
    } else if (event.key === 'Escape') {
      dismissed.current = at?.start ?? null
      close()
    } else {
      return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  // A layout effect, so the keys work as soon as the list is on screen.
  useLayoutEffect(() => {
    if (!open) return
    // On `window`, capturing: ahead of the modal's listener on `document`.
    const onKey = (event: KeyboardEvent) => keyRef.current(event)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const optionId = (index: number) => `${listId}-${index}`

  return (
    <div className="space-y-1">
      <textarea
        {...textarea}
        ref={ref}
        value={value}
        onChange={onChange}
        onSelect={(event) => {
          // A moved caret updates or closes an open list, never opens one.
          if (!open) return
          const field = event.currentTarget
          follow(field.value, field.selectionStart)
        }}
        onBlur={close}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(current) : undefined}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('mentions.listLabel')}
          className="m-0 max-h-48 list-none overflow-auto rounded-[8px] border border-border bg-card p-1 shadow-panel"
        >
          {options.map((member, index) => (
            <li
              key={member.userId}
              id={optionId(index)}
              role="option"
              aria-selected={index === current}
              ref={
                index === current
                  ? (node) => node?.scrollIntoView?.({ block: 'nearest' })
                  : undefined
              }
              // Keeps the focus, and so the list, on the field.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(member)}
              className={cn(
                hoverClass.item,
                'flex min-h-11 flex-wrap items-center gap-x-2 rounded-[8px] px-2',
                index === current && 'bg-hover',
              )}
            >
              <span className="font-semibold">{handle(member)}</span>
              <span className="text-sm text-muted">{member.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
