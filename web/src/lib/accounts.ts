// Pure rules for the Accounts page (expenses + income). No React, no I/O: unit-tested with node --test.
// Imports use relative `.ts` paths (and `import type`) so the node test runner can load this file directly.
import type { ExpenseQuery } from '../api/contracts.ts'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type EntryType, type Expense, type Ownership } from '../types/models.ts'

/**
 * Translation marker for the extraction tool. This file is loaded by the plain-Node test runner (no `@/` alias, no React), so it
 * cannot import the translator: the values stay English keys and the place that renders them calls `t(value)`.
 */
const tx = (s: string) => s

// ---------- Entry type ----------

/** Old data and older servers omit `type`: a missing type always means "expense". */
export function entryType(e: { type?: EntryType | string | null }): EntryType {
  return e.type === 'income' ? 'income' : 'expense'
}

/** Keeps only entries of one type (defensive filter for every list response and the offline cache). */
export function onlyType<T extends { type?: EntryType | string | null }>(items: readonly T[], type: EntryType): T[] {
  return items.filter((e) => entryType(e) === type)
}

/** Stamps the type on an entry coming back from an endpoint (so old servers' rows become explicit expenses). */
export function withEntryType<T extends { type?: EntryType | string | null }>(e: T, type: EntryType): T & { type: EntryType } {
  return { ...e, type }
}

// ---------- Ownership (personal or organizational) ----------

export const OWNERSHIPS: readonly Ownership[] = ['personal', 'organizational']

/** English keys: the place that shows one calls `t(label)`. */
export const OWNERSHIP_LABEL: Record<Ownership, string> = { personal: tx('Personal'), organizational: tx('Organizational') }

export const isOwnership = (v: unknown): v is Ownership => v === 'personal' || v === 'organizational'

/** A business workspace's money is the organization's; an individual's is their own. */
export function defaultOwnership(accountType: string | undefined | null): Ownership {
  return accountType === 'business' ? 'organizational' : 'personal'
}

/** The entry's ownership. Older servers (and rows saved before the feature) omit it: the account type decides. */
export function ownershipOf(e: { ownership?: Ownership | string | null }, accountType: string | undefined | null): Ownership {
  return isOwnership(e.ownership) ? e.ownership : defaultOwnership(accountType)
}

/** The "My ..." views' filter: everything, or one ownership. */
export type OwnershipFilter = 'all' | Ownership

/** Reads `?ownership=`. Anything unknown means All. */
export function parseOwnershipFilter(raw: string | null | undefined): OwnershipFilter {
  return isOwnership(raw) ? raw : 'all'
}

/** Team views only ever hold the organization's money: a colleague's personal entry is dropped here even if a server sent it. */
export function organizationalOnly<T extends { ownership?: Ownership | string | null }>(items: readonly T[]): T[] {
  return items.filter((e) => ownershipOf(e, 'business') === 'organizational')
}

// ---------- Categories ----------

export function categoriesFor(type: EntryType): readonly string[] {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
}

export function isCategoryOf(type: EntryType, category: string | undefined): boolean {
  return !!category && categoriesFor(type).includes(category)
}

/** Drops filter categories that don't belong to this type (e.g. after switching My expenses -> My income). */
export function keepCategories(type: EntryType, categories: readonly string[]): string[] {
  return categories.filter((c) => isCategoryOf(type, c))
}

// ---------- Views ----------

export type AccountView = 'my-expenses' | 'my-income' | 'team-expenses' | 'team-income'
export type AccountScope = 'mine' | 'team'

export const ACCOUNT_VIEWS: readonly { id: AccountView; type: EntryType; scope: AccountScope; label: string }[] = [
  { id: 'my-expenses', type: 'expense', scope: 'mine', label: tx('My expenses') },
  { id: 'my-income', type: 'income', scope: 'mine', label: tx('My income') },
  { id: 'team-expenses', type: 'expense', scope: 'team', label: tx('Team expenses') },
  { id: 'team-income', type: 'income', scope: 'team', label: tx('Team income') },
]

export const DEFAULT_VIEW: AccountView = 'my-expenses'

