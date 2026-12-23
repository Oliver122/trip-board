import {
  isPlanEntryColor,
  normalizePlanDraft,
  type CreatePlanEntryInput,
  type PlanDraft,
  type PlanEntry,
  type PlanEntryType,
} from '@tripboard/shared'
import type { ConflictRow } from '../live/ConflictDialog'

/** The draft of a new bucket or single: automatic colour (R-64-08). */
export function emptyDraft(type: PlanEntryType): PlanDraft {
  return {
    type,
    title: '',
    startDate: '',
    endDate: null,
    startTime: null,
    endTime: null,
    info: null,
    color: null,
  }
}

export function draftFromEntry(entry: PlanEntry): PlanDraft {
  return {
    type: entry.type,
    title: entry.title,
    startDate: entry.startDate,
    endDate: entry.endDate,
    startTime: entry.startTime,
    endTime: entry.endTime,
    info: entry.info,
    color: entry.color,
  }
}

function colorName(t: (key: string) => string, color: unknown): string {
  return typeof color === 'number' && isPlanEntryColor(color)
    ? t(`schedule.colorNames.${color}`)
    : t('schedule.colorAuto')
}

/** The rows of the conflict dialog where my save and theirs differ. */
export function planConflictRows(
  t: (key: string) => string,
  mine: CreatePlanEntryInput,
  theirs: PlanEntry,
): ConflictRow[] {
  const pairs: Array<[string, string, string]> = [
    [t('schedule.fieldTitle'), mine.title, theirs.title],
    [t('schedule.startDate'), mine.startDate ?? '', theirs.startDate],
    [t('schedule.endDate'), mine.endDate ?? '', theirs.endDate ?? ''],
    [t('schedule.startTime'), mine.startTime ?? '', theirs.startTime ?? ''],
    [t('schedule.endTime'), mine.endTime ?? '', theirs.endTime ?? ''],
    [t('schedule.info'), mine.info ?? '', theirs.info ?? ''],
    [t('schedule.color'), colorName(t, mine.color), colorName(t, theirs.color)],
  ]
  return pairs
    .filter(([, left, right]) => left !== right)
    .map(([label, left, right]) => ({ label, mine: left, theirs: right }))
}

/** The create / update body of a draft (R-64-07: the colour is always sent). */
export function writeBody(draft: PlanDraft): CreatePlanEntryInput {
  const normalized = normalizePlanDraft(draft)
  return {
    type: normalized.type,
    title: normalized.title,
    startDate: normalized.startDate,
    endDate: normalized.endDate,
    startTime: normalized.startTime,
    endTime: normalized.endTime,
    info: normalized.info,
    color: normalized.color,
    ...(normalized.type === 'single' ? { date: normalized.startDate } : {}),
  }
}
