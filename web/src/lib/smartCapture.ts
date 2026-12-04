// Pure rules for "smart capture" on the New task page and the review that follows it: what the assistant heard decides where
// each item goes (a task, an expense, income, a birthday or an anniversary), how a draft converts when the user changes its
// kind, and what the summary says. No React, no I/O: unit-tested with node --test, so imports are relative `.ts` and type-only.
//
// This is part of the voice assistant UI, which is plain English like the other voice surfaces (see i18n/exclude.json).
import type { CelebrationKind } from '../api/contracts.ts'
import type { EntryType, Ownership, Priority } from '../types/models.ts'
import { categoriesFor, defaultOwnership, isOwnership } from './accounts.ts'

// ---------- Kinds ----------

export type CaptureKind = 'task' | 'expense' | 'income' | 'birthday' | 'anniversary'
export const CAPTURE_KINDS: readonly CaptureKind[] = ['task', 'expense', 'income', 'birthday', 'anniversary']
export const KIND_LABEL: Record<CaptureKind, string> = { task: 'Task', expense: 'Expense', income: 'Income', birthday: 'Birthday', anniversary: 'Anniversary' }

const KIND_PLURAL: Record<CaptureKind, string> = { task: 'Tasks', expense: 'Expenses', income: 'Income', birthday: 'Birthdays', anniversary: 'Anniversaries' }

export const isCaptureKind = (v: unknown): v is CaptureKind => CAPTURE_KINDS.includes(v as CaptureKind)

/** The kind of a money draft. */
export const moneyKind = (type: EntryType | undefined): 'expense' | 'income' => (type === 'income' ? 'income' : 'expense')

// ---------- What was understood: counts and wording ----------

export interface CaptureCounts {
  tasks: number
  expenses: number
  income: number
  birthdays: number
  anniversaries: number
  /** Money items by ownership (expenses and income together). */
  personal: number
  organizational: number
}

export interface CountInput {
  tasks: number
  money: readonly { type?: EntryType; ownership?: Ownership }[]
  dates: readonly { kind: CelebrationKind | string }[]
}

export function captureCounts(i: CountInput): CaptureCounts {
  return {
    tasks: i.tasks,
    expenses: i.money.filter((m) => moneyKind(m.type) === 'expense').length,
    income: i.money.filter((m) => moneyKind(m.type) === 'income').length,
    birthdays: i.dates.filter((d) => d.kind !== 'anniversary').length,
    anniversaries: i.dates.filter((d) => d.kind === 'anniversary').length,
    personal: i.money.filter((m) => m.ownership !== 'organizational').length,
    organizational: i.money.filter((m) => m.ownership === 'organizational').length,
  }
}

