// Pure rules for the statistics pages (dashboards, insights, reports). No React, no I/O: unit-tested with node --test.
// Imports use relative `.ts` paths (and `import type`) so the node test runner can load this file directly.
import { differenceInHours, eachDayOfInterval, format, startOfWeek, subDays } from 'date-fns'
import type { Task } from '../types/models.ts'

/** Whole numbers with the product's digit grouping: 12,345 / 12,34,567. */
export const fmtNum = (n: number) => n.toLocaleString('en-IN')

/** "1 entry" / "2 entries" / "0 entries". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// ---------- On-time rate ----------

/**
 * The servers answer 100 % (personal stats) or 0 % (reports) when nothing has been completed yet.
 * Neither is a real rate, so the UI shows a dash instead of a green 100 % or a red 0 %.
 */
export const hasOnTimeRate = (completed: number) => completed > 0

export const onTimeText = (rate: number, completed: number) => (hasOnTimeRate(completed) ? `${rate}%` : '—')

export function onTimeTone(rate: number, completed: number): 'neutral' | 'success' | 'warning' | 'danger' {
  if (!hasOnTimeRate(completed)) return 'neutral'
  return rate >= 80 ? 'success' : rate >= 60 ? 'warning' : 'danger'
}

// ---------- Uncategorised tasks ----------
// `byCategory` from the server only lists tasks that HAVE a category, so its slices do not add up to the total.
// The remainder is exact (every task has at most one category), so it is shown as an "Uncategorised" slice.

/**
 * Display text for the rows built here is produced through `tr` (pass the interface translator `t` from useT). The default
 * keeps English so this file stays loadable by the plain-Node test runner (no `@/` alias, no React). `tx` marks keys for extraction.
 */
export type Translator = (key: string, vars?: Record<string, string | number>) => string
const english: Translator = (key, vars) => key.replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? ''))
const tx = (s: string) => s

export const UNCATEGORISED_ID = '__uncategorised__'
export const UNCATEGORISED_COLOR = 'var(--subtle)'

export interface AdminCategoryRow {
  categoryId: string
  name: string
  color: string
  count: number
  overdue: number
}

/** Admin dashboard "Tasks by category": non-empty categories (largest first) plus the Uncategorised remainder last. */
export function adminCategoryRows(rows: readonly AdminCategoryRow[], totals: { total: number; overdue: number }, tr: Translator = english): AdminCategoryRow[] {
  const known = rows.filter((r) => r.count > 0 || r.overdue > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  const count = totals.total - rows.reduce((a, r) => a + r.count, 0)
  const overdue = totals.overdue - rows.reduce((a, r) => a + r.overdue, 0)
  if (count <= 0 && overdue <= 0) return known
  return [...known, { categoryId: UNCATEGORISED_ID, name: tr(tx('Uncategorised')), color: UNCATEGORISED_COLOR, count: Math.max(0, count), overdue: Math.max(0, overdue) }]
}

export interface ReportCategoryRow {
  categoryId: string
  name: string
  assigned: number
  completed: number
  overdue: number
  completionRate: number
}

const pct = (num: number, den: number) => (den ? Math.round((num / den) * 100) : 0)

/** Reports "By category": the server rows plus an Uncategorised row for tasks in the report that have no category. */
export function reportCategoryRows(summary: { total: number; completed: number; overdue: number }, rows: readonly ReportCategoryRow[], tr: Translator = english): ReportCategoryRow[] {
  const assigned = summary.total - rows.reduce((a, r) => a + r.assigned, 0)
  if (assigned <= 0) return [...rows]
  const completed = Math.max(0, summary.completed - rows.reduce((a, r) => a + r.completed, 0))
  const overdue = Math.max(0, summary.overdue - rows.reduce((a, r) => a + r.overdue, 0))
  return [...rows, { categoryId: UNCATEGORISED_ID, name: tr(tx('Uncategorised')), assigned, completed, overdue, completionRate: pct(completed, assigned) }]
}

export interface CategoryBar {
  name: string
  count: number
  color: string
}

/**
 * Insights "Tasks by category": one bar per category, largest first. When there are more than `limit` bars the smallest
 * categories are rolled into one "Other categories" bar so the bars still add up to the number of tasks.
 * Tasks without a category (or whose category is not in the lookup list) are counted together as "Uncategorised".
 */
export function categoryBreakdown(tasks: readonly { categoryId?: string }[], categories: readonly { id: string; name: string; color: string }[], limit = 8, tr: Translator = english): CategoryBar[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const counts = new Map<string, number>()
  let none = 0
  for (const t of tasks) {
    if (t.categoryId && byId.has(t.categoryId)) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1)
    else none++
  }
  const known = [...counts.entries()].map(([id, count]) => ({ name: byId.get(id)!.name, count, color: byId.get(id)!.color })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  const slots = Math.max(1, limit - (none ? 1 : 0))
  let head = known
  const extra: CategoryBar[] = []
  if (known.length > slots) {
    head = known.slice(0, slots - 1)
    const rest = known.slice(slots - 1)
    extra.push({ name: tr(tx('Other categories ({count})'), { count: rest.length }), count: rest.reduce((a, r) => a + r.count, 0), color: UNCATEGORISED_COLOR })
  }
  return [...head, ...extra, ...(none ? [{ name: tr(tx('Uncategorised')), count: none, color: UNCATEGORISED_COLOR }] : [])]
}

// ---------- Turnaround (own tasks) ----------

export interface TurnaroundPoint {
  period: string
  /** null = nothing was completed that week (not "0 hours"). */
  avgHours: number | null
}

const avgRounded = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0)
/** completedAt - createdAt in whole hours, at least 1: the same rule as the server. */
export const turnaroundHours = (t: Pick<Task, 'createdAt' | 'completedAt'>) => Math.max(differenceInHours(new Date(t.completedAt!), new Date(t.createdAt)), 1)

