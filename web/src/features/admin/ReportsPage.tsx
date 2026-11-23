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
import { cn, fmtDate, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format'
import { fmtNum, onTimeText, periodTick, plural, reportCategoryRows, shortLabel, turnaroundPoints, UNCATEGORISED_COLOR, UNCATEGORISED_ID } from '@/lib/stats'
import { useAuthStore, usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import { MultiSelect } from './components/MultiSelect'
import { axisTick, ChartCard, cursorFill, downloadWorkbook, EMAIL_RE, errorMessage, fmtHours, gridStroke, Legend, stamp, tooltipItemStyle, tooltipLabelStyle, tooltipStyle } from './shared'

type Preset = '7' | '30' | '90' | 'month' | 'custom'
const PAGE = 20
const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

function rangeFor(p: Preset, from: string, to: string) {
  const today = new Date()
  if (p === 'custom') return { from, to }
  if (p === 'month') return { from: ymd(startOfMonth(today)), to: ymd(today) }
  return { from: ymd(subDays(today, Number(p) - 1)), to: ymd(today) }
}

export default function ReportsPage() {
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
    if (!r.from || !r.to) return setRangeError('Pick both dates')
    if (r.from > r.to) return setRangeError('"From" must be before "To"')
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
  const describeFilters = (absolute: boolean) => {
    const day = (d: string) => (absolute ? format(parseISO(d), 'd MMM yyyy') : fmtDate(d))
    const parts = [`${day(query.from)} - ${day(query.to)}`, `grouped by ${query.groupBy}`]
    if (query.categoryId?.length) parts.push(`Categories: ${query.categoryId.map((id) => categories.find((c) => c.id === id)?.name ?? id).join(', ')}`)
    if (query.assigneeId?.length) parts.push(`Employees: ${query.assigneeId.map((id) => people.find((p) => p.id === id)?.name ?? id).join(', ')}`)
    if (query.priority?.length) parts.push(`Priority: ${query.priority.map((p) => PRIORITY_LABEL[p]).join(', ')}`)
    if (query.status?.length) parts.push(`Status: ${query.status.map((s) => STATUS_LABEL[s]).join(', ')}`)
    return parts.join(' · ')
  }
  const filterSummary = describeFilters(false)

  async function exportPdf() {
    if (!data) return
    setExporting('pdf')
    try {
      await buildPdf(data, { orgName: org?.name ?? 'Organisation', brand: org?.branding.primaryColor, filters: describeFilters(true) })
    } catch (e) {
      toast({ kind: 'error', title: 'PDF export failed', body: errorMessage(e) })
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
      toast({ kind: 'error', title: 'Excel export failed', body: errorMessage(e) })
    } finally {
      setExporting(undefined)
    }
  }

  return (
    <div>
      <PageHeader
        title="Reports & analytics"
        subtitle="Completion, turnaround and overdue trends across your organisation"
        actions={
          canExport && (
            <>
              <Button variant="secondary" icon={<CalendarClock className="h-4 w-4" />} onClick={() => setScheduleOpen(true)}>
                Schedule report
              </Button>
              <Button variant="secondary" icon={<FileDown className="h-4 w-4" />} onClick={exportPdf} loading={exporting === 'pdf'} disabled={!data}>
                Export PDF
              </Button>
              <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={exportXlsx} loading={exporting === 'xlsx'} disabled={!data}>
                Export Excel
              </Button>
            </>
          )
        }
      />

      <Card className="mb-6 p-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg">Date range</span>
              <div className="max-w-full overflow-x-auto">
                <Segmented
                  label="Date range"
                  value={preset}
                  onChange={setPreset}
                  options={[
                    { value: '7', label: '7 days' },
                    { value: '30', label: '30 days' },
                    { value: '90', label: '90 days' },
                    { value: 'month', label: 'This month' },
                    { value: 'custom', label: 'Custom' },
                  ]}
                />
              </div>
            </div>
            {preset === 'custom' && (
              <>
                <Input label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} wrapperClassName="w-40" />
                <Input label="To" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} wrapperClassName="w-40" error={rangeError} />
              </>
            )}
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg">Group by</span>
              <Segmented
                label="Group by"
                value={groupBy}
                onChange={setGroupBy}
                options={[
                  { value: 'day', label: 'Day' },
                  { value: 'week', label: 'Week' },
                  { value: 'month', label: 'Month' },
                ]}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <MultiSelect label="Categories" value={catIds} onChange={setCatIds} options={categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))} />
            <MultiSelect label="Employees" value={empIds} onChange={setEmpIds} options={people.map((p) => ({ value: p.id, label: p.active ? p.name : `${p.name} (deactivated)` }))} />
            <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} placeholder="All" options={(['high', 'medium', 'low'] as Priority[]).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
            <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={(['pending', 'in_progress', 'overdue', 'completed'] as TaskStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
            <div className="flex items-end">
              <Button className="w-full" icon={<Play className="h-4 w-4" />} onClick={run} loading={loading && !!data}>
                Run report
              </Button>
            </div>
          </div>
          <p className="text-xs text-subtle">Showing: {filterSummary}</p>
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
              <EmptyState title="No tasks in this range" body="Try a wider date range or fewer filters." />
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
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <StatCard label="Total tasks" value={s.total} icon={<ListChecks className="h-5 w-5" />} />
      <StatCard label="Completed" value={s.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
      <StatCard label="Completion rate" value={`${s.completionRate}%`} icon={<TrendingUp className="h-5 w-5" />} tone="info" />
      <StatCard label="Avg turnaround" value={fmtHours(s.avgTurnaroundHours)} icon={<Clock className="h-5 w-5" />} tone="neutral" />
      <StatCard label="Overdue" value={s.overdue} icon={<AlertTriangle className="h-5 w-5" />} tone="danger" />
      <StatCard label="On-time rate" value={onTimeText(s.onTimeRate, s.completed)} hint={s.completed ? undefined : 'Nothing completed'} icon={<Target className="h-5 w-5" />} tone={s.completed ? (s.onTimeRate >= 80 ? 'success' : 'warning') : 'neutral'} />
    </div>
  )
}

const weekNote = (groupBy?: ReportQuery['groupBy']) => (groupBy === 'week' ? ' Weeks are labelled by the date they start.' : '')

function TurnaroundChart({ data, groupBy }: { data: ReportResponse; groupBy?: ReportQuery['groupBy'] }) {
  // The server answers 0 for a period without completed tasks: that is "no data", not "0 hours".
  const points = turnaroundPoints(data.turnaround)
  const pts = points.filter((p) => p.avgHours !== null) as { period: string; avgHours: number }[]
  const best = [...pts].sort((a, b) => a.avgHours - b.avgHours)[0]
  const worst = [...pts].sort((a, b) => b.avgHours - a.avgHours)[0]
  const summary = pts.length ? `Average turnaround per period. Fastest: ${best.period} (${fmtHours(best.avgHours)}). Slowest: ${worst.period} (${fmtHours(worst.avgHours)}).` : 'No completed tasks in this range.'
  return (
    <ChartCard title="Turnaround time" subtitle={`Average hours from creation to completion.${weekNote(groupBy)}`} summary={summary}>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={points} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={gridStroke} />
          <XAxis dataKey="period" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={8} tickFormatter={periodTick} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} unit="h" allowDecimals={false} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} formatter={(v) => [fmtHours(Number(v)), 'Avg turnaround']} />
          <Line type="linear" dataKey="avgHours" name="Avg turnaround" stroke="var(--brand)" strokeWidth={2} dot={{ r: 3, fill: 'var(--brand)' }} activeDot={{ r: 5 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

function TrendChart({ data, groupBy }: { data: ReportResponse; groupBy?: ReportQuery['groupBy'] }) {
  const tot = data.overdueTrend.reduce((a, p) => ({ created: a.created + p.created, completed: a.completed + p.completed, overdue: a.overdue + p.overdue }), { created: 0, completed: 0, overdue: 0 })
  const summary = `Across ${plural(data.overdueTrend.length, 'period')}: ${tot.created} created, ${tot.completed} completed, ${tot.overdue} overdue.`
  return (
    <ChartCard title="Overdue trend" subtitle={`Overdue = due in that period and still overdue or finished late.${weekNote(groupBy)}`} summary={summary}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data.overdueTrend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={gridStroke} />
          <XAxis dataKey="period" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={8} tickFormatter={periodTick} />
          <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={fmtNum} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v) => (typeof v === 'number' ? fmtNum(v) : String(v))} />
          <Bar dataKey="created" name="Created" fill="var(--info)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="completed" name="Completed" fill="var(--success)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="overdue" name="Overdue" fill="var(--danger)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      <Legend items={[{ label: 'Created', color: 'var(--info)' }, { label: 'Completed', color: 'var(--success)' }, { label: 'Overdue', color: 'var(--danger)' }]} />
    </ChartCard>
  )
}

function EmployeePerformance({ data }: { data: ReportResponse }) {
  // On-time rate only exists for people who completed something (the server says 0 % otherwise): chart it as no bar, table as a dash.
  const rows = data.byEmployee.map((r) => ({ ...r, completionRate: r.assigned ? Math.round((r.completed / r.assigned) * 100) : 0, onTimeChart: r.completed ? r.onTimeRate : null }))
  const top = [...rows].sort((a, b) => b.completionRate - a.completionRate)[0]
  const summary = rows.length ? `${rows.length} employees. Highest completion rate: ${top.name} at ${top.completionRate}% (on-time ${onTimeText(top.onTimeRate, top.completed)}).` : 'No assigned tasks.'
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <ChartCard title="Employee performance" subtitle="Completion and on-time rate" summary={summary} className="xl:col-span-2">
        <ResponsiveContainer width="100%" height={Math.max(200, rows.length * 44 + 40)}>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={gridStroke} />
            <XAxis type="number" domain={[0, 100]} unit="%" tick={axisTick} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="name" width={104} tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => shortLabel(v, 16)} />
            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v, n) => [typeof v === 'number' ? `${v}%` : '—', n]} />
            <Bar dataKey="completionRate" name="Completion" fill="var(--brand)" radius={[0, 3, 3, 0]} barSize={12} />
            <Bar dataKey="onTimeChart" name="On-time" fill="var(--success)" radius={[0, 3, 3, 0]} barSize={12} />
          </BarChart>
        </ResponsiveContainer>
        <Legend items={[{ label: 'Completion %', color: 'var(--brand)' }, { label: 'On-time %', color: 'var(--success)' }]} />
      </ChartCard>
      <Card className="xl:col-span-3">
        <CardHeader title="By employee" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Employee</th>
                <th className="px-3 py-2 text-right font-medium">Assigned</th>
                <th className="px-3 py-2 text-right font-medium">Completed</th>
                <th className="px-3 py-2 text-right font-medium">Overdue</th>
                <th className="px-3 py-2 text-right font-medium">Completion</th>
                <th className="px-3 py-2 text-right font-medium">On-time</th>
                <th className="px-4 py-2 text-right font-medium">Avg turnaround</th>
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
  const cats = useLookupStore((s) => s.categories)
  // Tasks without a category are not in `byCategory`: the remainder of the summary is shown as "Uncategorised".
  const rows = reportCategoryRows(data.summary, data.byCategory).map((r) => ({ ...r, color: cats.find((c) => c.id === r.categoryId)?.color ?? (r.categoryId === UNCATEGORISED_ID ? UNCATEGORISED_COLOR : 'var(--brand)') }))
  const summary = rows.length ? `Completion rate by category: ${rows.map((r) => `${r.name} ${r.completionRate}% (${r.completed}/${r.assigned})`).join('; ')}.` : 'No categorised tasks.'
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <ChartCard title="Category performance" subtitle="Completion rate per category" summary={summary} className="xl:col-span-2">
        <ResponsiveContainer width="100%" height={Math.max(200, rows.length * 38 + 40)}>
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={gridStroke} />
            <XAxis type="number" domain={[0, 100]} unit="%" tick={axisTick} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="name" width={104} tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => shortLabel(v, 16)} />
            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v) => [`${v}%`, 'Completion rate']} />
            <Bar dataKey="completionRate" name="Completion rate" radius={[0, 4, 4, 0]} barSize={18}>
              {rows.map((r) => (
                <Cell key={r.categoryId} fill={r.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
      <Card className="xl:col-span-3">
        <CardHeader title="By category" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Category</th>
                <th className="px-3 py-2 text-right font-medium">Assigned</th>
                <th className="px-3 py-2 text-right font-medium">Completed</th>
                <th className="px-3 py-2 text-right font-medium">Overdue</th>
                <th className="px-4 py-2 text-right font-medium">Completion</th>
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
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  useEffect(() => setPage(1), [rows])
  const slice = rows.slice((page - 1) * PAGE, page * PAGE)
  return (
    <Card>
      <CardHeader title="Task details" subtitle={plural(rows.length, 'task')} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
            <tr>
              <th className="px-4 py-2 font-medium">Number</th>
              <th className="px-3 py-2 font-medium">Title</th>
              <th className="px-3 py-2 font-medium">Category</th>
              <th className="px-3 py-2 font-medium">Assignees</th>
              <th className="px-3 py-2 font-medium">Priority</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Due</th>
              <th className="px-4 py-2 font-medium">Completed</th>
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
        <nav className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-sm text-muted" aria-label="Pagination">
          <span>
            Page {page} of {pages}
          </span>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" disabled={page === pages} onClick={() => setPage(page + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </nav>
      )}
    </Card>
  )
}

function ScheduleModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [frequency, setFrequency] = useState<'weekly' | 'monthly'>('weekly')
  const [format_, setFormat] = useState<'pdf' | 'xlsx'>('pdf')
  const [recipients, setRecipients] = useState('')
  const [error, setError] = useState<string>()

  function save() {
    const list = recipients
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!list.length) return setError('Add at least one recipient')
    const bad = list.find((e) => !EMAIL_RE.test(e))
    if (bad) return setError(`"${bad}" is not a valid email`)
    toast({ kind: 'success', title: 'Schedule saved', body: `${frequency === 'weekly' ? 'Weekly' : 'Monthly'} ${format_.toUpperCase()} report to ${list.length} recipient${list.length === 1 ? '' : 's'}.` })
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Schedule report"
      description="Automatically generate this report and email it on a schedule."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save schedule</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-2 rounded-lg bg-info-soft p-3 text-xs text-info">
          <Badge tone="info">Preview</Badge>
          <span>Scheduled delivery is being built on the server. Your settings are captured here, but emails are not sent yet.</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">Frequency</span>
          <Segmented
            label="Frequency"
            value={frequency}
            onChange={setFrequency}
            options={[
              { value: 'weekly', label: 'Weekly (Mondays)' },
              { value: 'monthly', label: 'Monthly (1st)' },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">Format</span>
          <Segmented
            label="Format"
            value={format_}
            onChange={setFormat}
            options={[
              { value: 'pdf', label: 'PDF' },
              { value: 'xlsx', label: 'Excel' },
            ]}
          />
        </div>
        <Input
          label="Recipients"
          required
          value={recipients}
          onChange={(e) => {
            setRecipients(e.target.value)
            setError(undefined)
          }}
          placeholder="ceo@acme.test, ops@acme.test"
          hint="Separate emails with commas."
          error={error}
        />
        <p className="text-xs text-subtle">The report uses the filters currently applied on this page.</p>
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
  doc.text('Task performance report', left, 58)
  doc.setFontSize(9)
  doc.setTextColor(110)
  doc.text(doc.splitTextToSize(opts.filters.replace(/·/g, '|'), 760), left, 76)
  doc.text(`Generated ${format(new Date(), 'dd MMM yyyy, HH:mm')}`, left, 100)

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
    'Summary',
    ['Total tasks', 'Completed', 'Completion rate', 'Avg turnaround', 'Overdue', 'On-time rate'],
    [[s.total, s.completed, `${s.completionRate}%`, fmtHours(s.avgTurnaroundHours), s.overdue, onTimeText(s.onTimeRate, s.completed)]],
    124,
  )
  y = table(
    'By employee',
    ['Employee', 'Assigned', 'Completed', 'Overdue', 'On-time', 'Avg turnaround'],
    data.byEmployee.map((r) => [r.name, r.assigned, r.completed, r.overdue, onTimeText(r.onTimeRate, r.completed), fmtHours(r.avgTurnaroundHours)]),
    y,
  )
  if (y > 480) {
    doc.addPage()
    y = 48
  }
  y = table(
    'By category',
    ['Category', 'Assigned', 'Completed', 'Overdue', 'Completion rate'],
    reportCategoryRows(s, data.byCategory).map((r) => [r.name, r.assigned, r.completed, r.overdue, `${r.completionRate}%`]),
    y,
  )
  doc.addPage()
  table(
    'Tasks',
    ['Number', 'Title', 'Category', 'Assignees', 'Priority', 'Status', 'Due', 'Completed'],
    data.rows.map((r) => [r.number ?? '-', r.title, r.category ?? '-', r.assignees, PRIORITY_LABEL[r.priority], STATUS_LABEL[r.status], pdfDate(r.dueAt), pdfDate(r.completedAt)]),
    48,
  )

  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFontSize(8)
    doc.setTextColor(140)
    doc.text(`Page ${i} of ${pages}`, doc.internal.pageSize.getWidth() - 90, doc.internal.pageSize.getHeight() - 20)
  }
  doc.save(`tasks-report-${stamp()}.pdf`)
}