export const totalCount = (c: CaptureCounts) => c.tasks + c.expenses + c.income + c.birthdays + c.anniversaries

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "2 tasks, 1 expense & 1 income", "1 birthday". Empty when there is nothing. */
export function countsSummary(c: CaptureCounts): string {
  const parts = [
    c.tasks > 0 && plural(c.tasks, 'task', 'tasks'),
    c.expenses > 0 && plural(c.expenses, 'expense', 'expenses'),
    c.income > 0 && `${c.income} income`,
    c.birthdays > 0 && plural(c.birthdays, 'birthday', 'birthdays'),
    c.anniversaries > 0 && plural(c.anniversaries, 'anniversary', 'anniversaries'),
  ].filter((p): p is string => !!p)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}` : (parts[0] ?? '')
}

export interface CountChip {
  kind: CaptureKind
  count: number
  /** "2 Tasks", "1 Income" */
  label: string
}

/** The "Task · Expense · Income · Birthday · Anniversary" chip row: only kinds that were found, in that order. */
export function countChips(c: CaptureCounts): CountChip[] {
  const rows: [CaptureKind, number][] = [
    ['task', c.tasks],
    ['expense', c.expenses],
    ['income', c.income],
    ['birthday', c.birthdays],
    ['anniversary', c.anniversaries],
  ]
  return rows.filter(([, n]) => n > 0).map(([kind, count]) => ({ kind, count, label: `${count} ${count === 1 ? KIND_LABEL[kind] : KIND_PLURAL[kind]}` }))
}

/** "1 personal · 1 organizational" for the money items, empty when there are none. */
export function ownershipSummary(c: Pick<CaptureCounts, 'personal' | 'organizational'>): string {
  return [c.personal > 0 && `${c.personal} personal`, c.organizational > 0 && `${c.organizational} organizational`].filter(Boolean).join(' · ')
}

// ---------- Where the extraction goes ----------

/** `form`: exactly one task and nothing else (fill the New task form). `review`: anything else found. `none`: nothing recognised. */
export type CaptureRoute = 'form' | 'review' | 'none'

export function decideRoute(found: { tasks: number; money: number; dates: number }): CaptureRoute {
  if (found.tasks === 1 && found.money === 0 && found.dates === 0) return 'form'
  return found.tasks + found.money + found.dates > 0 ? 'review' : 'none'
}

export const routeOfExtraction = (e: { candidates?: readonly unknown[] | null; expenses?: readonly unknown[] | null; celebrations?: readonly unknown[] | null }): CaptureRoute =>
  decideRoute({ tasks: e.candidates?.length ?? 0, money: e.expenses?.length ?? 0, dates: e.celebrations?.length ?? 0 })

export const NOTHING_FOUND_MESSAGE =
  'I couldn’t find a task, expense, income, birthday or anniversary in that. You can say things like “Send the report to Priya by Friday”, “Spent 450 on a cab”, “Received 20000 from the client” or “Remind me on 31 Dec to wish Aditya happy birthday”. Your text is still here, so edit it and try again.'

export const BOX_HINT = 'Say or type a task, an expense or income, a birthday or an anniversary, in any language.'

// ---------- Reading candidates (plain values or `{ value, confidence }`) ----------

const isScored = (v: unknown): v is { value: unknown } => !!v && typeof v === 'object' && 'value' in (v as object)
const plain = (v: unknown): unknown => (isScored(v) ? v.value : v)

/** `type` of a money candidate: only 'income' means income. */
export const readType = (v: unknown): EntryType => (plain(v) === 'income' ? 'income' : 'expense')

/** The candidate's ownership when it is a valid one, else the account type's default. */
export function readOwnership(v: unknown, accountType: string | undefined | null): Ownership {
  const o = plain(v)
  return isOwnership(o) ? o : defaultOwnership(accountType)
}

/** Keeps a category that belongs to the type, else "other" (an expense category never lands on income and vice versa). */
export function categoryFor(type: EntryType, category: unknown): string {
  const c = plain(category)
  return typeof c === 'string' && categoriesFor(type).includes(c) ? c : 'other'
}

// ---------- Money drafts ----------

/** "1,250.50" → 1250.5; NaN when not a positive number. */
export function parseAmountInput(v: string): number {
  const n = Number(v.replace(/[,\s]/g, ''))
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : NaN
}

export type MoneyIssueField = 'amount' | 'description' | 'spentOn'

/** Why a money draft can't be saved yet (keyed by field). `today` is YYYY-MM-DD. */
export function moneyDraftIssues(d: { amount: string; description: string; spentOn: string }, today: string): Partial<Record<MoneyIssueField, string>> {
  const e: Partial<Record<MoneyIssueField, string>> = {}
  if (isNaN(parseAmountInput(d.amount))) e.amount = 'Enter an amount greater than 0'
  if (!d.description.trim()) e.description = 'Add a short description'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.spentOn)) e.spentOn = 'Pick a date'
  else if (d.spentOn > today) e.spentOn = 'The date can’t be in the future'
  return e
}

/**
 * Expense <-> income in place: the category list changes, so a category of the old type is replaced by the AI's own
 * suggestion when that fits the new type (switching there and back keeps "Travel"), else by "other".
 */
export function switchMoneyType<T extends { type: EntryType; category: string }>(d: T, type: EntryType, suggested?: unknown): T {
  if (type === d.type) return d
  // "other" is in both lists but only means "not decided yet": the AI's suggestion is better when it fits.
  const keep = categoriesFor(type).includes(d.category) && d.category !== 'other' ? d.category : categoryFor(type, suggested)
  return { ...d, type, category: keep }
}

/** The first money amount in a phrase ("₹450", "Rs. 1,250.50", "20k", "450 rupees"), as text for the amount field. */
export function guessAmount(text: string): { amount: string; currency?: string } | undefined {
  const m = /(₹|rs\.?|inr|\$|usd|€|eur|£|gbp)?\s?(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(k\b|thousand\b|lakhs?\b|lacs?\b)?/i.exec(text)
  if (!m) return undefined
  let n = Number(m[2].replace(/,/g, ''))
  const unit = m[3]?.toLowerCase()
  if (unit === 'k' || unit === 'thousand') n *= 1000
  else if (unit?.startsWith('lakh') || unit?.startsWith('lac')) n *= 100000
  if (!isFinite(n) || n <= 0) return undefined
  const sym = m[1]?.toLowerCase().replace('.', '')
  const currency = sym === '₹' || sym === 'rs' || sym === 'inr' ? 'INR' : sym === '$' || sym === 'usd' ? 'USD' : sym === '€' || sym === 'eur' ? 'EUR' : sym === '£' || sym === 'gbp' ? 'GBP' : undefined
  return { amount: String(Math.round(n * 100) / 100), currency }
}

// ---------- Changing the kind of a draft ----------

/** What a draft says, in a form every kind can read: the common ground for converting between kinds. */
export interface Seed {
  sourceText: string
  /** The best one-line text: a task's title, an expense's description, a date's name. */
  text: string
  amount?: string
  currency?: string
  /** YYYY-MM-DD: a task's due day, an expense's date, the next occurrence of a date. */
  ymd?: string
  month?: number
  day?: number
  name?: string
}

const clampYmd = (ymd: string | undefined, today: string) => (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) && ymd <= today ? ymd : today)

export interface MoneyFields {
  amount: string
  currency?: string
  description: string
  spentOn: string
  merchant: string
}

/** A task or a date becomes money: the text is the description, a number in it the amount (0 confidence: the user must check it). */
export function moneyFromSeed(s: Seed, today: string): MoneyFields {
  const guess = guessAmount(`${s.sourceText} ${s.text}`.trim()) ?? (s.amount ? { amount: s.amount, currency: s.currency } : undefined)
  return { amount: s.amount ?? guess?.amount ?? '', currency: s.currency ?? guess?.currency, description: s.text.trim().slice(0, 200), spentOn: clampYmd(s.ymd, today), merchant: '' }
}

export interface TaskFields {
  title: string
  description: string
  /** YYYY-MM-DD when the source had a day. */
  dueYmd?: string
}

/** Money or a date becomes a task. A birthday keeps its day as the due day. */
export function taskFromSeed(s: Seed, kind: 'money' | CelebrationKind): TaskFields {
  if (kind === 'money') return { title: s.text.trim().slice(0, 200), description: s.sourceText && s.sourceText !== s.text ? s.sourceText : '', dueYmd: undefined }
  const name = (s.name ?? '').trim()
  const title = name ? (kind === 'anniversary' ? `Wish ${name} a happy anniversary` : `Wish ${name} a happy birthday`) : kind === 'anniversary' ? 'Anniversary reminder' : 'Birthday reminder'
  return { title, description: s.sourceText ?? '', dueYmd: s.ymd }
}

export interface DateFields {
  name: string
  month: string
  day: string
  note: string
}

/** A task or money becomes a birthday or anniversary: the person's name is guessed from the text (the user confirms it). */
export function dateFromSeed(s: Seed): DateFields {
  const ymd = s.ymd && /^\d{4}-\d{2}-\d{2}$/.test(s.ymd) ? s.ymd : undefined
  return {
    name: s.name ?? guessPersonName(`${s.text} ${s.sourceText}`),
    month: ymd ? String(Number(ymd.slice(5, 7))) : s.month ? String(s.month) : '',
    day: ymd ? String(Number(ymd.slice(8, 10))) : s.day ? String(s.day) : '',
    note: '',
  }
}

const NOT_NAMES = new Set(['remind', 'send', 'wish', 'happy', 'birthday', 'anniversary', 'pay', 'paid', 'spent', 'received', 'call', 'email', 'buy', 'on', 'for', 'the', 'to', 'by', 'in', 'my', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'today', 'tomorrow'])

/** "wish Aditya happy birthday" → "Aditya"; "Priya's anniversary" → "Priya". Empty when there is no capitalised name. */
export function guessPersonName(text: string): string {
  const afterWish = /\bwish(?:ing)?\s+(?:my\s+(?:friend|colleague|boss|brother|sister|wife|husband|mom|dad)\s+)?(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?)/u.exec(text)
  if (afterWish && !NOT_NAMES.has(afterWish[1].toLowerCase())) return afterWish[1]
  const possessive = /(\p{Lu}[\p{L}-]+)[’']s\s+(?:birthday|anniversary|b'?day)/u.exec(text)
  if (possessive) return possessive[1]
  for (const m of text.matchAll(/\b(\p{Lu}[\p{L}'’-]{1,})\b/gu)) {
    if (m.index === 0 || /[.!?]\s*$/.test(text.slice(0, m.index))) continue
    if (!NOT_NAMES.has(m[1].toLowerCase())) return m[1]
  }
  return ''
}

/** The next time a month/day comes round, as YYYY-MM-DD (today counts). */
export function nextOccurrenceYmd(month: number, day: number, today: string): string | undefined {
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return undefined
  const y = Number(today.slice(0, 4))
  const pad = (n: number) => String(n).padStart(2, '0')
  const thisYear = `${y}-${pad(month)}-${pad(day)}`
  // 29 Feb in a non-leap year rolls to 1 Mar in Date; use the plain string compare and let the next leap year handle itself.
  return thisYear >= today ? thisYear : `${y + 1}-${pad(month)}-${pad(day)}`
}

// ---------- Filling the New task form from a single task ----------

export interface TaskLike {
  actionItem?: unknown
  description?: string
  deadline?: { value?: string; ambiguous?: boolean }
  category?: { categoryId?: string }
  priority?: unknown
  tags?: unknown
  sourceText?: string
}

export interface FormFill {
  title?: string
  description?: string
  /** ISO timestamp (the page turns it into the datetime-local format). */
  dueAt?: string
  categoryId?: string
  priority?: Priority
  tags?: string[]
}

const PRIORITY_VALUES: Priority[] = ['high', 'medium', 'low']

/** The form fields one extracted task can fill, only those it actually has. */
export function formFillOf(c: TaskLike): FormFill {
  const title = String(plain(c.actionItem) ?? '').trim()
  const priority = plain(c.priority)
  const tags = plain(c.tags)
  const out: FormFill = {}
  if (title) out.title = title.slice(0, 200)
  if (c.description?.trim() && c.description.trim() !== title) out.description = c.description.trim()
  if (c.deadline?.value) out.dueAt = c.deadline.value
  if (c.category?.categoryId) out.categoryId = c.category.categoryId
  if (PRIORITY_VALUES.includes(priority as Priority)) out.priority = priority as Priority
  if (Array.isArray(tags) && tags.length) out.tags = tags.filter((t): t is string => typeof t === 'string')
  return out
}

/** Human names of the filled fields, in form order ("title, deadline, priority"). */
export function filledFieldNames(f: FormFill): string[] {
  return [f.title && 'title', f.description && 'description', f.dueAt && 'deadline', f.categoryId && 'category', f.priority && 'priority', f.tags?.length && 'tags'].filter((x): x is string => !!x)
}

// ---------- After saving: where each item went ----------

export type Destination = 'tasks' | 'expenses' | 'income' | 'dates'

export const destinationOf = (kind: CaptureKind): Destination => (kind === 'task' ? 'tasks' : kind === 'expense' ? 'expenses' : kind === 'income' ? 'income' : 'dates')

export const DESTINATION_LABEL: Record<Destination, string> = { tasks: 'Tasks', expenses: 'Accounts · Expenses', income: 'Accounts · Income', dates: 'Birthdays & anniversaries' }

/** Page for a destination. Money pages open on the right "My ..." view, narrowed to the ownership when every item shared one. */
export function destinationPath(d: Destination, ownership?: Ownership): string {
  if (d === 'tasks') return '/app/tasks'
  if (d === 'dates') return '/app/celebrations'
  const q = new URLSearchParams({ view: d === 'income' ? 'my-income' : 'my-expenses' })
  if (ownership) q.set('ownership', ownership)
  return `/app/accounts?${q}`
}

/** The one destination every saved item shares, else undefined (then the done screen lists each with its own link). */
export function singleDestination(dests: readonly Destination[]): Destination | undefined {
  const set = new Set(dests)
  return set.size === 1 ? [...set][0] : undefined
}

/** The ownership every money item shares, else undefined. */
export function sharedOwnership(items: readonly { ownership: Ownership }[]): Ownership | undefined {
  const set = new Set(items.map((i) => i.ownership))
  return set.size === 1 ? [...set][0] : undefined
}
