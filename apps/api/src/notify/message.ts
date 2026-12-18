/** R-60-13: the text and layout of one DM. Pure functions. */
export type DmLocale = 'en' | 'de'

export type SnapshotEntry = {
  /** Null when the author's account is gone. */
  author: string | null
  body: string
  createdAt: Date
  isNew: boolean
}

export type DmThread = {
  /** `spot:<id>` or `updates:<trip id>` (notification_sends.thread_key). */
  key: string
  tripId: string
  /** Null for trip updates. */
  spotId: string | null
  spotTitle: string | null
  tripName: string
  /** `#RRGGBB` of the spot's first kind. */
  color: string | null
  /** Oldest first. */
  entries: SnapshotEntry[]
}

export const snapshotSizes = { comment: 5, update: 3 } as const

const textLimit = 300
const descriptionLimit = 4096
export const imageName = 'spot.webp'

const texts = {
  en: {
    mention: (name: string) => `${name} mentioned you`,
    message: (name: string) => `New message from ${name}`,
    inUpdate: ' in an update',
    deleted: 'Former member',
  },
  de: {
    mention: (name: string) => `${name} hat dich erwähnt`,
    message: (name: string) => `Neue Nachricht von ${name}`,
    inUpdate: ' in einem Update',
    deleted: 'Ehemaliges Mitglied',
  },
}

/**
 * Escapes Discord markdown outside links, so what members type is shown as
 * typed and a `[text](url)` cannot disguise where a link goes.
 */
function escapeMarkdown(text: string): string {
  return text
    .split(/(https?:\/\/[^\s<>()[\]]+)/)
    .map((part, index) =>
      index % 2 === 1 ? part : part.replace(/[\\`*_~|>[\]()#-]/g, '\\$&'),
    )
    .join('')
}

function cut(text: string): string {
  // By code points, so an emoji is never split.
  const points = Array.from(text)
  return points.length > textLimit
    ? `${points.slice(0, textLimit).join('')}…`
    : text
}

export function relativeTime(at: Date, now: Date, locale: DmLocale): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const seconds = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 1000))
  if (seconds < 60) return format.format(0, 'second')
  if (seconds < 3600) return format.format(-Math.floor(seconds / 60), 'minute')
  if (seconds < 86_400)
    return format.format(-Math.floor(seconds / 3600), 'hour')
  return format.format(-Math.floor(seconds / 86_400), 'day')
}

/** The conversation snapshot, the oldest entries dropped until it fits. */
export function snapshot(
  entries: SnapshotEntry[],
  locale: DmLocale,
  now: Date,
): string {
  const blocks = entries.map((entry) => {
    const author = escapeMarkdown(entry.author ?? texts[locale].deleted)
    const marker = entry.isNew ? '▶ ' : ''
    const time = relativeTime(entry.createdAt, now, locale)
    return `${marker}**${author}** · ${time}\n${escapeMarkdown(cut(entry.body))}`
  })
  while (blocks.length > 1 && blocks.join('\n\n').length >= descriptionLimit) {
    blocks.shift()
  }
  return blocks.join('\n\n').slice(0, descriptionLimit - 1)
}

/** A JSON body, or multipart when there is an image to attach. */
export function buildMessage(input: {
  thread: DmThread
  locale: DmLocale
  mention: boolean
  webOrigin: string
  image: Buffer | null
  now: Date
}): FormData | string {
  const { thread, locale, image } = input
  const text = texts[locale]
  const newest = input.thread.entries.find((entry) => entry.isNew)
  const name = escapeMarkdown(newest?.author ?? text.deleted)
  const line = (input.mention ? text.mention : text.message)(name)
  const isUpdate = thread.spotId === null
  const url = new URL(`/trips/${thread.tripId}`, input.webOrigin)
  url.search = isUpdate ? 'news=1' : `spot=${thread.spotId}`

  const payload = JSON.stringify({
    content: isUpdate ? `${line}${text.inUpdate}` : line,
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `${thread.spotTitle ?? 'Updates'} · ${thread.tripName}`,
        url: url.toString(),
        description: snapshot(thread.entries, locale, input.now),
        ...(thread.color
          ? { color: Number.parseInt(thread.color.slice(1), 16) }
          : {}),
        ...(image ? { image: { url: `attachment://${imageName}` } } : {}),
      },
    ],
  })
  if (!image) return payload

  const form = new FormData()
  form.append('payload_json', payload)
  form.append(
    'files[0]',
    new Blob([new Uint8Array(image)], { type: 'image/webp' }),
    imageName,
  )
  return form
}
