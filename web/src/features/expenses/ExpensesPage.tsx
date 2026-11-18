import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CalendarDays, CloudOff, Download, Link2, Pencil, Search, Trash2, Wallet } from 'lucide-react'
import { endOfDay, format, isToday, isYesterday, parseISO, startOfMonth, startOfWeek, subDays } from 'date-fns'
import type * as C from '@/api/contracts'
import { expenseApi } from '@/api/services'
import { ChartCard, ChartLegend, StatusDonut, TrendChart } from '@/components/charts'
import { CategoryIcon, EXPENSE_CATEGORY_OPTIONS, EXPENSE_META, SOURCE_LABEL } from '@/components/expenses/expenseMeta'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Segmented, Skeleton, StatCard, Tabs } from '@/components/ui/primitives'
import { MultiSelect } from '@/features/admin/components/MultiSelect'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { fmtMoney, fmtMoneyCompact, fmtYmd, todayYmd } from '@/lib/money'
import { useAuthStore, usePermission } from '@/store/authStore'
import { expenseCommands, fetchExpenses, useExpenseStore } from '@/store/expenseStore'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import type { Expense, ExpenseCategory } from '@/types/models'
import { ExpenseFormModal } from './ExpenseFormModal'
import { QuickAddExpense } from './QuickAddExpense'

type Preset = 'week' | 'month' | '30d' | 'custom'
type Scope = 'mine' | 'team'

const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

function rangeFor(preset: Preset, custom: { from: string; to: string }) {
  const today = new Date()
  switch (preset) {
    case 'week':
      return { from: ymd(startOfWeek(today, { weekStartsOn: 1 })), to: ymd(today) }
    case 'month':
      return { from: ymd(startOfMonth(today)), to: ymd(today) }
    case '30d':
      return { from: ymd(subDays(today, 29)), to: ymd(today) }
    default:
      return { from: custom.from || ymd(subDays(today, 29)), to: custom.to || ymd(today) }
  }
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}

const sum = (xs: Expense[]) => Math.round(xs.reduce((a, e) => a + e.amount, 0) * 100) / 100

function dayLabel(d: string) {
  const date = parseISO(d)
  if (isToday(date)) return 'Today'
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'EEE, d MMM yyyy')
}

