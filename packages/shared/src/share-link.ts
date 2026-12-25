import { z } from 'zod'
import { planEntryColorSchema } from './plans.js'

/** The owner's read-only link to a trip's schedule (R-85-01); null is off. */
export const shareLinkSchema = z.object({ token: z.string().nullable() })

export type ShareLink = z.infer<typeof shareLinkSchema>

const sharedVisitSchema = z.object({
  title: z.string(),
  address: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  visitDate: z.string().nullable(),
  visitTime: z.string().nullable(),
  info: z.string().nullable(),
})

export type SharedVisit = z.infer<typeof sharedVisitSchema>

const sharedEntrySchema = z.object({
  title: z.string(),
  startDate: z.string(),
  endDate: z.string().nullable(),
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  info: z.string().nullable(),
  color: planEntryColorSchema,
  visits: z.array(sharedVisitSchema),
})

export type SharedEntry = z.infer<typeof sharedEntrySchema>

/**
 * Reply of `GET /shared/:token`, readable by anyone with the link (R-85-02).
 * Every field here is public: no people, no ids, no home spots.
 */
export const sharedPlanSchema = z.object({
  trip: z.object({
    name: z.string(),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
  }),
  entries: z.array(sharedEntrySchema),
})

export type SharedPlan = z.infer<typeof sharedPlanSchema>