async function buildWorkbook(data: ReportResponse, filters: string, orgName?: string) {
  const s = data.summary
  const periods = data.overdueTrend.map((p) => p.period)
  await downloadWorkbook(`tasks-report-${stamp()}.xlsx`, [
    {
      name: 'Summary',
      widths: [24, 60],
      rows: [
        ['Organisation', orgName ?? ''],
        ['Report', 'Task performance report'],
        ['Filters', filters],
        ['Generated', format(new Date(), 'yyyy-MM-dd HH:mm')],
        [],
        ['Total tasks', s.total],
        ['Completed', s.completed],
        ['Completion rate (%)', s.completionRate],
        ['Avg turnaround (hours)', s.avgTurnaroundHours],
        ['Overdue', s.overdue],
        ['On-time rate (%)', s.completed ? s.onTimeRate : ''],
      ],
    },
    {
      name: 'Tasks',
      rows: data.rows.map((r) => ({
        Number: r.number ?? '',
        Title: r.title,
        Category: r.category ?? '',
        Assignees: r.assignees,
        Priority: PRIORITY_LABEL[r.priority],
        Status: STATUS_LABEL[r.status],
        'Due date': r.dueAt ? format(new Date(r.dueAt), 'yyyy-MM-dd HH:mm') : '',
        'Completed at': r.completedAt ? format(new Date(r.completedAt), 'yyyy-MM-dd HH:mm') : '',
      })),
    },
    {
      name: 'By employee',
      rows: data.byEmployee.map((r) => ({ Employee: r.name, Assigned: r.assigned, Completed: r.completed, Overdue: r.overdue, 'On-time rate (%)': r.completed ? r.onTimeRate : '', 'Avg turnaround (hours)': r.completed ? r.avgTurnaroundHours : '' })),
    },
    {
      name: 'By category',
      rows: reportCategoryRows(s, data.byCategory).map((r) => ({ Category: r.name, Assigned: r.assigned, Completed: r.completed, Overdue: r.overdue, 'Completion rate (%)': r.completionRate })),
    },
    {
      name: 'Trend',
      rows: periods.map((p, i) => ({
        Period: p,
        Created: data.overdueTrend[i].created,
        Completed: data.overdueTrend[i].completed,
        Overdue: data.overdueTrend[i].overdue,
        'Avg turnaround (hours)': data.turnaround.find((t) => t.period === p)?.avgHours ?? 0,
      })),
    },
  ])
}
