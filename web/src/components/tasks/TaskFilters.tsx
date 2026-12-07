import { useEffect, useState } from 'react'
import { endOfDay, startOfDay } from 'date-fns'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import type { TaskQuery } from '@/api/contracts'
import type { Priority, TaskStatus } from '@/types/models'
import { Button, Input, Segmented, Select } from '@/components/ui/primitives'
import { cn, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format'
import { useTaskKind } from '@/hooks/useTaskKind'
import { TASK_KIND_LABEL, TASK_KINDS, legacyScopeFor, type TaskKind } from '@/lib/taskKind'
import { useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useUiStore } from '@/store/uiStore'
import { useT, tx } from '@/i18n'

// URL search params used by the task list. Kept here so links elsewhere can build them.
//   q, status (repeat), priority (repeat), category, assignee, from, to (yyyy-MM-dd), sort
//   kind = individual | organizational (every account; a mode, not a filter). Legacy `scope` = mine | assigned | org
//   is still read: it means the organizational list.
const FILTER_KEYS = ['q', 'status', 'priority', 'category', 'assignee', 'scope', 'from', 'to', 'sort'] as const

const STATUSES: TaskStatus[] = ['pending', 'in_progress', 'overdue', 'completed']
const PRIORITIES: Priority[] = ['high', 'medium', 'low']
type Sort = NonNullable<TaskQuery['sort']>

export interface TaskParamContext {
  /** Resolved kind (see useTaskKind); undefined only for lists that are not split by kind. */
  kind?: TaskKind
  canViewAll?: boolean
}

export function parseTaskParams(sp: URLSearchParams, ctx: TaskParamContext = {}): TaskQuery {
  const list = <T extends string>(k: string, allowed: readonly T[]) => {
    const v = sp.getAll(k).flatMap((x) => x.split(',')).filter((x): x is T => (allowed as readonly string[]).includes(x))
    return v.length ? v : undefined
  }
  const from = sp.get('from')
  const to = sp.get('to')
  const scope = sp.get('scope')
  const sort = sp.get('sort') as Sort | null
  return {
    q: sp.get('q') || undefined,
    status: list('status', STATUSES),
    priority: list('priority', PRIORITIES),
    categoryId: sp.get('category') ? [sp.get('category')!] : undefined,
    assigneeId: sp.get('assignee') ? [sp.get('assignee')!] : undefined,
    // `kind` plus the matching legacy `scope` (older servers ignore `kind`; newer ones ignore `scope` when `kind` is set).
    kind: ctx.kind,
    scope: ctx.kind ? legacyScopeFor(ctx.kind, !!ctx.canViewAll) : scope === 'mine' || scope === 'assigned' || scope === 'org' ? scope : 'mine',
    dueFrom: from ? startOfDay(new Date(`${from}T00:00`)).toISOString() : undefined,
    dueTo: to ? endOfDay(new Date(`${to}T00:00`)).toISOString() : undefined,
    sort: sort && ['dueAt', '-dueAt', 'priority', '-updatedAt', 'createdAt', '-createdAt'].includes(sort) ? sort : DEFAULT_SORT,
  }
}

/** Number of applied filters. The kind buttons (and the legacy `scope`, which maps onto them) are a mode, not a filter. */
export function activeFilterCount(sp: URLSearchParams) {
  return FILTER_KEYS.filter((k) => k !== 'sort' && k !== 'scope' && sp.getAll(k).some(Boolean)).length
}

function Chip({ active, onClick, children, tone }: { active: boolean; onClick: () => void; children: React.ReactNode; tone?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
        active ? 'border-brand bg-brand-soft text-brand-strong' : 'border-border bg-surface text-muted hover:border-border-strong hover:text-fg',
      )}
    >
      {tone && <span className="h-1.5 w-1.5 rounded-full" style={{ background: tone }} aria-hidden />}
      {children}
    </button>
  )
}

/** Earliest deadline first: the Tasks list opens by what is due next, grouped by due day like a chat. */
export const DEFAULT_SORT: Sort = 'dueAt'

