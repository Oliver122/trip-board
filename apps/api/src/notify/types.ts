/**
 * What a write tells the Discord notifier after its transaction committed
 * (R-60-09). The routes build it; `notify/discord.ts` picks the recipients.
 */
export type CommentNotice = {
  kind: 'comment'
  tripId: string
  spotId: string
  commentId: string
  authorId: string
  /** `PATCH /comments/:id`: only newly mentioned members, never a Messages DM. */
  edit: boolean
  /**
   * Mentioned current members (R-60-05): the author left out, at most 10, and
   * for an edit only those not already mentioned in the old body.
   */
  mentionedUserIds: string[]
}

export type UpdateNotice = {
  kind: 'update'
  tripId: string
  updateId: string
  authorId: string
  /** Mentioned current members, the author left out, at most 10. */
  mentionedUserIds: string[]
}

export type NotifyEvent = CommentNotice | UpdateNotice

export type Notifier = {
  /**
   * Queues the DMs for one committed write and returns at once. Never throws
   * and never makes the request wait for Discord (R-60-10).
   */
  notify(event: NotifyEvent): void
  /** Resolves when everything queued so far is done (tests, shutdown). */
  idle(): Promise<void>
}

export const noopNotifier: Notifier = {
  notify() {},
  idle: () => Promise.resolve(),
}
