// "My birthdays & anniversaries": pure helpers (grouping, form validation, AI candidates -> editable drafts).
// No UI strings and no `@/` imports at runtime, so the plain-Node test runner can load this file. Validation messages are the
// English text of the server's own messages; callers render them with `t(message)`.
import type { CelebrationCandidate, CelebrationEntry, CelebrationKind, CreateCelebrationRequest, Scored } from '@/api/contracts'

export const MAX_NAME = 200
export const MAX_NOTE = 300
export const MIN_YEAR = 1900

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** Days in a month; with no year February has 29 (29 February is allowed). */
export function daysInMonth(month: number, year?: number | null): number {
  if (month === 2) return year && !isLeap(year) ? 28 : 29
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** Today / This week (1-6 days) / Later, each already sorted as given. */
export function groupEntries<T extends { daysAway: number }>(items: T[]): { today: T[]; week: T[]; later: T[] } {
  return {
    today: items.filter((i) => i.daysAway === 0),
    week: items.filter((i) => i.daysAway >= 1 && i.daysAway < 7),
    later: items.filter((i) => i.daysAway >= 7),
  }
}

export const sortUpcoming = <T extends { daysAway: number; name: string }>(items: T[]): T[] => [...items].sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name))

/** "turns 33" / "5 years" source number for an entry, when a year was given. */
export const entryYears = (e: Pick<CelebrationEntry, 'years'>) => (e.years && e.years >= 1 ? e.years : undefined)

// ---------- Form / draft ----------

export interface CelebrationValues {
  kind: CelebrationKind
  name: string
  /** Kept as text so people can type freely; parsed on save. */
  day: string
  /** '1'..'12' or '' */
  month: string
  year: string
  note: string
}

export type CelebrationField = 'name' | 'day' | 'month' | 'year' | 'note' | 'kind'

export const emptyValues = (kind: CelebrationKind = 'birthday'): CelebrationValues => ({ kind, name: '', day: '', month: '', year: '', note: '' })

export function valuesFromEntry(e: CelebrationEntry): CelebrationValues {
  return { kind: e.kind, name: e.name, day: String(e.day), month: String(e.month), year: e.year ? String(e.year) : '', note: e.note ?? '' }
}

const intOrNaN = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)

/** Field -> English message ('' fields are fine). `thisYear` is injectable for tests. */
export function validateValues(v: CelebrationValues, thisYear = new Date().getFullYear()): Partial<Record<CelebrationField, string>> {
  const e: Partial<Record<CelebrationField, string>> = {}
  const name = v.name.trim()
  if (!name) e.name = 'Enter a name'
  else if (name.length > MAX_NAME) e.name = 'Keep the name under 200 characters'
  const month = intOrNaN(v.month)
  const day = intOrNaN(v.day)
  const year = v.year.trim() ? intOrNaN(v.year) : undefined
  if (!(month >= 1 && month <= 12)) e.month = 'Pick a month'
  if (!(day >= 1 && day <= 31)) e.day = 'Pick a day'
  if (year !== undefined && (isNaN(year) || year < MIN_YEAR)) e.year = 'Use a year from 1900'
  else if (year !== undefined && year > thisYear + 1) e.year = 'That year is in the future'
  if (!e.month && !e.day && day > daysInMonth(month, year !== undefined && !e.year ? year : undefined)) e.day = 'That day does not exist in that month'
  if (v.note.trim().length > MAX_NOTE) e.note = 'Keep the note under 300 characters'
  return e
}

export function toRequest(v: CelebrationValues, source: 'manual' | 'ai'): CreateCelebrationRequest {
  const year = v.year.trim() ? Number(v.year.trim()) : undefined
  return { kind: v.kind, name: v.name.trim(), month: Number(v.month), day: Number(v.day), year, note: v.note.trim() || undefined, source }
}

