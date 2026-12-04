import { useEffect, useState } from 'react'
import { format, parseISO, startOfMonth, subDays } from 'date-fns'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Clock, FileDown, FileSpreadsheet, ListChecks, Play, Target, TrendingUp } from 'lucide-react'
import type { Priority, TaskStatus } from '@/types/models'
import type { ReportQuery, ReportResponse } from '@/api/contracts'
import { reportApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Segmented, Select, Skeleton, StatCard } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { PriorityBadge, StatusBadge } from '@/components/tasks/TaskBits'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtDate, fmtPeriod, PRIORITY_LABEL, pdfT, STATUS_LABEL } from '@/lib/format'
import { fmtNum, onTimeText, reportCategoryRows, shortLabel, turnaroundPoints, UNCATEGORISED_COLOR, UNCATEGORISED_ID } from '@/lib/stats'
import { useAuthStore, usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import { MultiSelect } from './components/MultiSelect'
import { axisTick, ChartCard, cursorFill, downloadWorkbook, EMAIL_RE, errorMessage, fmtHours, gridStroke, Legend, stamp, tooltipItemStyle, tooltipLabelStyle, tooltipStyle } from './shared'
import { t as tGlobal, tx, useT } from '@/i18n'

type Preset = '7' | '30' | '90' | 'month' | 'custom'
const PAGE = 20
const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
// English keys for exports (the PDF keeps English for non-Latin languages, see pdfT).
const PRIORITY_KEY = { high: tx('High'), medium: tx('Medium'), low: tx('Low') } as const
const STATUS_KEY = { pending: tx('Pending'), in_progress: tx('In progress'), completed: tx('Completed'), overdue: tx('Overdue') } as const
type Tr = (key: string, vars?: Record<string, string | number>) => string

function rangeFor(p: Preset, from: string, to: string) {
  const today = new Date()
  if (p === 'custom') return { from, to }
  if (p === 'month') return { from: ymd(startOfMonth(today)), to: ymd(today) }
  return { from: ymd(subDays(today, Number(p) - 1)), to: ymd(today) }
}

export default function ReportsPage() {
  const { t } = useT()
  const canExport = usePermission('report.export')
  const org = useAuthStore((s) => s.organization)
  const { categories, people, load } = useLookupStore()

  const [preset, setPreset] = useState<Preset>('30')
  const [from, setFrom] = useState(ymd(subDays(new Date(), 29)))
  const [to, setTo] = useState(ymd(new Date()))
  const [groupBy, setGroupBy] = useState<NonNullable<ReportQuery['groupBy']>>('week')
  const [catIds, setCatIds] = useState<string[]>([])
  const [empIds, setEmpIds] = useState<string[]>([])
  const [priority, setPriority] = useState('')
  const [status, setStatus] = useState('')
  const [rangeError, setRangeError] = useState<string>()
  const [query, setQuery] = useState<ReportQuery>(() => ({ ...rangeFor('30', '', ''), groupBy: 'week' }))
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [exporting, setExporting] = useState<'pdf' | 'xlsx'>()

  useEffect(() => {
    void load()
  }, [load])

  const { data, error, loading, reload } = useAsync(() => reportApi.run(query), [query])

  function run() {
    const r = rangeFor(preset, from, to)
    if (!r.from || !r.to) return setRangeError(t('Pick both dates'))
    if (r.from > r.to) return setRangeError(t('"From" must be before "To"'))
    setRangeError(undefined)
    setQuery({
      ...r,
      groupBy,
      categoryId: catIds.length ? catIds : undefined,
      assigneeId: empIds.length ? empIds : undefined,
      priority: priority ? [priority as Priority] : undefined,
      status: status ? [status as TaskStatus] : undefined,
    })
  }

  // The on-screen line says "Today"; exported files are opened later, so they carry absolute dates.
  const describeFilters = (absolute: boolean, tr: Tr = t) => {
    const day = (d: string) => (absolute ? format(parseISO(d), 'd MMM yyyy') : fmtDate(d))
    const grouped = { day: tr('grouped by day'), week: tr('grouped by week'), month: tr('grouped by month') }
    const parts = [`${day(query.from)} - ${day(query.to)}`, grouped[query.groupBy ?? 'week']]
    if (query.categoryId?.length) parts.push(tr('Categories: {list}', { list: query.categoryId.map((id) => categories.find((c) => c.id === id)?.name ?? id).join(', ') }))
    if (query.assigneeId?.length) parts.push(tr('Employees: {list}', { list: query.assigneeId.map((id) => people.find((p) => p.id === id)?.name ?? id).join(', ') }))
    if (query.priority?.length) parts.push(tr('Priority: {list}', { list: query.priority.map((p) => tr(PRIORITY_KEY[p])).join(', ') }))
    if (query.status?.length) parts.push(tr('Status: {list}', { list: query.status.map((s) => tr(STATUS_KEY[s])).join(', ') }))
    return parts.join(' · ')
  }
  const filterSummary = describeFilters(false)

  async function exportPdf() {
    if (!data) return
    setExporting('pdf')
    try {
      await buildPdf(data, { orgName: org?.name ?? pdfT('Organisation'), brand: org?.branding.primaryColor, filters: describeFilters(true, pdfT) })
    } catch (e) {
      toast({ kind: 'error', title: t('PDF export failed'), body: errorMessage(e) })
    } finally {
      setExporting(undefined)
    }
  }

  async function exportXlsx() {
    if (!data) return
    setExporting('xlsx')
    try {
      await buildWorkbook(data, describeFilters(true), org?.name)
    } catch (e) {
      toast({ kind: 'error', title: t('Excel export failed'), body: errorMessage(e) })
    } finally {
      setExporting(undefined)
    }
  }

  return (
    <div>
      <PageHeader
        title={t('Reports & analytics')}
        subtitle={t('Completion, turnaround and overdue trends across your organisation')}
        actions={
          canExport && (
            <>
              <Button variant="secondary" icon={<CalendarClock className="h-4 w-4" />} onClick={() => setScheduleOpen(true)}>
                {t('Schedule report')}</Button>
              <Button variant="secondary" icon={<FileDown className="h-4 w-4" />} onClick={exportPdf} loading={exporting === 'pdf'} disabled={!data}>
                {t('Export PDF')}</Button>
              <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={exportXlsx} loading={exporting === 'xlsx'} disabled={!data}>
                {t('Export Excel')}</Button>
            </>
          )
        }
      />

      <Card className="mb-6 p-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg">{t('Date range')}</span>
              <div className="max-w-full overflow-x-auto">
                <Segmented
                  label={t('Date range')}
                  value={preset}
                  onChange={setPreset}
                  options={[
                    { value: '7', label: t('7 days') },
                    { value: '30', label: t('30 days') },
                    { value: '90', label: t('90 days') },
                    { value: 'month', label: t('This month') },
                    { value: 'custom', label: t('Custom') },
                  ]}
                />
              </div>
            </div>
            {preset === 'custom' && (
              <>
                <Input label={t('From')} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} wrapperClassName="w-40" />
                <Input label={t('To')} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} wrapperClassName="w-40" error={rangeError} />
              </>
            )}
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg">{t('Group by')}</span>
              <Segmented
                label={t('Group by')}
                value={groupBy}
                onChange={setGroupBy}
                options={[
                  { value: 'day', label: t('Day') },
                  { value: 'week', label: t('Week') },
                  { value: 'month', label: t('Month') },
                ]}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <MultiSelect label={t('Categories')} value={catIds} onChange={setCatIds} options={categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))} />
            <MultiSelect label={t('Employees')} value={empIds} onChange={setEmpIds} options={people.map((p) => ({ value: p.id, label: p.active ? p.name : t('{name} (deactivated)', { name: p.name }) }))} />
            <Select label={t('Priority')} value={priority} onChange={(e) => setPriority(e.target.value)} placeholder={t('All')} options={(['high', 'medium', 'low'] as Priority[]).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
            <Select label={t('Status')} value={status} onChange={(e) => setStatus(e.target.value)} placeholder={t('All')} options={(['pending', 'in_progress', 'overdue', 'completed'] as TaskStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
            <div className="flex items-end">
              <Button className="w-full" icon={<Play className="h-4 w-4" />} onClick={run} loading={loading && !!data}>
                {t('Run report')}</Button>
            </div>
          </div>
          <p className="text-xs text-subtle">{t('Showing: {filters}', { filters: filterSummary })}</p>
        </div>
      </Card>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : (
        <div className={cn('flex flex-col gap-6', loading && 'opacity-70')}>
          <Kpis s={data.summary} />
          {data.summary.total === 0 ? (
            <Card>
              <EmptyState title={t('No tasks in this range')} body={t('Try a wider date range or fewer filters.')} />
            </Card>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <TurnaroundChart data={data} groupBy={query.groupBy} />
                <TrendChart data={data} groupBy={query.groupBy} />
              </div>
              <EmployeePerformance data={data} />
              <CategoryPerformance data={data} />
              <RowsTable rows={data.rows} />
            </>
          )}
        </div>
      )}

      <ScheduleModal open={scheduleOpen} onClose={() => setScheduleOpen(false)} />
    </div>
  )
}

