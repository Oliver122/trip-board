import { z } from 'zod'

/** Proof that both apps share one schema. Step 00 only. */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  db: z.enum(['ok', 'down']),
})

export type HealthResponse = z.infer<typeof healthResponseSchema>

export const healthResponseSample: HealthResponse = {
  status: 'ok',
  db: 'ok',
}

export const meResponseSchema = z.object({
  id: z.guid(),
  discordId: z.string(),
  username: z.string(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().url().nullable(),
  locale: z.enum(['en', 'de']),
  appRole: z.enum(['user', 'admin']),
  /** R-60-02: Discord DM for every new comment or update in my trips. */
  notifyMessages: z.boolean(),
  /** R-60-02: Discord DM when someone writes `@<my username>`. */
  notifyMentions: z.boolean(),
  /** R-60-02: true only when the server has `DISCORD_BOT_TOKEN`. */
  discordNotificationsAvailable: z.boolean(),
  /** R-67-20: uploads keep only the 2048 px WebP unless switched off. */
  compressPhotos: z.boolean(),
})

export type MeResponse = z.infer<typeof meResponseSchema>

/** `{ ok: true }`: the kind-limit decisions of `/admin` and `GET /test/ping`. */
export const okReplySchema = z.object({ ok: z.literal(true) })

/** Body of `PATCH /me` (R-53-01, R-60-02, R-67-20): at least one key. */
export const patchMeSchema = z
  .object({
    locale: meResponseSchema.shape.locale.optional(),
    notifyMessages: z.boolean().optional(),
    notifyMentions: z.boolean().optional(),
    compressPhotos: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'empty' })

export type PatchMeBody = z.infer<typeof patchMeSchema>

export const devUserSchema = z.object({
  discordId: z.string(),
  username: z.string(),
  displayName: z.string().nullable(),
  appRole: z.enum(['user', 'admin']),
})

export const devUsersResponseSchema = z.object({
  users: z.array(devUserSchema),
})

export type DevUsersResponse = z.infer<typeof devUsersResponseSchema>

/** Same-origin relative path, or `/trips` when the value could leave the app. */
export function safeNextPath(input: string | null | undefined): string {
  if (input == null || input === '') return '/trips'
  let value = input
  try {
    value = decodeURIComponent(input)
  } catch {
    return '/trips'
  }
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    value.includes('://') ||
    value.includes('\0') ||
    /[\r\n]/.test(value)
  ) {
    return '/trips'
  }
  return value
}

const inviteCodePattern = /^\/join\/([A-Z0-9]{3}-(?:[A-Z0-9]{4}|[A-Z0-9]{8}))$/

export function inviteCodeFromPath(path: string): string | null {
  return inviteCodePattern.exec(path)?.[1] ?? null
}

/** Vite's default is 5173; Fastify samples often use 3000. These are neither. */
export const defaultWebPort = 5180
export const defaultApiPort = 4080