function downloadCsv(filename: string, rows: (string | number | undefined)[][]) {
  const esc = (v: string | number | undefined) => {
    const s = v === undefined ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  // BOM so Excel opens UTF-8 (₹, names) correctly.
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ExpensesPage() {
  const user = useAuthStore((s) => s.user)
  const org = useAuthStore((s) => s.organization)
  const currency = org?.currency ?? 'INR'
  const canTeam = usePermission('expense.view_all') && user?.accountType === 'business'
  const revision = useExpenseStore((s) => s.revision)
  const people = useLookupStore((s) => s.people)

  const [scope, setScope] = useState<Scope>('mine')
  const [preset, setPreset] = useState<Preset>('month')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [cats, setCats] = useState<string[]>([])
  const [members, setMembers] = useState<string[]>([])
  const [qInput, setQInput] = useState('')
  const q = useDebounced(qInput.trim())
  const [modal, setModal] = useState<{ expense?: Expense; prefill?: { description: string } }>()
  const [deleting, setDeleting] = useState<Expense>()
  const [busyDelete, setBusyDelete] = useState(false)

  useEffect(() => {
    if (canTeam) void useLookupStore.getState().load()
  }, [canTeam])

  const team = scope === 'team' && canTeam
  const range = rangeFor(preset, custom)
  const customInvalid = preset === 'custom' && !!custom.from && !!custom.to && custom.from > custom.to
  const query: C.ExpenseQuery = {
    scope: team ? 'team' : 'mine',
    from: range.from,
    to: range.to,
    category: cats.length ? cats : undefined,
    userId: team && members.length ? members : undefined,
    q: q || undefined,
  }
  const queryKey = JSON.stringify(query)

  const list = useAsync(() => (customInvalid ? Promise.resolve({ items: [] as Expense[], fromCache: false }) : fetchExpenses(query)), [queryKey, revision, customInvalid])

  // Overview (summary cards + 30-day trend) is independent of the filters.
  const today = new Date()
  const overviewFrom = ymd(new Date(Math.min(+startOfWeek(today, { weekStartsOn: 1 }), +startOfMonth(today), +subDays(today, 29))))
  const overview = useAsync(() => fetchExpenses({ scope: team ? 'team' : 'mine', from: overviewFrom, to: ymd(endOfDay(today)) }), [team, revision, overviewFrom])

  // Team: per-member totals come from the server summary for the filtered range.
  const teamSummary = useAsync(() => (team && !customInvalid ? expenseApi.summary(query) : Promise.resolve(undefined as C.ExpenseSummaryResponse | undefined)), [team, queryKey, revision, customInvalid])

  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const ov = useMemo(() => overview.data?.items ?? [], [overview.data])

  const cards = useMemo(() => {
    const t = todayYmd()
    const w = ymd(startOfWeek(new Date(), { weekStartsOn: 1 }))
    const m = ymd(startOfMonth(new Date()))
    const pick = (from: string) => ov.filter((e) => e.spentOn >= from && e.spentOn <= t)
    return { today: pick(t), week: pick(w), month: pick(m) }
  }, [ov])

  const trend = useMemo(() => {
    const days = Array.from({ length: 30 }, (_, i) => ymd(subDays(new Date(), 29 - i)))
    return days.map((date) => ({ date, total: sum(ov.filter((e) => e.spentOn === date)) }))
  }, [ov])

  const byCategory = useMemo(() => {
    const rows = (Object.keys(EXPENSE_META) as ExpenseCategory[])
      .map((c) => {
        const xs = items.filter((e) => e.category === c)
        return { category: c, name: EXPENSE_META[c].label, value: sum(xs), count: xs.length, color: EXPENSE_META[c].color }
      })
      .filter((r) => r.count > 0)
    return rows.sort((a, b) => b.value - a.value)
  }, [items])

  const groups = useMemo(() => {
    const map = new Map<string, Expense[]>()
    for (const e of items) map.set(e.spentOn, [...(map.get(e.spentOn) ?? []), e])
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]))
  }, [items])

  const total = sum(items)
  const mixedCurrency = new Set(items.map((e) => e.currency)).size > 1
  const fromCache = list.data?.fromCache

  const exportCsv = () => {
    const header = ['Date', ...(team ? ['Member'] : []), 'Category', 'Description', 'Merchant', 'Payment', 'Amount', 'Currency', 'Source', 'Synced']
    const rows = items.map((e) => [e.spentOn, ...(team ? [e.userName ?? ''] : []), EXPENSE_META[e.category]?.label ?? e.category, e.description, e.merchant, e.paymentMethod, e.amount, e.currency, SOURCE_LABEL[e.source], e.pendingSync ? 'No' : 'Yes'])
    downloadCsv(`expenses-${team ? 'team-' : ''}${range.from}-to-${range.to}.csv`, [header, ...rows])
  }

  const remove = async () => {
    if (!deleting) return
    setBusyDelete(true)
    try {
      await expenseCommands.remove(deleting)
      toast({ kind: 'success', title: 'Expense deleted' })
      setDeleting(undefined)
    } catch (e) {
      toast({ kind: 'error', title: 'Couldn’t delete the expense', body: (e as Error).message })
    } finally {
      setBusyDelete(false)
    }
  }

  const presetLabel = { week: 'this week', month: 'this month', '30d': 'the last 30 days', custom: `${fmtYmd(range.from, 'd MMM')} – ${fmtYmd(range.to, 'd MMM yyyy')}` }[preset]

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Expenses"
        subtitle="Your rough book — just say or type what you spent."
        actions={
          <Button variant="secondary" icon={<Download className="h-4 w-4" aria-hidden />} onClick={exportCsv} disabled={!items.length}>
            Export CSV
          </Button>
        }
      />

      {canTeam && (
        <Tabs
          value={scope}
          onChange={(v) => {
            setScope(v)
            setMembers([])
          }}
          tabs={[
            { value: 'mine', label: 'My expenses' },
            { value: 'team', label: 'Team' },
          ]}
        />
      )}

      {!team && <QuickAddExpense currency={currency} onManual={(prefill) => setModal({ prefill })} />}
      {team && <p className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info">Team view is read-only — only the person who logged an expense can change it.</p>}

      {fromCache && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          <CloudOff className="h-4 w-4 shrink-0" aria-hidden />
          You’re offline — showing expenses saved on this device.
        </p>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(
          [
            ['Today', cards.today],
            ['This week', cards.week],
            ['This month', cards.month],
          ] as const
        ).map(([label, xs]) =>
          overview.loading && !overview.data ? (
            <Skeleton key={label} className="h-20" />
          ) : (
            <StatCard key={label} label={label} value={fmtMoney(sum(xs), currency)} hint={`${xs.length} entr${xs.length === 1 ? 'y' : 'ies'}`} icon={<Wallet className="h-5 w-5" aria-hidden />} tone={label === 'Today' ? 'brand' : 'neutral'} />
          ),
        )}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays className="h-4 w-4 text-subtle" aria-hidden />
            <div className="max-w-full overflow-x-auto">
              <Segmented
                label="Date range"
                value={preset}
                onChange={setPreset}
                options={[
                  { value: 'week', label: 'This week' },
                  { value: 'month', label: 'This month' },
                  { value: '30d', label: 'Last 30 days' },
                  { value: 'custom', label: 'Custom' },
                ]}
              />
            </div>
          </div>
          {preset === 'custom' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input type="date" label="From" max={custom.to || todayYmd()} value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} error={customInvalid ? 'Start must be before the end' : undefined} />
              <Input type="date" label="To" min={custom.from || undefined} max={todayYmd()} value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
            </div>
          )}
          <div className={cn('grid gap-3', team ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
            <Input label="Search" placeholder="Description or merchant" value={qInput} onChange={(e) => setQInput(e.target.value)} leading={<Search className="h-4 w-4" aria-hidden />} />
            <MultiSelect label="Categories" options={EXPENSE_CATEGORY_OPTIONS.map((o) => ({ ...o, color: EXPENSE_META[o.value].color }))} value={cats} onChange={setCats} />
            {team && <MultiSelect label="Members" options={people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.name, color: p.avatarColor }))} value={members} onChange={setMembers} />}
          </div>
        </div>
      </Card>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-5">
        <ChartCard
          className="lg:col-span-2"
          title="By category"
          subtitle={`Spending ${presetLabel}`}
          summary={byCategory.length ? `Spending by category for ${presetLabel}: ${byCategory.map((r) => `${r.name} ${fmtMoney(r.value, currency)}`).join(', ')}.` : `No expenses for ${presetLabel}.`}
          height={200}
          footer={<ChartLegend items={byCategory.map((r) => ({ label: r.name, color: r.color, value: fmtMoney(r.value, currency) }))} />}
        >
          <StatusDonut data={byCategory.map((r) => ({ name: r.name, value: r.value, color: r.color }))} center={fmtMoneyCompact(total, currency)} centerLabel={`${items.length} entries`} />
        </ChartCard>
        <ChartCard
          className="lg:col-span-3"
          title="Daily trend"
          subtitle="Last 30 days"
          summary={`Daily spending over the last 30 days. Total ${fmtMoney(sum(ov.filter((e) => e.spentOn >= trend[0].date)), currency)}; highest day ${(() => {
            const max = [...trend].sort((a, b) => b.total - a.total)[0]
            return max && max.total ? `${fmtYmd(max.date, 'd MMM')} at ${fmtMoney(max.total, currency)}` : 'none'
          })()}.`}
          height={200}
        >
          <TrendChart data={trend} xKey="date" series={[{ key: 'total', label: 'Spent', color: 'var(--brand)' }]} xFormatter={(v) => fmtYmd(v, 'd MMM')} yFormatter={(v) => fmtMoneyCompact(v, currency)} />
        </ChartCard>
      </div>

      {team && <MemberTotals summary={teamSummary.data} loading={teamSummary.loading} error={teamSummary.error} currency={currency} />}

      {/* List */}
      <section aria-labelledby="expense-list-h">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="expense-list-h" className="text-base font-semibold text-fg">
            {team ? 'Team entries' : 'Entries'}
          </h2>
          <p className="text-sm text-muted" aria-live="polite">
            {items.length} entr{items.length === 1 ? 'y' : 'ies'} · <span className="font-medium text-fg tabular-nums">{fmtMoney(total, currency)}</span>
            {mixedCurrency && <span className="text-xs text-subtle"> (mixed currencies)</span>}
          </p>
        </div>
        {list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={() => void list.reload()} />
        ) : !list.data ? (
          <Card className="p-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="mb-2 h-14" />
            ))}
          </Card>
        ) : items.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Wallet className="h-6 w-6" aria-hidden />}
              title={q || cats.length || members.length ? 'No expenses match' : `No expenses ${presetLabel}`}
              body={team ? 'Nobody in the team has logged expenses for these filters.' : 'Type something like “Spent 450 on a cab” above, or use the voice assistant.'}
            />
          </Card>
        ) : (
          <div className={cn('flex flex-col gap-4', list.loading && 'opacity-70')}>
            {groups.map(([day, xs]) => (
              <Card key={day} className="overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs font-medium text-muted">
                  <h3>{dayLabel(day)}</h3>
                  <span className="tabular-nums">{fmtMoney(sum(xs), currency)}</span>
                </div>
                <ul className="divide-y divide-border">
                  {xs.map((e) => (
                    <ExpenseRow key={e.id} e={e} team={team} mine={e.userId === user?.id} onEdit={() => setModal({ expense: e })} onDelete={() => setDeleting(e)} />
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </section>

      <ExpenseFormModal open={!!modal} expense={modal?.expense} prefill={modal?.prefill} defaultCurrency={currency} onClose={() => setModal(undefined)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        onConfirm={() => void remove()}
        loading={busyDelete}
        danger
        title="Delete this expense?"
        confirmLabel="Delete"
        body={deleting ? `“${deleting.description}” (${fmtMoney(deleting.amount, deleting.currency)}) will be removed permanently.` : ''}
      />
    </div>
  )
}

function ExpenseRow({ e, team, mine, onEdit, onDelete }: { e: Expense; team: boolean; mine: boolean; onEdit: () => void; onDelete: () => void }) {
  const meta = EXPENSE_META[e.category] ?? EXPENSE_META.other
  const editable = mine && !team
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <CategoryIcon category={e.category} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{e.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
          {team && e.userName && <span className="font-medium text-muted">{e.userName}</span>}
          <span>{meta.label}</span>
          {e.merchant && <span>· {e.merchant}</span>}
          {e.paymentMethod && <span>· {e.paymentMethod}</span>}
          <Badge className="py-0">{SOURCE_LABEL[e.source]}</Badge>
          {e.pendingSync && (
            <Badge tone="warning" className="py-0">
              <CloudOff className="h-3 w-3" aria-hidden /> Waiting to sync
            </Badge>
          )}
          {e.taskId && !e.taskId.startsWith('local_') && (
            <Link to={`/app/tasks/${e.taskId}`} className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0 text-brand-strong hover:underline">
              <Link2 className="h-3 w-3" aria-hidden /> Linked task
            </Link>
          )}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-sm font-semibold text-fg tabular-nums">{fmtMoney(e.amount, e.currency)}</span>
        {editable && (
          <span className="flex gap-0.5">
            {!e.pendingSync && (
              <button type="button" onClick={onEdit} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand" aria-label={`Edit ${e.description}`}>
                <Pencil className="h-4 w-4" aria-hidden />
              </button>
            )}
            <button type="button" onClick={onDelete} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand" aria-label={`Delete ${e.description}`}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </span>
        )}
      </div>
    </li>
  )
}

function MemberTotals({ summary, loading, error, currency }: { summary?: C.ExpenseSummaryResponse; loading: boolean; error?: Error; currency: string }) {
  const rows = summary?.byUser ?? []
  const max = Math.max(1, ...rows.map((r) => r.total))
  return (
    <Card>
      <CardHeader title="Per-member totals" subtitle="For the selected range and filters" />
      {error && !summary ? (
        <div className="p-4">
          <ErrorState error={error} />
        </div>
      ) : loading && !summary ? (
        <div className="p-4">
          <Skeleton className="h-24" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="No team expenses in this range" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Member</th>
                <th className="px-3 py-2 text-right font-medium">Entries</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 font-medium">
                  <span className="sr-only">Share</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5 font-medium text-fg">{r.name}</td>
                  <td className="px-3 py-2.5 text-right text-muted tabular-nums">{r.count}</td>
                  <td className="px-3 py-2.5 text-right font-medium text-fg tabular-nums">{fmtMoney(r.total, summary?.currency ?? currency)}</td>
                  <td className="w-1/3 px-4 py-2.5">
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <div className="h-full rounded-full bg-brand" style={{ width: `${(r.total / max) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
