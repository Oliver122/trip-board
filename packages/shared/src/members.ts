import { z } from 'zod'

export const inviteRoles = ['planner', 'visitor'] as const
export const inviteRoleSchema = z.enum(inviteRoles)
export type InviteRole = z.infer<typeof inviteRoleSchema>

export const inviteCodePattern = /^[A-Z0-9]{3}-(?:[A-Z0-9]{4}|[A-Z0-9]{8})$/

export const createInviteSchema = z
  .object({
    role: inviteRoleSchema.optional(),
  })
  .strict()

export type CreateInviteBody = z.infer<typeof createInviteSchema>

export const memberSchema = z.object({
  userId: z.guid(),
  name: z.string(),
  /** R-60-08: the Discord username, for the `@` mention list. */
  username: z.string(),
  avatarUrl: z.string().nullable(),
  role: z.enum(['visitor', 'planner', 'admin', 'owner']),
})

export type Member = z.infer<typeof memberSchema>

export const memberListSchema = z.object({
  members: z.array(memberSchema),
})

export const inviteSchema = z.object({
  id: z.guid(),
  code: z.string().regex(inviteCodePattern),
  role: inviteRoleSchema,
  expiresAt: z.string().datetime(),
})

export type TripInvite = z.infer<typeof inviteSchema>

export const inviteListSchema = z.object({
  invites: z.array(inviteSchema),
})

export const joinPreviewSchema = z.object({
  tripId: z.guid(),
  tripName: z.string(),
  ownerName: z.string(),
  memberCount: z.number().int().nonnegative(),
  role: inviteRoleSchema,
})

export type JoinPreview = z.infer<typeof joinPreviewSchema>

export const joinResultSchema = z.object({
  tripId: z.guid(),
})

export const transferOwnershipSchema = z
  .object({
    userId: z.guid({ message: 'invalid' }),
  })
  .strict()

export type TransferOwnershipBody = z.infer<typeof transferOwnershipSchema>

/** Roles the owner can give a member. Invites still grant only planner or visitor. */
export const memberRoles = ['admin', 'planner', 'visitor'] as const
export const memberRoleSchema = z.enum(memberRoles)
export type MemberRole = z.infer<typeof memberRoleSchema>

/** Why `GET`/`POST /join/:code` answers 410. A code is used up by one join (step 28). */
export const inviteGoneReasons = ['expired', 'revoked', 'used'] as const
export type InviteGoneReason = (typeof inviteGoneReasons)[number]

export const patchMemberSchema = z
  .object({
    role: memberRoleSchema,
  })
  .strict()

export type PatchMemberBody = z.infer<typeof patchMemberSchema>