const MONDAY = { weekStartsOn: 1 } as const
/** "Wk 23 Nov": a week is labelled by the Monday it starts on. */
export const weekLabel = (d: Date) => `Wk ${format(startOfWeek(d, MONDAY), 'dd MMM')}`

/**
 * Weekly average turnaround (created -> completed) of the given tasks over the last 30 days, weeks starting on Monday.
 * Pass only the tasks the page is about (the user's own): the report endpoint covers the whole organisation.
 */
export function computeTurnaround(tasks: readonly Task[], now = new Date()): { series: TurnaroundPoint[]; avgHours: number } {
  const since = subDays(now, 30)
  const weeks = Array.from(new Set(eachDayOfInterval({ start: since, end: now }).map(weekLabel)))
  const done = tasks.filter((t) => t.status === 'completed' && t.completedAt && new Date(t.completedAt) >= since && new Date(t.completedAt) <= now)
  return {
    series: weeks.map((w) => {
      const xs = done.filter((t) => weekLabel(new Date(t.completedAt!)) === w).map(turnaroundHours)
      return { period: w, avgHours: xs.length ? avgRounded(xs) : null }
    }),
    avgHours: avgRounded(done.map(turnaroundHours)),
  }
}

/** Server turnaround rows use 0 for "nothing completed in this period": chart them as gaps, not as 0 hours. */
export const turnaroundPoints = (rows: readonly { period: string; avgHours: number }[]): TurnaroundPoint[] => rows.map((r) => ({ period: r.period, avgHours: r.avgHours > 0 ? r.avgHours : null }))

/** "142h" / "6d": axis and tooltip text for an hour count. */
export const fmtHoursShort = (h: number, tr: Translator = english) => (h >= 48 ? tr(tx('{count}d'), { count: Math.round(h / 24) }) : tr(tx('{count}h'), { count: h }))

// ---------- Chart labels ----------

/** Shortens a label to `max` characters with an ellipsis (full text stays available in the tooltip). */
export const shortLabel = (s: string, max: number) => {
  // Cut on grapheme boundaries: slicing UTF-16 units would split Indic letters from their vowel signs / conjuncts.
  const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment)
  return parts.length > max ? `${parts.slice(0, Math.max(1, max - 1)).join('').trimEnd()}…` : s
}

/** Report period keys look like "Wk 23 Nov" / "23 Nov" / "Nov 2026": drop the "Wk " prefix for axis ticks. */
export const periodTick = (p: string) => p.replace(/^Wk\s+/, '')
