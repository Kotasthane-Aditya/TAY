import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CalendarDays, CloudOff, Download, HandCoins, Link2, Pencil, Plus, Search, Trash2, Wallet } from 'lucide-react'
import { endOfDay, format, isToday, isYesterday, parseISO, startOfMonth, startOfWeek, subDays } from 'date-fns'
import type * as C from '@/api/contracts'
import { entryApi } from '@/api/services'
import { ChartCard, ChartLegend, StatusDonut, TrendChart } from '@/components/charts'
import { CategoryIcon } from '@/components/expenses/CategoryIcon'
import { categoryMeta, categoryOptions, SOURCE_LABEL } from '@/components/expenses/categoryMeta'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Segmented, Skeleton, StatCard } from '@/components/ui/primitives'
import { MultiSelect } from '@/features/admin/components/MultiSelect'
import { useAsync } from '@/hooks/useAsync'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import {
  availableViews,
  canSeeTeam,
  categoriesFor,
  csvFilename,
  csvHeader,
  csvRows,
  currencyTotals,
  DEFAULT_VIEW,
  ENTRY_COPY,
  entryType,
  groupByDay,
  INCOME_UNAVAILABLE_MESSAGE,
  inCurrency,
  keepCategories,
  onlyType,
  OWNERSHIP_LABEL,
  ownershipOf,
  parseOwnershipFilter,
  otherCurrencyTotals,
  parseView,
  sumAmounts,
  toCsv,
  viewInfo,
  type AccountView,
  type OwnershipFilter,
} from '@/lib/accounts'
import { cn, fmtPattern } from '@/lib/format'
import { fmtMoney, fmtMoneyCompact, fmtYmd, todayYmd } from '@/lib/money'
import { useAuthStore, usePermission } from '@/store/authStore'
import { expenseCommands, fetchEntries, useExpenseStore } from '@/store/expenseStore'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import type { EntryCategory, EntryType, Expense } from '@/types/models'
import { ExpenseFormModal } from './ExpenseFormModal'
import { QuickAddExpense } from './QuickAddExpense'
import { useT, tx } from '@/i18n'

type Preset = 'week' | 'month' | '30d' | 'custom'
type Translate = (key: string, vars?: Record<string, string | number>) => string
const entries = (t: Translate, count: number) => t('{count, plural, one {# entry} other {# entries}}', { count })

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