export { knownRegions, searchRegions } from './regions.js'
export type { KnownRegion } from './regions.js'
export {
  geocodeLangSchema,
  geocodeLangs,
  geocodePlaceSchema,
  geocodeQueryLimit,
  geocodeSearchSchema,
  nominatimViewbox,
  reverseCacheKey,
  searchCacheKey,
} from './geocode.js'
export type { GeocodeLang, GeocodePlace, GeocodeSearch } from './geocode.js'
export {
  commentBodySchema,
  commentExcerpt,
  commentLimits,
  commentListSchema,
  commentPageSize,
  commentReadSchema,
  commentSchema,
  newsLimit,
  newsEntrySchema,
  newsSchema,
} from './comments.js'
export type {
  Comment,
  CommentList,
  CommentRead,
  CreateCommentBody,
  News,
  NewsEntry,
  PatchCommentBody,
} from './comments.js'
export {
  contrastWithWhite,
  createKindSchema,
  isKindPreset,
  isKindSymbol,
  kindColorError,
  kindErrorCodes,
  kindLimits,
  kindLimitRequestCreateSchema,
  kindLimitRequestSchema,
  kindListSchema,
  kindMinContrast,
  kindNameError,
  kindPresetSchema,
  kindPresets,
  kindSwatches,
  kindSymbolCount,
  kindSymbolGlyphs,
  kindSymbolIcons,
  kindSymbolIndex,
  kindSymbolSchema,
  kindSymbols,
  latestKindLimitRequestSchema,
  normalizeKindColor,
  patchKindSchema,
  presetKind,
  presetKinds,
  reorderKindsSchema,
  requestStatuses,
  reservedKindColors,
  spotKindRefSchema,
  spotKindSchema,
  starterPresets,
} from './kinds.js'
export type {
  CreateKindBody,
  KindColorError,
  KindErrorCode,
  KindLimitRequest,
  KindLimitRequestCreate,
  KindList,
  LatestKindLimitRequest,
  KindPreset,
  KindSymbol,
  PatchKindBody,
  ReorderKindsBody,
  SpotKind,
  SpotKindRef,
} from './kinds.js'
export {
  cleanStayDate,
  createSpotSchema,
  displayCategories,
  displayCategorySchema,
  entryFallsInStay,
  expandTripBBox,
  expandTripBBoxForPoints,
  homeStayErrors,
  normalizeSpotLink,
  patchSpotSchema,
  requestedCategory,
  requestsHome,
  spotCategories,
  spotCategoryInputs,
  spotCategorySchema,
  spotImportBaseCategories,
  spotImportBaseCategorySchema,
  spotImportLimit,
  spotImportReplySchema,
  spotImportSchema,
  spotImportSources,
  spotImportSourceSchema,
  spotLimits,
  spotListSchema,
  spotSchema,
  staysOverlap,
} from './spots.js'
export type {
  CreateSpotBody,
  CreateSpotInput,
  DisplayCategory,
  PatchSpotBody,
  PatchSpotInput,
  Spot,
  SpotCategory,
  SpotCategoryInput,
  SpotImportBaseCategory,
  SpotImportBody,
  SpotImportInput,
  SpotImportReply,
  SpotImportRow,
  SpotImportSource,
} from './spots.js'
export {
  addPlanSpotSchema,
  createPlanEntrySchema,
  normalizePlanDraft,
  isPlanEntryColor,
  outsideVisitMessage,
  patchPlanEntrySchema,
  patchPlanSpotSchema,
  planEntryColorCount,
  planEntryColorSchema,
  planEntryErrors,
  planEntrySchema,
  planEntryTypeSchema,
  planEntryTypes,
  planEntryUpdateSchema,
  planLimits,
  planLinkSchema,
  planListSchema,
  reorderPlanSpotsSchema,
  spotDetailSchema,
  spotPlanSchema,
} from './plans.js'
export type {
  AddPlanSpot,
  AddPlanSpotInput,
  CreatePlanEntry,
  CreatePlanEntryInput,
  PatchPlanEntry,
  PatchPlanEntryInput,
  PatchPlanSpot,
  PatchPlanSpotInput,
  PlanDraft,
  PlanEntry,
  PlanEntryColor,
  PlanEntryType,
  PlanEntryUpdate,
  PlanLink,
  ReorderPlanSpots,
  SpotDetail,
  SpotPlan,
} from './plans.js'
export {
  colorIndexFor,
  dayColorCount,
  daysBetween,
  entryColorIndex,
  planDays,
  shiftDate,
} from './plan-days.js'
export type { PlanDay, PlanDays, PlanStop } from './plan-days.js'
export { sharedPlanSchema, shareLinkSchema } from './share-link.js'
export type {
  SharedEntry,
  SharedPlan,
  SharedVisit,
  ShareLink,
} from './share-link.js'
export {
  activeFilterCount,
  defaultSpotListQuery,
  isCategoryFilter,
  parseSpotListQuery,
  spotFiltersActive,
  spotListSearchParams,
  spotListStatuses,
  spotListStatusSchema,
  spotSearchPattern,
  spotSortSchema,
  spotSorts,
  strictSpotListQuery,
} from './spot-query.js'
export type {
  SpotCategoryFilter,
  SpotListFilters,
  SpotListQuery,
  SpotListStatus,
  SpotSort,
} from './spot-query.js'
export {
  imageFromCommonsSchema,
  imageFromUrlSchema,
  imageListSchema,
  imageSchema,
  fileSizeLimits,
  maxFileBytesSchema,
  patchImageSchema,
  photoLimits,
  photoListSchema,
  photoSchema,
  photoUploadFieldsSchema,
  placeSourceSchema,
  takenAtSchema,
  photoSuggestionListSchema,
  photoSuggestionSchema,
  quotaSchema,
  webImageErrorCodes,
  webImageLimits,
  defaultMaxBytes,
  imageOriginalSchema,
  imageZoomSchema,
  uploadOptionFieldsSchema,
} from './images.js'
export type {
  ImageFromCommonsBody,
  ImageFromUrlBody,
  ImageList,
  PatchImageBody,
  Photo,
  PhotoList,
  PhotoUploadFields,
  PlaceSource,
  PhotoSuggestion,
  PhotoSuggestionList,
  Quota,
  SpotImage,
  WebImageErrorCode,
  ImageOriginal,
  ImageZoom,
  UploadOptionFields,
} from './images.js'
export * from './google-maps.js'
export { liveChangeSchema } from './live.js'
export { mentionNotifyLimit, mentionSchema, parseMentions } from './mentions.js'
export type { Mention } from './mentions.js'
export {
  createTripUpdateSchema,
  tripUpdateLimits,
  tripUpdateListSchema,
  tripUpdateSchema,
} from './updates.js'
export type {
  CreateTripUpdateBody,
  TripUpdate,
  TripUpdateList,
} from './updates.js'
export type { LiveChange } from './live.js'
export * from './places.js'
export {
  bboxSchema,
  createTripSchema,
  maxShiftDays,
  patchTripSchema,
  shiftTripSchema,
  tripListSchema,
  tripRoleSchema,
  tripRoles,
  tripSchema,
} from './trips.js'
export type {
  BBox,
  CreateTripBody,
  PatchTripBody,
  Trip,
  TripRole,
} from './trips.js'
export {
  createInviteSchema,
  inviteCodePattern,
  inviteGoneReasons,
  inviteListSchema,
  inviteRoleSchema,
  inviteRoles,
  inviteSchema,
  joinPreviewSchema,
  joinResultSchema,
  memberListSchema,
  memberRoleSchema,
  memberRoles,
  memberSchema,
  patchMemberSchema,
  transferOwnershipSchema,
} from './members.js'
export type {
  CreateInviteBody,
  InviteGoneReason,
  InviteRole,
  JoinPreview,
  Member,
  MemberRole,
  PatchMemberBody,
  TransferOwnershipBody,
  TripInvite,
} from './members.js'
export {
  activityActionFilter,
  activityListSchema,
  activityQuerySchema,
  adminActionSchema,
  adminKindLimitRequestListSchema,
  adminKindLimitRequestSchema,
  adminKindLimitSchema,
  adminMetricsSchema,
  adminOpsSchema,
  deletionProblemMs,
  adminStatsSchema,
  adminStorageBackendSchema,
  adminStorageSchema,
  adminTripDetailSchema,
  adminTripListSchema,
  adminTripSchema,
  adminTripSorts,
  adminUserDetailSchema,
  adminUserFilters,
  adminUserListSchema,
  adminUserSchema,
  adminUserSorts,
  appSettingsSchema,
  auditEntrySchema,
  auditListSchema,
  auditQuerySchema,
  daySpan,
  kindLimitApproveSchema,
  kindLimitPatchSchema,
  kindLimitRejectSchema,
  metricDaySchema,
  metricsMaxSpanDays,
  metricsQuerySchema,
  metricsSeriesSchema,
  openStreamsSchema,
  quotaApproveSchema,
  quotaPatchSchema,
  quotaRejectSchema,
  quotaRequestCreateSchema,
  quotaRequestListSchema,
  quotaRequestSchema,
  requestListQuerySchema,
  rolePatchSchema,
  settingsPatchSchema,
  statsQuerySchema,
  statsRanges,
  storageRankSchema,
  storageProviders,
  suspendSchema,
  tripListQuerySchema,
  userListQuerySchema,
  housekeepingJobNames,
  jobResultSchema,
  jobRunResponseSchema,
  jobStatusSchema,
  opsCounterDaySchema,
  opsQuerySchema,
  opsRanges,
} from './admin.js'
export type {
  ActivityEvent,
  AdminAction,
  AdminKindLimit,
  AdminKindLimitRequest,
  AdminKindLimitRequestList,
  AdminMetrics,
  AdminOps,
  HousekeepingJobName,
  JobResult,
  JobRunResponse,
  JobStatus,
  AdminStats,
  OpenStreams,
  AdminStorage,
  AdminStorageBackend,
  StorageProvider,
  AdminTrip,
  AdminTripDetail,
  AdminUser,
  AdminUserDetail,
  AppSettings,
  AuditEntry,
  KindLimitApprove,
  KindLimitPatch,
  QuotaApprove,
  QuotaPatch,
  QuotaRequest,
  QuotaRequestCreate,
  SettingsPatch,
} from './admin.js'
export { apiErrorBodySchema } from './errors.js'
export type { ApiErrorBody } from './errors.js'