/** Team views: business account AND the `expense.view_all` permission (covers team income too). */
export function canSeeTeam(accountType: string | undefined, hasViewAll: boolean): boolean {
  return accountType === 'business' && hasViewAll
}

export function availableViews(canTeam: boolean) {
  return ACCOUNT_VIEWS.filter((v) => v.scope === 'mine' || canTeam)
}

/** Reads `?view=`. Anything unknown, or a team view the user may not see, falls back to My expenses. */
export function parseView(raw: string | null | undefined, canTeam: boolean): AccountView {
  const hit = availableViews(canTeam).find((v) => v.id === raw)
  return hit ? hit.id : DEFAULT_VIEW
}

export function viewInfo(view: AccountView) {
  return { ...(ACCOUNT_VIEWS.find((v) => v.id === view) ?? ACCOUNT_VIEWS[0]) }
}

export function viewFor(type: EntryType, scope: AccountScope): AccountView {
  return ACCOUNT_VIEWS.find((v) => v.type === type && v.scope === scope)!.id
}

// ---------- Wording ----------

export interface EntryCopy {
  /** "expense" / "income" */
  noun: string
  nouns: string
  addLabel: string
  editTitle: string
  deleteTitle: string
  deleted: string
  totalLabel: string
  chartTitle: string
  trendSeries: string
  emptyNone: string
  emptyHint: string
  emptyTeamHint: string
  teamNote: string
  offlineNote: string
  noTeamRange: string
  subtitle: string
}

export const ENTRY_COPY: Record<EntryType, EntryCopy> = {
  expense: {
    noun: 'expense',
    nouns: 'expenses',
    addLabel: tx('Add expense'),
    editTitle: tx('Edit expense'),
    deleteTitle: tx('Delete this expense?'),
    deleted: tx('Expense deleted'),
    totalLabel: tx('Total spent'),
    chartTitle: tx('Spending'),
    trendSeries: tx('Spent'),
    emptyNone: tx('No expenses'),
    emptyHint: tx('Type something like “Spent 450 on a cab” above, or use the voice assistant.'),
    emptyTeamHint: tx('Nobody in the team has logged expenses for these filters.'),
    teamNote: tx('Team view is read-only — only the person who logged an expense can change it.'),
    offlineNote: tx('You’re offline — showing expenses saved on this device.'),
    noTeamRange: tx('No team expenses in this range'),
    subtitle: tx('Your rough book — just say or type what you spent.'),
  },
  income: {
    noun: 'income',
    nouns: 'income',
    addLabel: tx('Add income'),
    editTitle: tx('Edit income'),
    deleteTitle: tx('Delete this income entry?'),
    deleted: tx('Income deleted'),
    totalLabel: tx('Total income'),
    chartTitle: tx('Income'),
    trendSeries: tx('Received'),
    emptyNone: tx('No income recorded yet'),
    emptyHint: tx('Use “Add income” to record money you received, such as salary or a client payment.'),
    emptyTeamHint: tx('Nobody in the team has recorded income for these filters.'),
    teamNote: tx('Team view is read-only — only the person who recorded an income entry can change it.'),
    offlineNote: tx('You’re offline — showing income saved on this device.'),
    noTeamRange: tx('No team income in this range'),
    subtitle: tx('Money you received — salary, client payments, refunds and more.'),
  },
}

export const INCOME_UNAVAILABLE_MESSAGE = tx('Income isn’t available on this server yet.')

// ---------- Income availability ----------

/**
 * 404 = an older server without `/income*`; 503 FEATURE_UNAVAILABLE = the database isn't migrated yet.
 * Only apply this to list/summary/create (a 404 on PATCH/DELETE of an id just means the entry is gone).
 */
export function isIncomeUnavailable(err: unknown): boolean {
  const e = err as { status?: number; code?: string } | null | undefined
  return !!e && (e.status === 404 || e.code === 'FEATURE_UNAVAILABLE')
}

// ---------- Offline cache / pending overlay filtering ----------