function dayLabel(d: string, t: Translate) {
  const date = parseISO(d)
  if (isToday(date)) return t('Today')
  if (isYesterday(date)) return t('Yesterday')
  return fmtPattern(date, 'EEE, d MMM yyyy', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

function downloadCsv(filename: string, rows: (string | number | undefined)[][]) {
  // BOM so Excel opens UTF-8 (₹, names) correctly.
  const blob = new Blob(['\uFEFF' + toCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const sum = sumAmounts

/** Entries of one type from a result tagged for the same view (anything else is stale and ignored). */
function itemsFor(d: { viewKey: string; items: Expense[] } | undefined, viewKey: string, type: EntryType) {
  return d && d.viewKey === viewKey ? onlyType(d.items, type) : []
}

/** "₹200.75" or, when other currencies are involved, "₹200.75 + $25". Amounts in different currencies are never added together. */
function fmtTotals(items: readonly Expense[], currency: string, type: EntryType) {
  const rows = currencyTotals(items, currency)
  const shown = rows.length > 1 && rows[0].count === 0 ? rows.slice(1) : rows
  return shown.map((r) => fmtSigned(r.total, r.currency, type)).join(' + ')
}

/** "$25 (1 entry), €10 (2 entries)" */
const fmtOthers = (items: readonly Expense[], currency: string, t: Translate) => otherCurrencyTotals(items, currency).map((r) => `${fmtMoney(r.total, r.currency)} (${entries(t, r.count)})`).join(', ')

/** Money received reads as positive; spend stays neutral. */
const fmtSigned = (n: number, currency: string, type: EntryType) => (type === 'income' ? `+${fmtMoney(n, currency)}` : fmtMoney(n, currency))

export default function AccountsPage() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const org = useAuthStore((s) => s.organization)
  const currency = org?.currency ?? 'INR'
  const hasViewAll = usePermission('expense.view_all')
  const canTeam = canSeeTeam(user?.accountType, hasViewAll)
  const revision = useExpenseStore((s) => s.revision)
  const people = useLookupStore((s) => s.people)
  useDocumentTitle(t('Accounts'))

  // The selected view lives in the URL (?view=my-income) so a reload or a shared link keeps it.
  const [params, setParams] = useSearchParams()
  const view = parseView(params.get('view'), canTeam)
  const { type, scope } = viewInfo(view)
  const team = scope === 'team'
  const income = type === 'income'
  const copy = ENTRY_COPY[type]
  const viewKey = `${type}:${scope}`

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

  // Personal / organizational filter: "My ..." views only (the team views only ever hold the organization's money). Kept in the URL too.
  const ownershipFilter: OwnershipFilter = team ? 'all' : parseOwnershipFilter(params.get('ownership'))
  const changeOwnership = (o: OwnershipFilter) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (o === 'all') next.delete('ownership')
        else next.set('ownership', o)
        return next
      },
      { replace: true },
    )

  const changeView = (v: AccountView) => {
    const keep = parseOwnershipFilter(params.get('ownership'))
    const next: Record<string, string> = {}
    if (v !== DEFAULT_VIEW) next.view = v
    if (viewInfo(v).scope === 'mine' && keep !== 'all') next.ownership = keep
    setParams(next, { replace: true })
    setCats([]) // expense and income categories are different lists
    if (!viewInfo(v).scope.startsWith('team')) setMembers([])
  }

  const range = rangeFor(preset, custom)
  const customInvalid = preset === 'custom' && !!custom.from && !!custom.to && custom.from > custom.to
  const catFilter = keepCategories(type, cats)
  const query: C.ExpenseQuery = {
    scope,
    from: range.from,
    to: range.to,
    category: catFilter.length ? catFilter : undefined,
    userId: team && members.length ? members : undefined,
    q: q || undefined,
    ownership: ownershipFilter === 'all' ? undefined : ownershipFilter,
  }
  const queryKey = JSON.stringify(query)

  // Results are tagged with the view they were loaded for, so a slow response (or the previous view's data
  // while the next one loads) is never shown under the wrong tab.
  const list = useAsync(async () => ({ ...(customInvalid ? { items: [] as Expense[], fromCache: false } : await fetchEntries(type, query)), viewKey }), [queryKey, viewKey, revision, customInvalid])

  // Overview (summary cards + 30-day trend) is independent of the filters.
  const today = new Date()
  const overviewFrom = ymd(new Date(Math.min(+startOfWeek(today, { weekStartsOn: 1 }), +startOfMonth(today), +subDays(today, 29))))
  const overview = useAsync(async () => ({ ...(await fetchEntries(type, { scope, from: overviewFrom, to: ymd(endOfDay(today)), ownership: ownershipFilter === 'all' ? undefined : ownershipFilter })), viewKey }), [viewKey, revision, overviewFrom, ownershipFilter])

  // Team: per-member totals come from the server summary for the filtered range.
  const teamSummary = useAsync(
    async () => {
      if (!team || customInvalid) return undefined
      try {
        return { ...(await entryApi(type).summary(query)), viewKey }
      } catch (e) {
        if (income) return undefined // unavailable income is reported by the list itself
        throw e
      }
    },
    [viewKey, queryKey, revision, customInvalid],
  )

  const listData = list.data?.viewKey === viewKey ? list.data : undefined
  const overviewData = overview.data?.viewKey === viewKey ? overview.data : undefined
  const summaryData = teamSummary.data?.viewKey === viewKey ? teamSummary.data : undefined

  const items = itemsFor(list.data, viewKey, type)
  const ov = itemsFor(overview.data, viewKey, type)
  const unavailable = income && (!!listData?.unavailable || !!overviewData?.unavailable)

  const cards = (() => {
    const todayStr = todayYmd()
    const w = ymd(startOfWeek(new Date(), { weekStartsOn: 1 }))
    const m = ymd(startOfMonth(new Date()))
    const pick = (from: string) => ov.filter((e) => e.spentOn >= from && e.spentOn <= todayStr)
    return { today: pick(todayStr), week: pick(w), month: pick(m) }
  })()

  const cardHint = (xs: readonly Expense[]) => {
    const others = otherCurrencyTotals(xs, currency).length ? ` + ${fmtOthers(xs, currency, t)}` : ''
    return entries(t, inCurrency(xs, currency).length) + others
  }

  // Cards, donut and trend add up the workspace currency only; other currencies are listed next to them (see `otherNote`).
  const ovMain = inCurrency(ov, currency)
  const trend = Array.from({ length: 30 }, (_, i) => ymd(subDays(new Date(), 29 - i))).map((date) => ({ date, total: sum(ovMain.filter((e) => e.spentOn === date)) }))
  const itemsMain = inCurrency(items, currency)

  const byCategory = (categoriesFor(type) as EntryCategory[])
    .map((c) => {
      const xs = itemsMain.filter((e) => e.category === c)
      const meta = categoryMeta(type, c)
      return { category: c, name: t(meta.label), value: sum(xs), count: xs.length, color: meta.color }
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.value - a.value)

  const groups = groupByDay(items)

  const total = sum(itemsMain)
  const otherNote = fmtOthers([...new Map([...ov, ...items].map((e) => [e.id, e])).values()], currency, t)
  const fromCache = listData?.fromCache

  const exportCsv = () => {
    const rows = csvRows(items, { team, categoryLabel: (entry, c) => t(categoryMeta(entry, c).label), sourceLabel: (src) => t(SOURCE_LABEL[src]), tr: t })
    downloadCsv(csvFilename(view, range.from, range.to), [csvHeader(team, t), ...rows])
  }

  const remove = async () => {
    if (!deleting) return
    setBusyDelete(true)
    try {
      await expenseCommands.remove(deleting)
      toast({ kind: 'success', title: t(ENTRY_COPY[entryType(deleting)].deleted) })
      setDeleting(undefined)
    } catch (e) {
      toast({ kind: 'error', title: entryType(deleting) === 'income' ? t('Couldn’t delete the income entry') : t('Couldn’t delete the expense'), body: (e as Error).message })
    } finally {
      setBusyDelete(false)
    }
  }

  // One complete sentence per type and period (word order differs between languages: never glue a period phrase into a sentence).
  const rangeVars = { from: fmtYmd(range.from, 'd MMM'), to: fmtYmd(range.to, 'd MMM yyyy') }
  const per = (keys: [string, string, string, string], extra?: Record<string, string>) => t(({ week: keys[0], month: keys[1], '30d': keys[2], custom: keys[3] })[preset], { ...rangeVars, ...extra })
  const filtered = !!(q || catFilter.length || members.length || ownershipFilter !== 'all')
  const nothingReceived = filtered ? '' : `${per([tx('Nothing received this week.'), tx('Nothing received this month.'), tx('Nothing received in the last 30 days.'), tx('Nothing received {from} – {to}.')])} `
  const emptyBody = team ? t(copy.emptyTeamHint) : income ? nothingReceived + t(copy.emptyHint) : t(copy.emptyHint)
  const Icon = income ? HandCoins : Wallet
  const openAdd = () => setModal({})

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('Accounts')}
        subtitle={t(copy.subtitle)}
        actions={
          <>
            {!team && (
              <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={openAdd} disabled={unavailable} title={unavailable ? t(INCOME_UNAVAILABLE_MESSAGE) : undefined}>
                {t(copy.addLabel)}
              </Button>
            )}
            <Button variant="secondary" icon={<Download className="h-4 w-4" aria-hidden />} onClick={exportCsv} disabled={!items.length}>
              {t('Export CSV')}</Button>
          </>
        }
      />

      <ViewTabs value={view} onChange={changeView} views={availableViews(canTeam)} />

      {!team && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-subtle">{t('Show')}</span>
          <Segmented
            label={t('Personal or organizational')}
            value={ownershipFilter}
            onChange={changeOwnership}
            options={[
              { value: 'all', label: t('All') },
              { value: 'personal', label: t(OWNERSHIP_LABEL.personal) },
              { value: 'organizational', label: t(OWNERSHIP_LABEL.organizational) },
            ]}
          />
        </div>
      )}

      {!team && !income && <QuickAddExpense currency={currency} onManual={(prefill) => setModal({ prefill })} />}
      {team && !unavailable && <p className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info">{t(copy.teamNote)}</p>}

      {unavailable && (
        <Card>
          <EmptyState icon={<Icon className="h-6 w-6" aria-hidden />} title={t(INCOME_UNAVAILABLE_MESSAGE)} body={t('Your expenses are not affected. Income will show up here once this server is updated.')} />
        </Card>
      )}

      {fromCache && !unavailable && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          <CloudOff className="h-4 w-4 shrink-0" aria-hidden />
          {t(copy.offlineNote)}
        </p>
      )}

      {!unavailable && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ['today', t('Today'), cards.today],
                ['week', t('This week'), cards.week],
                ['month', t('This month'), cards.month],
              ] as const
            ).map(([id, label, xs]) =>
              !overviewData ? (
                <Skeleton key={id} className="h-20" />
              ) : (
                <StatCard key={id} label={label} value={fmtMoney(sum(inCurrency(xs, currency)), currency)} hint={cardHint(xs)} icon={<Icon className="h-5 w-5" aria-hidden />} tone={income ? 'success' : id === 'today' ? 'brand' : 'neutral'} />
              ),
            )}
          </div>

          {otherNote && (
            <p role="note" className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info">
              {t('Cards, charts and totals add up {currency} only. Entries in other currencies are listed but not included: {others}.', { currency, others: otherNote })}
            </p>
          )}

          {/* Filters */}
          <Card className="p-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <CalendarDays className="h-4 w-4 text-subtle" aria-hidden />
                <div className="max-w-full overflow-x-auto">
                  <Segmented
                    label={t('Date range')}
                    value={preset}
                    onChange={setPreset}
                    options={[
                      { value: 'week', label: t('This week') },
                      { value: 'month', label: t('This month') },
                      { value: '30d', label: t('Last 30 days') },
                      { value: 'custom', label: t('Custom') },
                    ]}
                  />
                </div>
              </div>
              {preset === 'custom' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input type="date" label={t('From')} max={custom.to || todayYmd()} value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} error={customInvalid ? t('Start must be before the end') : undefined} />
                  <Input type="date" label={t('To')} min={custom.from || undefined} max={todayYmd()} value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
                </div>
              )}
              <div className={cn('grid gap-3', team ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                <Input label={t('Search')} placeholder={income ? t('Description or source') : t('Description or merchant')} value={qInput} onChange={(e) => setQInput(e.target.value)} leading={<Search className="h-4 w-4" aria-hidden />} />
                <MultiSelect key={type} label={t('Categories')} options={categoryOptions(type).map((o) => ({ ...o, label: t(o.label), color: categoryMeta(type, o.value).color }))} value={catFilter} onChange={setCats} />
                {team && <MultiSelect label={t('Members')} options={people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.name, color: p.avatarColor }))} value={members} onChange={setMembers} />}
              </div>
            </div>
          </Card>

          {/* Charts */}
          <div className="grid gap-4 lg:grid-cols-5">
            <ChartCard
              className="lg:col-span-2"
              title={t('By category')}
              subtitle={income ? per([tx('Income this week'), tx('Income this month'), tx('Income in the last 30 days'), tx('Income {from} – {to}')]) : per([tx('Spending this week'), tx('Spending this month'), tx('Spending in the last 30 days'), tx('Spending {from} – {to}')])}
              summary={
                byCategory.length
                  ? income
                    ? per([tx('Income by category for this week: {list}.'), tx('Income by category for this month: {list}.'), tx('Income by category for the last 30 days: {list}.'), tx('Income by category for {from} – {to}: {list}.')], { list: byCategory.map((r) => `${r.name} ${fmtMoney(r.value, currency)}`).join(', ') })
                    : per([tx('Spending by category for this week: {list}.'), tx('Spending by category for this month: {list}.'), tx('Spending by category for the last 30 days: {list}.'), tx('Spending by category for {from} – {to}: {list}.')], { list: byCategory.map((r) => `${r.name} ${fmtMoney(r.value, currency)}`).join(', ') })
                  : income
                    ? per([tx('No income for this week.'), tx('No income for this month.'), tx('No income for the last 30 days.'), tx('No income for {from} – {to}.')])
                    : per([tx('No expenses for this week.'), tx('No expenses for this month.'), tx('No expenses for the last 30 days.'), tx('No expenses for {from} – {to}.')])
              }
              height={200}
              footer={<ChartLegend items={byCategory.map((r) => ({ label: r.name, color: r.color, value: fmtMoney(r.value, currency) }))} />}
            >
              <StatusDonut data={byCategory.map((r) => ({ name: r.name, value: r.value, color: r.color }))} center={fmtMoneyCompact(total, currency)} centerLabel={entries(t, itemsMain.length)} valueFormatter={(v) => fmtMoney(v, currency)} />
            </ChartCard>
            <ChartCard
              className="lg:col-span-3"
              title={t('Daily trend')}
              subtitle={t('Last 30 days')}
              summary={(() => {
                const max = [...trend].sort((a, b) => b.total - a.total)[0]
                const vars = { total: fmtMoney(sum(ovMain.filter((e) => e.spentOn >= trend[0].date)), currency), highest: max && max.total ? t('{date} at {amount}', { date: fmtYmd(max.date, 'd MMM'), amount: fmtMoney(max.total, currency) }) : t('none') }
                return income ? t('Daily income over the last 30 days. Total {total}; highest day {highest}.', vars) : t('Daily spending over the last 30 days. Total {total}; highest day {highest}.', vars)
              })()}
              height={200}
            >
              <TrendChart data={trend} xKey="date" series={[{ key: 'total', label: t(copy.trendSeries), color: income ? 'var(--success)' : 'var(--brand)' }]} xFormatter={(v) => fmtYmd(v, 'd MMM')} yFormatter={(v) => fmtMoneyCompact(v, currency)} valueFormatter={(v) => fmtMoney(v, currency)} allowDecimals />
            </ChartCard>
          </div>

          {team && <MemberTotals summary={summaryData} loading={teamSummary.loading} error={teamSummary.error} currency={currency} type={type} />}

          {/* List */}
          <section aria-labelledby="expense-list-h">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="expense-list-h" className="text-base font-semibold text-fg">
                {team ? t('Team entries') : t('Entries')}
              </h2>
              <p className="text-sm text-muted" aria-live="polite">
                {entries(t, items.length)} · {t(copy.totalLabel)} <span className={cn('font-medium tabular-nums', income ? 'text-success' : 'text-fg')}>{fmtTotals(items, currency, type)}</span>
              </p>
            </div>
            {list.error && !listData ? (
              <ErrorState error={list.error} onRetry={() => void list.reload()} />
            ) : !listData ? (
              <Card className="p-4">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="mb-2 h-14" />
                ))}
              </Card>
            ) : items.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Icon className="h-6 w-6" aria-hidden />}
                  title={filtered ? (income ? t('No income matches') : t('No expenses match')) : income ? t(copy.emptyNone) : per([tx('No expenses this week'), tx('No expenses this month'), tx('No expenses in the last 30 days'), tx('No expenses {from} – {to}')])}
                  body={emptyBody}
                  action={
                    income && !team && !filtered ? (
                      <Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={openAdd}>
                        {t(copy.addLabel)}
                      </Button>
                    ) : undefined
                  }
                />
              </Card>
            ) : (
              <div className={cn('flex flex-col gap-4', list.loading && 'opacity-70')}>
                {groups.map(([day, xs]) => (
                  <Card key={day} className="overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs font-medium text-muted">
                      <h3>{dayLabel(day, t)}</h3>
                      <span className={cn('tabular-nums', income && 'text-success')}>{fmtTotals(xs, currency, type)}</span>
                    </div>
                    <ul className="divide-y divide-border">
                      {xs.map((e) => (
                        <ExpenseRow key={e.id} e={e} type={type} team={team} mine={e.userId === user?.id} onEdit={() => setModal({ expense: e })} onDelete={() => setDeleting(e)} />
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <ExpenseFormModal open={!!modal} type={type} expense={modal?.expense} prefill={modal?.prefill} defaultCurrency={currency} onClose={() => setModal(undefined)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        onConfirm={() => void remove()}
        loading={busyDelete}
        danger
        title={t(ENTRY_COPY[deleting ? entryType(deleting) : type].deleteTitle)}
        confirmLabel={t('Delete')}
        body={deleting ? t('“{description}” ({money}) will be removed permanently.', { description: deleting.description, money: fmtMoney(deleting.amount, deleting.currency) }) : ''}
      />
    </div>
  )
}

/** Phone: a 2-column grid so all four views are visible at once; wider screens: the usual underlined tabs. */
function ViewTabs({ value, onChange, views }: { value: AccountView; onChange: (v: AccountView) => void; views: readonly { id: AccountView; label: string }[] }) {
  const { t } = useT()
  return (
    <div role="tablist" aria-label={t('Accounts view')} className="grid grid-cols-2 gap-1.5 sm:flex sm:gap-1 sm:border-b sm:border-border">
      {views.map((v) => {
        const active = value === v.id
        return (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(v.id)}
            className={cn(
              'inline-flex items-center justify-center rounded-lg border px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-brand sm:-mb-px sm:rounded-none sm:border-0 sm:border-b-2 sm:bg-transparent',
              active ? 'border-brand bg-brand-soft text-fg sm:border-brand' : 'border-border bg-surface text-muted hover:text-fg sm:border-transparent',
            )}
          >
            {t(v.label)}
          </button>
        )
      })}
    </div>
  )
}

function ExpenseRow({ e, type, team, mine, onEdit, onDelete }: { e: Expense; type: EntryType; team: boolean; mine: boolean; onEdit: () => void; onDelete: () => void }) {
  const { t } = useT()
  const income = type === 'income'
  const meta = categoryMeta(type, e.category)
  const accountType = useAuthStore((s) => s.user?.accountType)
  const ownership = ownershipOf(e, accountType)
  const editable = mine && !team
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <CategoryIcon type={type} category={e.category} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{e.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
          {team && e.userName && <span className="font-medium text-muted">{e.userName}</span>}
          <span>{t(meta.label)}</span>
          {e.merchant && <span>· {income ? t('from {merchant}', { merchant: e.merchant }) : e.merchant}</span>}
          {e.paymentMethod && <span>· {income ? t('via {paymentMethod}', { paymentMethod: t(e.paymentMethod) }) : t(e.paymentMethod)}</span>}
          <Badge tone={ownership === 'organizational' ? 'info' : 'neutral'} className="py-0" data-ownership={ownership}>
            {t(OWNERSHIP_LABEL[ownership])}
          </Badge>
          <Badge className="py-0">{t(SOURCE_LABEL[e.source])}</Badge>
          {e.pendingSync && (
            <Badge tone="warning" className="py-0">
              <CloudOff className="h-3 w-3" aria-hidden /> {t('Waiting to sync')}
            </Badge>
          )}
          {e.taskId && !e.taskId.startsWith('local_') && (
            <Link to={`/app/tasks/${e.taskId}`} className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0 text-brand-strong hover:underline">
              <Link2 className="h-3 w-3" aria-hidden /> {t('Linked task')}
            </Link>
          )}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn('text-sm font-semibold tabular-nums', income ? 'text-success' : 'text-fg')}>{fmtSigned(e.amount, e.currency, type)}</span>
        {editable && (
          <span className="flex gap-0.5">
            {!e.pendingSync && (
              <button type="button" onClick={onEdit} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand" aria-label={t('Edit {description}', { description: e.description })}>
                <Pencil className="h-4 w-4" aria-hidden />
              </button>
            )}
            <button type="button" onClick={onDelete} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand" aria-label={t('Delete {description}', { description: e.description })}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </span>
        )}
      </div>
    </li>
  )
}

function MemberTotals({ summary, loading, error, currency, type }: { summary?: C.ExpenseSummaryResponse; loading: boolean; error?: Error; currency: string; type: EntryType }) {
  const { t } = useT()
  const rows = summary?.byUser ?? []
  const max = Math.max(1, ...rows.map((r) => r.total))
  return (
    <Card>
      <CardHeader title={t('Per-member totals')} subtitle={t('For the selected range and filters')} />
      {error && !summary ? (
        <div className="p-4">
          <ErrorState error={error} />
        </div>
      ) : loading && !summary ? (
        <div className="p-4">
          <Skeleton className="h-24" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title={t(ENTRY_COPY[type].noTeamRange)} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">{t('Member')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Entries')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Total')}</th>
                <th className="px-4 py-2 font-medium">
                  <span className="sr-only">{t('Share')}</span>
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
                      <div className={cn('h-full rounded-full', type === 'income' ? 'bg-success' : 'bg-brand')} style={{ width: `${(r.total / max) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!summary?.otherCurrencies?.length && (
        <p className="border-t border-border px-4 py-2.5 text-xs text-subtle">
          {t('Not included (other currencies): {list}.', { list: summary.otherCurrencies.map((o) => `${fmtMoney(o.total, o.currency)} (${entries(t, o.count)})`).join(', ') })}
        </p>
      )}
    </Card>
  )
}
