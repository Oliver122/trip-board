import { z } from 'zod'

/** Data of a `change` event on `GET /trips/:id/events` (R-53-01). */
export const liveChangeSchema = z.object({
  resource: z.string(),
  id: z.string().nullable(),
  action: z.string(),
  actorId: z.string().nullable(),
  clientId: z.string().nullable(),
})

export type LiveChange = z.infer<typeof liveChangeSchema>