function Kpis({ s }: { s: ReportResponse['summary'] }) {
  const { t } = useT()
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <StatCard label={t('Total tasks')} value={s.total} icon={<ListChecks className="h-5 w-5" />} />
      <StatCard label={t('Completed')} value={s.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
      <StatCard label={t('Completion rate')} value={`${s.completionRate}%`} icon={<TrendingUp className="h-5 w-5" />} tone="info" />
      <StatCard label={t('Avg turnaround')} value={fmtHours(s.avgTurnaroundHours)} icon={<Clock className="h-5 w-5" />} tone="neutral" />
      <StatCard label={t('Overdue')} value={s.overdue} icon={<AlertTriangle className="h-5 w-5" />} tone="danger" />
      <StatCard label={t('On-time rate')} value={onTimeText(s.onTimeRate, s.completed)} hint={s.completed ? undefined : t('Nothing completed')} icon={<Target className="h-5 w-5" />} tone={s.completed ? (s.onTimeRate >= 80 ? 'success' : 'warning') : 'neutral'} />
    </div>
  )
}


function TurnaroundChart({ data, groupBy }: { data: ReportResponse; groupBy?: ReportQuery['groupBy'] }) {
  const { t } = useT()
  // The server answers 0 for a period without completed tasks: that is "no data", not "0 hours".
  const points = turnaroundPoints(data.turnaround)
  const pts = points.filter((p) => p.avgHours !== null) as { period: string; avgHours: number }[]
  const best = [...pts].sort((a, b) => a.avgHours - b.avgHours)[0]
  const worst = [...pts].sort((a, b) => b.avgHours - a.avgHours)[0]
  const summary = pts.length ? t('Average turnaround per period. Fastest: {fastest} ({fastestHours}). Slowest: {slowest} ({slowestHours}).', { fastest: fmtPeriod(best.period), fastestHours: fmtHours(best.avgHours), slowest: fmtPeriod(worst.period), slowestHours: fmtHours(worst.avgHours) }) : t('No completed tasks in this range.')
  return (
    <ChartCard title={t('Turnaround time')} subtitle={groupBy === 'week' ? t('Average hours from creation to completion. Weeks are labelled by the date they start.') : t('Average hours from creation to completion.')} summary={summary}>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={points} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={gridStroke} />
          <XAxis dataKey="period" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={8} tickFormatter={(p: string) => fmtPeriod(p, 'tick')} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} unit="h" allowDecimals={false} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} labelFormatter={(l) => fmtPeriod(String(l))} formatter={(v) => [fmtHours(Number(v)), t('Avg turnaround')]} />
          <Line type="linear" dataKey="avgHours" name={t('Avg turnaround')} stroke="var(--brand)" strokeWidth={2} dot={{ r: 3, fill: 'var(--brand)' }} activeDot={{ r: 5 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

function TrendChart({ data, groupBy }: { data: ReportResponse; groupBy?: ReportQuery['groupBy'] }) {
  const { t } = useT()
  const tot = data.overdueTrend.reduce((a, p) => ({ created: a.created + p.created, completed: a.completed + p.completed, overdue: a.overdue + p.overdue }), { created: 0, completed: 0, overdue: 0 })
  const summary = t('Across {count, plural, one {# period} other {# periods}}: {created} created, {completed} completed, {overdue} overdue.', { count: data.overdueTrend.length, created: tot.created, completed: tot.completed, overdue: tot.overdue })
  return (
    <ChartCard title={t('Overdue trend')} subtitle={groupBy === 'week' ? t('Overdue = due in that period and still overdue or finished late. Weeks are labelled by the date they start.') : t('Overdue = due in that period and still overdue or finished late.')} summary={summary}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data.overdueTrend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={gridStroke} />
          <XAxis dataKey="period" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={8} tickFormatter={(p: string) => fmtPeriod(p, 'tick')} />
          <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={fmtNum} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} labelFormatter={(l) => fmtPeriod(String(l))} formatter={(v) => (typeof v === 'number' ? fmtNum(v) : String(v))} />
          <Bar dataKey="created" name={t('Created')} fill="var(--info)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="completed" name={t('Completed')} fill="var(--success)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="overdue" name={t('Overdue')} fill="var(--danger)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      <Legend items={[{ label: t('Created'), color: 'var(--info)' }, { label: t('Completed'), color: 'var(--success)' }, { label: t('Overdue'), color: 'var(--danger)' }]} />
    </ChartCard>
  )
}

function EmployeePerformance({ data }: { data: ReportResponse }) {
  const { t } = useT()
  // On-time rate only exists for people who completed something (the server says 0 % otherwise): chart it as no bar, table as a dash.
  const rows = data.byEmployee.map((r) => ({ ...r, completionRate: r.assigned ? Math.round((r.completed / r.assigned) * 100) : 0, onTimeChart: r.completed ? r.onTimeRate : null }))
  const top = [...rows].sort((a, b) => b.completionRate - a.completionRate)[0]
  const summary = rows.length ? t('{count, plural, one {# employee} other {# employees}}. Highest completion rate: {name} at {rate}% (on-time {onTime}).', { count: rows.length, name: top.name, rate: top.completionRate, onTime: onTimeText(top.onTimeRate, top.completed) }) : t('No assigned tasks.')
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <ChartCard title={t('Employee performance')} subtitle={t('Completion and on-time rate')} summary={summary} className="xl:col-span-2">
        <ResponsiveContainer width="100%" height={Math.max(200, rows.length * 44 + 40)}>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={gridStroke} />
            <XAxis type="number" domain={[0, 100]} unit="%" tick={axisTick} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="name" width={104} tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => shortLabel(v, 16)} />
            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v, n) => [typeof v === 'number' ? `${v}%` : '—', n]} />
            <Bar dataKey="completionRate" name={t('Completion')} fill="var(--brand)" radius={[0, 3, 3, 0]} barSize={12} />
            <Bar dataKey="onTimeChart" name={t('On-time')} fill="var(--success)" radius={[0, 3, 3, 0]} barSize={12} />
          </BarChart>
        </ResponsiveContainer>
        <Legend items={[{ label: t('Completion %'), color: 'var(--brand)' }, { label: t('On-time %'), color: 'var(--success)' }]} />
      </ChartCard>
      <Card className="xl:col-span-3">
        <CardHeader title={t('By employee')} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">{t('Employee')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Assigned')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Completed')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Overdue')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Completion')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('On-time')}</th>
                <th className="px-4 py-2 text-right font-medium">{t('Avg turnaround')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5 font-medium text-fg">{r.name}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(r.assigned)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(r.completed)}</td>
                  <td className={cn('px-3 py-2.5 text-right tabular-nums', r.overdue ? 'text-danger' : 'text-muted')}>{fmtNum(r.overdue)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.completionRate}%</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{onTimeText(r.onTimeRate, r.completed)}</td>
                  <td className="px-4 py-2.5 text-right text-muted tabular-nums">{fmtHours(r.avgTurnaroundHours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

function CategoryPerformance({ data }: { data: ReportResponse }) {
  const { t } = useT()
  const cats = useLookupStore((s) => s.categories)
  // Tasks without a category are not in `byCategory`: the remainder of the summary is shown as "Uncategorised".
  const rows = reportCategoryRows(data.summary, data.byCategory).map((r) => ({ ...r, color: cats.find((c) => c.id === r.categoryId)?.color ?? (r.categoryId === UNCATEGORISED_ID ? UNCATEGORISED_COLOR : 'var(--brand)') }))
  const summary = rows.length ? t('Completion rate by category: {list}.', { list: rows.map((r) => `${r.name} ${r.completionRate}% (${r.completed}/${r.assigned})`).join('; ') }) : t('No categorised tasks.')
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <ChartCard title={t('Category performance')} subtitle={t('Completion rate per category')} summary={summary} className="xl:col-span-2">
        <ResponsiveContainer width="100%" height={Math.max(200, rows.length * 38 + 40)}>
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={gridStroke} />
            <XAxis type="number" domain={[0, 100]} unit="%" tick={axisTick} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="name" width={104} tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => shortLabel(v, 16)} />
            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v) => [`${v}%`, t('Completion rate')]} />
            <Bar dataKey="completionRate" name={t('Completion rate')} radius={[0, 4, 4, 0]} barSize={18}>
              {rows.map((r) => (
                <Cell key={r.categoryId} fill={r.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
      <Card className="xl:col-span-3">
        <CardHeader title={t('By category')} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">{t('Category')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Assigned')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Completed')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Overdue')}</th>
                <th className="px-4 py-2 text-right font-medium">{t('Completion')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.categoryId} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-2 font-medium text-fg">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
                      {r.name}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(r.assigned)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(r.completed)}</td>
                  <td className={cn('px-3 py-2.5 text-right tabular-nums', r.overdue ? 'text-danger' : 'text-muted')}>{fmtNum(r.overdue)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{r.completionRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

function RowsTable({ rows }: { rows: ReportResponse['rows'] }) {
  const { t } = useT()
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  useEffect(() => setPage(1), [rows])
  const slice = rows.slice((page - 1) * PAGE, page * PAGE)
  return (
    <Card>
      <CardHeader title={t('Task details')} subtitle={t('{count, plural, one {# task} other {# tasks}}', { count: rows.length })} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
            <tr>
              <th className="px-4 py-2 font-medium">{t('Number')}</th>
              <th className="px-3 py-2 font-medium">{t('Title')}</th>
              <th className="px-3 py-2 font-medium">{t('Category')}</th>
              <th className="px-3 py-2 font-medium">{t('Assignees')}</th>
              <th className="px-3 py-2 font-medium">{t('Priority')}</th>
              <th className="px-3 py-2 font-medium">{t('Status')}</th>
              <th className="px-3 py-2 font-medium">{t('Due')}</th>
              <th className="px-4 py-2 font-medium">{t('Completed')}</th>
            </tr>
          </thead>
          <tbody>
            {slice.map((r, i) => (
              <tr key={`${r.number ?? ''}-${i}`} className="border-t border-border">
                <td className="px-4 py-2 font-mono text-xs whitespace-nowrap text-muted">{r.number ?? '—'}</td>
                <td className="max-w-72 truncate px-3 py-2 text-fg">{r.title}</td>
                <td className="px-3 py-2 text-muted">{r.category ?? '—'}</td>
                <td className="max-w-48 truncate px-3 py-2 text-muted">{r.assignees}</td>
                <td className="px-3 py-2">
                  <PriorityBadge priority={r.priority} />
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={r.status} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-muted">{fmtDate(r.dueAt)}</td>
                <td className="px-4 py-2 whitespace-nowrap text-muted">{fmtDate(r.completedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-sm text-muted" aria-label={t('Pagination')}>
          <span>{t('Page {page} of {pages}', { page, pages })}</span>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label={t('Previous page')}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" disabled={page === pages} onClick={() => setPage(page + 1)} aria-label={t('Next page')}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </nav>
      )}
    </Card>
  )
}

function ScheduleModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT()
  const [frequency, setFrequency] = useState<'weekly' | 'monthly'>('weekly')
  const [format_, setFormat] = useState<'pdf' | 'xlsx'>('pdf')
  const [recipients, setRecipients] = useState('')
  const [error, setError] = useState<string>()

  function save() {
    const list = recipients
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!list.length) return setError(t('Add at least one recipient'))
    const bad = list.find((e) => !EMAIL_RE.test(e))
    if (bad) return setError(t('"{email}" is not a valid email', { email: bad }))
    toast({ kind: 'success', title: t('Schedule saved'), body: frequency === 'weekly' ? t('Weekly {format} report to {count, plural, one {# recipient} other {# recipients}}.', { format: format_.toUpperCase(), count: list.length }) : t('Monthly {format} report to {count, plural, one {# recipient} other {# recipients}}.', { format: format_.toUpperCase(), count: list.length }) })
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Schedule report')}
      description={t('Automatically generate this report and email it on a schedule.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button onClick={save}>{t('Save schedule')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-2 rounded-lg bg-info-soft p-3 text-xs text-info">
          <Badge tone="info">{t('Preview')}</Badge>
          <span>{t('Scheduled delivery is being built on the server. Your settings are captured here, but emails are not sent yet.')}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">{t('Frequency')}</span>
          <Segmented
            label={t('Frequency')}
            value={frequency}
            onChange={setFrequency}
            options={[
              { value: 'weekly', label: t('Weekly (Mondays)') },
              { value: 'monthly', label: t('Monthly (1st)') },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">{t('Format')}</span>
          <Segmented
            label={t('Format')}
            value={format_}
            onChange={setFormat}
            options={[
              { value: 'pdf', label: 'PDF' },
              { value: 'xlsx', label: t('Excel') },
            ]}
          />
        </div>
        <Input
          label={t('Recipients')}
          required
          value={recipients}
          onChange={(e) => {
            setRecipients(e.target.value)
            setError(undefined)
          }}
          placeholder={t('ceo@acme.test, ops@acme.test')}
          hint={t('Separate emails with commas.')}
          error={error}
        />
        <p className="text-xs text-subtle">{t('The report uses the filters currently applied on this page.')}</p>
      </div>
    </Modal>
  )
}

// ---------- Exports ----------

function hexToRgb(hex?: string): [number, number, number] {
  const h = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#4f46e5'
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const pdfDate = (iso?: string) => (iso ? format(new Date(iso), 'dd MMM yyyy') : '-')

async function buildPdf(data: ReportResponse, opts: { orgName: string; brand?: string; filters: string }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  const brand = hexToRgb(opts.brand)
  const left = 40
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120
  const s = data.summary

  doc.setFontSize(10)
  doc.setTextColor(110)
  doc.text(opts.orgName, left, 36)
  doc.setFontSize(18)
  doc.setTextColor(20)
  doc.text(pdfT('Task performance report'), left, 58)
  doc.setFontSize(9)
  doc.setTextColor(110)
  doc.text(doc.splitTextToSize(opts.filters.replace(/·/g, '|'), 760), left, 76)
  doc.text(pdfT('Generated {when}', { when: format(new Date(), 'dd MMM yyyy, HH:mm') }), left, 100)

  const table = (title: string, head: string[], body: (string | number)[][], startY: number) => {
    doc.setFontSize(12)
    doc.setTextColor(20)
    doc.text(title, left, startY)
    autoTable(doc, {
      startY: startY + 8,
      head: [head],
      body,
      margin: { left, right: 40 },
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: brand, textColor: 255 },
      alternateRowStyles: { fillColor: [246, 247, 251] },
    })
    return lastY() + 28
  }

  let y = table(
    pdfT('Summary'),
    [pdfT('Total tasks'), pdfT('Completed'), pdfT('Completion rate'), pdfT('Avg turnaround'), pdfT('Overdue'), pdfT('On-time rate')],
    [[s.total, s.completed, `${s.completionRate}%`, fmtHours(s.avgTurnaroundHours, pdfT), s.overdue, onTimeText(s.onTimeRate, s.completed)]],
    124,
  )
  y = table(
    pdfT('By employee'),
    [pdfT('Employee'), pdfT('Assigned'), pdfT('Completed'), pdfT('Overdue'), pdfT('On-time'), pdfT('Avg turnaround')],
    data.byEmployee.map((r) => [r.name, r.assigned, r.completed, r.overdue, onTimeText(r.onTimeRate, r.completed), fmtHours(r.avgTurnaroundHours, pdfT)]),
    y,
  )
  if (y > 480) {
    doc.addPage()
    y = 48
  }
  y = table(
    pdfT('By category'),
    [pdfT('Category'), pdfT('Assigned'), pdfT('Completed'), pdfT('Overdue'), pdfT('Completion rate')],
    reportCategoryRows(s, data.byCategory).map((r) => [r.name, r.assigned, r.completed, r.overdue, `${r.completionRate}%`]),
    y,
  )
  doc.addPage()
  table(
    pdfT('Tasks'),
    [pdfT('Number'), pdfT('Title'), pdfT('Category'), pdfT('Assignees'), pdfT('Priority'), pdfT('Status'), pdfT('Due'), pdfT('Completed')],
    data.rows.map((r) => [r.number ?? '-', r.title, r.category ?? '-', r.assignees, pdfT(PRIORITY_KEY[r.priority]), pdfT(STATUS_KEY[r.status]), pdfDate(r.dueAt), pdfDate(r.completedAt)]),
    48,
  )

  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFontSize(8)
    doc.setTextColor(140)
    doc.text(pdfT('Page {page} of {pages}', { page: i, pages }), doc.internal.pageSize.getWidth() - 90, doc.internal.pageSize.getHeight() - 20)
  }
  doc.save(`tasks-report-${stamp()}.pdf`)
}

async function buildWorkbook(data: ReportResponse, filters: string, orgName?: string) {
  const t = tGlobal
  const s = data.summary
  const periods = data.overdueTrend.map((p) => p.period)
  await downloadWorkbook(`tasks-report-${stamp()}.xlsx`, [
    {
      name: t('Summary'),
      widths: [24, 60],
      rows: [
        [t('Organisation'), orgName ?? ''],
        [t('Report'), t('Task performance report')],
        [t('Filters'), filters],
        [t('Generated'), format(new Date(), 'yyyy-MM-dd HH:mm')],
        [],
        [t('Total tasks'), s.total],
        [t('Completed'), s.completed],
        [t('Completion rate (%)'), s.completionRate],
        [t('Avg turnaround (hours)'), s.avgTurnaroundHours],
        [t('Overdue'), s.overdue],
        [t('On-time rate (%)'), s.completed ? s.onTimeRate : ''],
      ],
    },
    {
      name: t('Tasks'),
      rows: data.rows.map((r) => ({
        [t('Number')]: r.number ?? '',
        [t('Title')]: r.title,
        [t('Category')]: r.category ?? '',
        [t('Assignees')]: r.assignees,
        [t('Priority')]: PRIORITY_LABEL[r.priority],
        [t('Status')]: STATUS_LABEL[r.status],
        [t('Due date')]: r.dueAt ? format(new Date(r.dueAt), 'yyyy-MM-dd HH:mm') : '',
        [t('Completed at')]: r.completedAt ? format(new Date(r.completedAt), 'yyyy-MM-dd HH:mm') : '',
      })),
    },
    {
      name: t('By employee'),
      rows: data.byEmployee.map((r) => ({ [t('Employee')]: r.name, [t('Assigned')]: r.assigned, [t('Completed')]: r.completed, [t('Overdue')]: r.overdue, [t('On-time rate (%)')]: r.completed ? r.onTimeRate : '', [t('Avg turnaround (hours)')]: r.completed ? r.avgTurnaroundHours : '' })),
    },
    {
      name: t('By category'),
      rows: reportCategoryRows(s, data.byCategory).map((r) => ({ [t('Category')]: r.name, [t('Assigned')]: r.assigned, [t('Completed')]: r.completed, [t('Overdue')]: r.overdue, [t('Completion rate (%)')]: r.completionRate })),
    },
    {
      name: t('Trend'),
      rows: periods.map((p, i) => ({
        [t('Period')]: fmtPeriod(p),
        [t('Created')]: data.overdueTrend[i].created,
        [t('Completed')]: data.overdueTrend[i].completed,
        [t('Overdue')]: data.overdueTrend[i].overdue,
        [t('Avg turnaround (hours)')]: data.turnaround.find((x) => x.period === p)?.avgHours ?? 0,
      })),
    },
  ])
}