/** The PATCH body for an edit: only what changed (year/note use null to clear). */
export function toPatch(v: CelebrationValues, e: CelebrationEntry) {
  const patch: Record<string, unknown> = {}
  if (v.kind !== e.kind) patch.kind = v.kind
  if (v.name.trim() !== e.name) patch.name = v.name.trim()
  if (Number(v.month) !== e.month) patch.month = Number(v.month)
  if (Number(v.day) !== e.day) patch.day = Number(v.day)
  const year = v.year.trim() ? Number(v.year.trim()) : null
  if (year !== (e.year ?? null)) patch.year = year
  const note = v.note.trim() || null
  if (note !== (e.note ?? null)) patch.note = note
  return patch
}

// ---------- AI candidates ----------

export interface CelebrationDraft extends CelebrationValues {
  candidateId: string
  include: boolean
  sourceText: string
  /** Fields the user changed from the AI suggestion. */
  corrections: CelebrationField[]
  /** The AI's overall confidence when it gave one (0-1). */
  confidence?: number
}

const isScored = <T>(v: unknown): v is Scored<T> => !!v && typeof v === 'object' && 'value' in (v as object)
const plain = <T>(v: T | Scored<T> | undefined | null): T | undefined => (isScored<T>(v) ? v.value : (v ?? undefined))

/** Reads a candidate whether its fields are plain values or `{ value, confidence }`; unknown kinds become birthdays. */
export function candidateToDraft(c: CelebrationCandidate): CelebrationDraft {
  const kind = plain(c.kind) === 'anniversary' ? 'anniversary' : 'birthday'
  const month = Number(plain(c.month))
  const day = Number(plain(c.day))
  const year = c.year ? Number(c.year) : undefined
  const overall = typeof c.confidence === 'number' ? [c.confidence] : c.confidence && typeof c.confidence === 'object' ? Object.values(c.confidence) : []
  const scores = [...overall, isScored(c.name) ? c.name.confidence : undefined, isScored(c.month) ? c.month.confidence : undefined, isScored(c.day) ? c.day.confidence : undefined].filter((n): n is number => typeof n === 'number')
  return {
    candidateId: c.candidateId,
    include: true,
    sourceText: c.sourceText ?? '',
    kind,
    name: String(plain(c.name) ?? '').trim(),
    month: month >= 1 && month <= 12 ? String(month) : '',
    day: day >= 1 && day <= 31 ? String(day) : '',
    year: year && year >= MIN_YEAR ? String(year) : '',
    note: String(c.note ?? '').trim(),
    corrections: [],
    confidence: scores.length ? Math.min(...scores) : undefined,
  }
}

/** Issues across the included drafts (used to block Save and to list what needs attention). */
export function draftIssues(d: CelebrationValues, thisYear?: number) {
  return validateValues(d, thisYear)
}

/** "1 birthday" / "2 anniversaries" / "1 birthday & 1 anniversary" counts as plain parts for a translated sentence. */
export function celebrationCounts(drafts: Pick<CelebrationValues, 'kind'>[]) {
  return { birthdays: drafts.filter((d) => d.kind === 'birthday').length, anniversaries: drafts.filter((d) => d.kind === 'anniversary').length }
}

/** English summary used by the (untranslated) AI review screen: "2 tasks & 1 expense", "2 tasks, 1 expense & 1 date". */
export function joinSummary(parts: { count: number; one: string; many: string }[]): string {
  const shown = parts.filter((p) => p.count > 0).map((p) => `${p.count} ${p.count === 1 ? p.one : p.many}`)
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} & ${shown[shown.length - 1]}` : (shown[0] ?? '')
}

/** Month/day of a draft when both are valid, else undefined (for the "31 Dec" preview). */
export function draftMonthDay(d: Pick<CelebrationValues, 'month' | 'day'>): { month: number; day: number } | undefined {
  const month = intOrNaN(d.month)
  const day = intOrNaN(d.day)
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : undefined
}