/** Same filters the server applies, for the IndexedDB cache and unsynced entries. Type is always enforced. */
export function filterEntriesLocally(list: readonly Expense[], q: ExpenseQuery, type: EntryType, accountType?: string): Expense[] {
  let out = onlyType(list, type)
  if (q.ownership) out = out.filter((e) => ownershipOf(e, accountType) === q.ownership)
  if (q.from) out = out.filter((e) => e.spentOn >= q.from!)
  if (q.to) out = out.filter((e) => e.spentOn <= q.to!)
  const cats = q.category?.length ? keepCategories(type, q.category) : undefined
  if (q.category?.length) out = out.filter((e) => cats!.includes(e.category))
  if (q.q) {
    const s = q.q.toLowerCase()
    out = out.filter((e) => e.description.toLowerCase().includes(s) || e.merchant?.toLowerCase().includes(s))
  }
  return [...out].sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt))
}

// ---------- Totals / grouping ----------

export const sumAmounts = (xs: readonly { amount: number }[]) => Math.round(xs.reduce((a, e) => a + e.amount, 0) * 100) / 100

export interface CurrencyTotal {
  currency: string
  total: number
  count: number
}

/**
 * Entries in one currency, i.e. the only ones that may be added together. Amounts in different currencies are never summed:
 * the workspace currency drives every total, chart and card (same rule as the server summary).
 */
export const inCurrency = <T extends { currency: string }>(items: readonly T[], currency: string): T[] => items.filter((e) => e.currency === currency)

/** Per-currency totals of `items`, the workspace `primary` currency first (always present, 0 when empty), then the others A-Z. */
export function currencyTotals(items: readonly { amount: number; currency: string }[], primary: string): CurrencyTotal[] {
  const map = new Map<string, { sum: number; count: number }>([[primary, { sum: 0, count: 0 }]])
  for (const e of items) {
    const row = map.get(e.currency) ?? { sum: 0, count: 0 }
    row.sum += e.amount
    row.count++
    map.set(e.currency, row)
  }
  const rows = [...map.entries()].map(([currency, r]) => ({ currency, total: Math.round(r.sum * 100) / 100, count: r.count }))
  return [rows[0], ...rows.slice(1).sort((a, b) => a.currency.localeCompare(b.currency))]
}

/** The non-primary currencies of `items`, A-Z. */
export const otherCurrencyTotals = (items: readonly { amount: number; currency: string }[], primary: string): CurrencyTotal[] => currencyTotals(items, primary).slice(1)

export function groupByDay<T extends { spentOn: string }>(items: readonly T[]): [string, T[]][] {
  const map = new Map<string, T[]>()
  for (const e of items) map.set(e.spentOn, [...(map.get(e.spentOn) ?? []), e])
  return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]))
}

// ---------- CSV ----------

export type CsvCell = string | number | undefined

export const CSV_HEADER_BASE = [tx('Type'), tx('Date'), tx('Category'), tx('Description'), tx('Merchant'), tx('Payment'), tx('Amount'), tx('Currency'), tx('Source'), tx('Synced')] as const

type Translate = (key: string) => string
const same: Translate = (k) => k

/** `tr` translates the column titles (the active interface language); without it the headers are English. */
export function csvHeader(team: boolean, tr: Translate = same): string[] {
  const h: string[] = CSV_HEADER_BASE.map((c) => tr(c))
  if (team) h.splice(2, 0, tr(tx('Member')))
  return h
}

export function csvRows(items: readonly Expense[], opts: { team: boolean; categoryLabel: (type: EntryType, category: string) => string; sourceLabel: (source: Expense['source']) => string; tr?: Translate }): CsvCell[][] {
  const tr = opts.tr ?? same
  return items.map((e) => {
    const type = entryType(e)
    return [tr(type === 'income' ? tx('Income') : tx('Expense')), e.spentOn, ...(opts.team ? [e.userName ?? ''] : []), opts.categoryLabel(type, e.category), e.description, e.merchant, e.paymentMethod, e.amount, e.currency, opts.sourceLabel(e.source), tr(e.pendingSync ? tx('No') : tx('Yes'))]
  })
}

/** e.g. `my-income-2026-11-01-to-2026-11-23.csv` */
export function csvFilename(view: AccountView, from: string, to: string): string {
  return `${view}-${from}-to-${to}.csv`
}

/** RFC 4180 escaping. */
export function csvEscape(v: CsvCell): string {
  const s = v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: readonly CsvCell[][]): string {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n')
}