/** What "no status chosen" shows in the Tasks list: everything still open. Completed work is one tap away (the double tick). */
export const OPEN_STATUSES: TaskStatus[] = ['pending', 'in_progress', 'overdue']

/** True when the list is showing completed tasks only (the double-tick button, or the Completed status chip alone). */
export function showingCompletedOnly(sp: URLSearchParams): boolean {
  const s = sp.getAll('status').flatMap((x) => x.split(',')).filter(Boolean)
  return s.length === 1 && s[0] === 'completed'
}

const SORT_OPTIONS = [
  { value: 'dueAt', label: tx('Sort: Due date'), short: tx('Due date') },
  { value: '-createdAt', label: tx('Sort: Newest first'), short: tx('Newest first') },
  { value: 'priority', label: tx('Sort: Priority'), short: tx('Priority') },
  { value: '-updatedAt', label: tx('Sort: Recently updated'), short: tx('Recently updated') },
]

const PRIORITY_COLOR: Record<Priority, string> = { high: 'var(--danger)', medium: 'var(--warning)', low: 'var(--info)' }
const STATUS_COLOR: Record<TaskStatus, string> = { pending: 'var(--subtle)', in_progress: 'var(--info)', overdue: 'var(--danger)', completed: 'var(--success)' }

export function TaskFilters({
  params,
  setParams,
  resultCount,
  loading,
  hideDueRange,
  afterSearch,
}: {
  params: URLSearchParams
  setParams: (next: URLSearchParams) => void
  resultCount?: number
  loading?: boolean
  hideDueRange?: boolean
  /** Rendered between the search row and the filter panel (the List / Board / Calendar switch). */
  afterSearch?: React.ReactNode
}) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const kind = useTaskKind(params)
  const setTaskKind = useUiStore((s) => s.setTaskKind)
  const categories = useLookupStore((s) => s.categories)
  const people = useLookupStore((s) => s.people)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState(params.get('q') ?? '')

  const update = (mut: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params)
    mut(next)
    setParams(next)
  }
  const set = (k: string, v?: string) => update((p) => (v ? p.set(k, v) : p.delete(k)))
  const toggle = (k: string, v: string) =>
    update((p) => {
      const cur = p.getAll(k).flatMap((x) => x.split(',')).filter(Boolean)
      const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]
      p.delete(k)
      next.forEach((x) => p.append(k, x))
    })

  // Debounce search → URL.
  const urlQ = params.get('q') ?? ''
  useEffect(() => setQ(urlQ), [urlQ])
  useEffect(() => {
    if (q === urlQ) return
    const timer = setTimeout(() => set('q', q.trim() || undefined), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const statuses = params.getAll('status').flatMap((x) => x.split(','))
  const priorities = params.getAll('priority').flatMap((x) => x.split(','))
  const isBusiness = user?.accountType === 'business'
  const count = activeFilterCount(params)

  // Choosing a kind is remembered and written to the URL (replacing any legacy ?scope). Clearing filters keeps the kind in effect.
  const chooseKind = (k: TaskKind) => {
    setTaskKind(k)
    update((p) => {
      p.delete('scope')
      p.set('kind', k)
    })
  }
  const clear = () =>
    update((p) => {
      FILTER_KEYS.forEach((k) => k !== 'sort' && p.delete(k))
      if (kind) p.set('kind', kind)
    })

  return (
    <section aria-label={t('Task filters')} className="mb-3 space-y-2">
      {/* Top row: Individual vs Organizational (every account). */}
      {kind && (
        <Segmented<TaskKind>
          label={t('Task kind')}
          value={kind}
          onChange={chooseKind}
          fullWidthOnMobile
          options={TASK_KINDS.map((k) => ({ value: k, label: t(TASK_KIND_LABEL[k]) }))}
        />
      )}

      {/* Search stays on one slim line; sort sits beside it on wider screens (inside the filter panel on phones). */}
      <div className="flex items-center gap-2">
        <Input
          aria-label={t('Search tasks')}
          type="search"
          placeholder={t('Search by title, number or tag…')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          leading={<Search className="h-4 w-4" />}
          className="h-9! truncate"
          wrapperClassName="min-w-0 flex-1"
        />
        <Select
          aria-label={t('Sort tasks')}
          value={params.get('sort') ?? DEFAULT_SORT}
          onChange={(e) => set('sort', e.target.value === DEFAULT_SORT ? undefined : e.target.value)}
          options={SORT_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
          className="h-9!"
          wrapperClassName="hidden w-52 sm:block"
        />
        <Button variant="secondary" size="sm" className="h-9 shrink-0 sm:hidden" aria-expanded={open} aria-controls="task-filter-panel" onClick={() => setOpen((o) => !o)} icon={<SlidersHorizontal className="h-4 w-4" />}>
          {count ? t('Filters ({count})', { count }) : t('Filters')}
        </Button>
      </div>

      {afterSearch}

      <div id="task-filter-panel" className={cn('flex-col gap-3 rounded-xl border border-border bg-surface p-3 sm:flex', open ? 'flex' : 'hidden')}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="group" aria-label={t('Filter by status')} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-subtle">{t('Status')}</span>
            {STATUSES.map((s) => (
              <Chip key={s} active={statuses.includes(s)} onClick={() => toggle('status', s)} tone={STATUS_COLOR[s]}>
                {STATUS_LABEL[s]}
              </Chip>
            ))}
          </div>
          <div role="group" aria-label={t('Filter by priority')} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-subtle">{t('Priority')}</span>
            {PRIORITIES.map((p) => (
              <Chip key={p} active={priorities.includes(p)} onClick={() => toggle('priority', p)} tone={PRIORITY_COLOR[p]}>
                {PRIORITY_LABEL[p]}
              </Chip>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label={t('Sort by')}
            value={params.get('sort') ?? DEFAULT_SORT}
            onChange={(e) => set('sort', e.target.value === DEFAULT_SORT ? undefined : e.target.value)}
            options={SORT_OPTIONS.map((o) => ({ value: o.value, label: t(o.short) }))}
            wrapperClassName="sm:hidden"
          />
          <Select
            label={t('Category')}
            value={params.get('category') ?? ''}
            onChange={(e) => set('category', e.target.value || undefined)}
            placeholder={t('All categories')}
            options={categories.filter((c) => c.active || c.id === params.get('category')).map((c) => ({ value: c.id, label: c.name }))}
          />
          {isBusiness && people.length > 1 && (
            <Select
              label={t('Assignee')}
              value={params.get('assignee') ?? ''}
              onChange={(e) => set('assignee', e.target.value || undefined)}
              placeholder={t('Anyone')}
              options={people.filter((p) => p.active || p.id === params.get('assignee')).map((p) => ({ value: p.id, label: p.id === user?.id ? t('{name} (me)', { name: p.name }) : p.name }))}
            />
          )}
          {!hideDueRange && (
            <>
              <Input type="date" label={t('Due from')} value={params.get('from') ?? ''} onChange={(e) => set('from', e.target.value || undefined)} max={params.get('to') ?? undefined} />
              <Input type="date" label={t('Due to')} value={params.get('to') ?? ''} onChange={(e) => set('to', e.target.value || undefined)} min={params.get('from') ?? undefined} />
            </>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-sm">
        <p className="text-muted" aria-live="polite">
          {loading && resultCount === undefined ? t('Loading…') : t('{count, plural, one {# task} other {# tasks}}', { count: resultCount ?? 0 })}
          {count > 0 && <span className="text-subtle"> · {t('{count, plural, one {# filter applied} other {# filters applied}}', { count })}</span>}
        </p>
        {count > 0 && (
          <Button variant="ghost" size="sm" onClick={clear} icon={<X className="h-4 w-4" />}>
            {t('Clear filters')}</Button>
        )}
      </div>
    </section>
  )
}
