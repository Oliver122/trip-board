import { z } from 'zod'
import { mentionSchema } from './mentions.js'

export const tripUpdateLimits = {
  body: 1000,
  /** The counter under the field shows from this many characters (R-60-07). */
  counterFrom: 900,
  /** Updates returned by `GET /trips/:id/updates` (R-60-06). */
  list: 20,
  /** Updates shown in the News panel before *Show all* (R-60-07). */
  shown: 5,
  /** Updates a user may post per trip per hour (R-60-06). */
  perHour: 10,
} as const

/** Body of `POST /trips/:id/updates`: 1-1000 characters after trimming. */
export const createTripUpdateSchema = z
  .object({ body: z.string() })
  .superRefine((data, ctx) => {
    const trimmed = data.body.trim()
    if (trimmed.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['body'], message: 'empty' })
    } else if (trimmed.length > tripUpdateLimits.body) {
      ctx.addIssue({ code: 'custom', path: ['body'], message: 'too_long' })
    }
  })
  .transform((data) => ({ body: data.body.trim() }))

export type CreateTripUpdateBody = z.infer<typeof createTripUpdateSchema>

export const tripUpdateSchema = z.object({
  id: z.guid(),
  tripId: z.guid(),
  body: z.string(),
  createdAt: z.string(),
  /** `null` once the author's account is deleted. */
  author: z
    .object({
      id: z.guid(),
      displayName: z.string(),
      avatarUrl: z.string().nullable(),
    })
    .nullable(),
  mentions: z.array(mentionSchema),
})

export type TripUpdate = z.infer<typeof tripUpdateSchema>

/** `GET /trips/:id/updates`: the 20 newest, newest first. */
export const tripUpdateListSchema = z.object({
  updates: z.array(tripUpdateSchema),
})

export type TripUpdateList = z.infer<typeof tripUpdateListSchema>
