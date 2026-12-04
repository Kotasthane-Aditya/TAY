import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlarmClock, AlertTriangle, ArrowRight, BarChart3, CheckCircle2, Clock, FileSpreadsheet, Hourglass, ListChecks, PlayCircle, Repeat2, ShieldAlert, UserPlus } from 'lucide-react'
import type { AdminDashboardResponse } from '@/api/contracts'
import { dashboardApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatCard } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { cn, PRIORITY_LABEL } from '@/lib/format'
import { adminCategoryRows, fmtNum, onTimeText, shortLabel, UNCATEGORISED_ID } from '@/lib/stats'
import { useAuthStore, usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { CelebrationsWidget } from './components/CelebrationsWidget'
import { AssignModal } from './components/PeoplePicker'
import { axisTick, ChartCard, cursorFill, gridStroke, Legend, PRIORITY_COLOR, tooltipItemStyle, tooltipLabelStyle, tooltipStyle } from './shared'
import { useT, tx } from '@/i18n'

type Alert = AdminDashboardResponse['alerts'][number]
type AlertFilter = 'all' | Alert['kind']

export default function AdminDashboardPage() {
  const { t } = useT()
  const revision = useTaskStore((s) => s.revision)
  const { data, error, loading, reload } = useAsync(() => dashboardApi.admin(), [revision])
  const loadLookups = useLookupStore((s) => s.load)
  const navigate = useNavigate()
  const canAssign = usePermission('task.assign')
  const canBulk = usePermission('task.bulk')
  const canReports = usePermission('report.view')
  const canExt = usePermission('extension.approve')
  const isBusiness = useAuthStore((s) => s.user?.accountType === 'business')
  const canCelebrate = usePermission(['employee.manage', 'task.view_all']) && isBusiness

  useEffect(() => {
    void loadLookups()
  }, [loadLookups])

  return (
    <div>
      <PageHeader
        title={t('Admin dashboard')}
        subtitle={t('Organisation-wide task health, workload and alerts')}
        actions={
          <>
            {canAssign && (
              <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => navigate('/admin/tasks/assign')}>
                {t('Assign task')}</Button>
            )}
            {canBulk && (
              <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => navigate('/admin/tasks/bulk')}>
                {t('Bulk upload')}</Button>
            )}
            {canReports && (
              <Button variant="secondary" icon={<BarChart3 className="h-4 w-4" />} onClick={() => navigate('/admin/reports')}>
                {t('Reports')}</Button>
            )}
          </>
        }
      />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <DashboardSkeleton />
      ) : (
        <div className={cn('flex flex-col gap-6', loading && 'opacity-80')}>
          <Totals data={data} onOpen={(status) => navigate(status ? `/admin/tasks?status=${status}` : '/admin/tasks')} />

          <div className="grid gap-4 md:grid-cols-3">
            <Callout
              icon={<Hourglass className="h-5 w-5" />}
              tone="warning"
              title={t('Pending extension requests')}
              value={data.pendingExtensions}
              body={data.pendingExtensions ? t('Employees are waiting for a decision on new deadlines.') : t('No requests waiting.')}
              link={canExt ? { to: '/admin/extensions', label: t('Review requests') } : undefined}
            />
            <Card className="p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-fg">
                <AlarmClock className="h-4 w-4 text-info" aria-hidden /> {t('Follow-ups')}
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <Mini label={t('Pending')} value={data.followUps.pending} className="text-warning" />
                <Mini label={t('Done')} value={data.followUps.done} className="text-success" />
                <Mini label={t('Rescheduled')} value={data.followUps.rescheduled} className="text-info" />
              </dl>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Repeat2 className="h-4 w-4 text-brand" aria-hidden /> {t('Carry-forward')}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
                <Mini label={t('Tasks carried')} value={data.carryForward.tasks} />
                <Mini label={t('Aging (over threshold)')} value={data.carryForward.aging} className={data.carryForward.aging ? 'text-danger' : undefined} />
              </dl>
            </Card>
          </div>

          {canCelebrate && <CelebrationsWidget />}

          <div className="grid gap-4 lg:grid-cols-3">
            <CategoryChart data={data} className="lg:col-span-2" />
            <PriorityDonut data={data} />
          </div>

          <Workload data={data} />
          <Alerts alerts={data.alerts} canAssign={canAssign} />
        </div>
      )}
    </div>
  )
}

function Totals({ data, onOpen }: { data: AdminDashboardResponse; onOpen: (status?: string) => void }) {
  const { t } = useT()
  const totals = data.totals
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <StatCard label={t('Total')} value={totals.total} icon={<ListChecks className="h-5 w-5" />} tone="brand" onClick={() => onOpen()} />
      <StatCard label={t('Pending')} value={totals.pending} icon={<Clock className="h-5 w-5" />} tone="neutral" onClick={() => onOpen('pending')} />
      <StatCard label={t('In progress')} value={totals.inProgress} icon={<PlayCircle className="h-5 w-5" />} tone="info" onClick={() => onOpen('in_progress')} />
      <StatCard label={t('Completed')} value={totals.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" onClick={() => onOpen('completed')} />
      <StatCard label={t('Overdue')} value={totals.overdue} icon={<AlertTriangle className="h-5 w-5" />} tone="danger" onClick={() => onOpen('overdue')} />
      <StatCard label={t('Escalated')} value={totals.escalated} icon={<ShieldAlert className="h-5 w-5" />} tone="warning" />
    </div>
  )
}

function Mini({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="rounded-lg bg-surface-2 px-2 py-2">
      <dd className={cn('text-xl font-semibold text-fg tabular-nums', className)}>{fmtNum(value)}</dd>
      <dt className="text-[11px] text-subtle">{label}</dt>
    </div>
  )
}

function Callout({ icon, title, value, body, link, tone }: { icon: React.ReactNode; title: string; value: number; body: string; link?: { to: string; label: string }; tone: 'warning' | 'info' }) {
  return (
    <Card className={cn('flex flex-col gap-2 p-4', value > 0 && (tone === 'warning' ? 'border-warning/40' : 'border-info/40'))}>
      <div className="flex items-center gap-3">
        <span className={cn('rounded-xl p-2', tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-info-soft text-info')}>{icon}</span>
        <div>
          <p className="text-sm font-semibold text-fg">{title}</p>
          <p className="text-2xl font-semibold text-fg tabular-nums">{fmtNum(value)}</p>
        </div>
      </div>
      <p className="text-xs text-muted">{body}</p>
      {link && (
        <Link to={link.to} className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-strong hover:underline">
          {link.label} <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      )}
    </Card>
  )
}

function CategoryChart({ data, className }: { data: AdminDashboardResponse; className?: string }) {
  const { t } = useT()
  // The server only lists tasks that have a category: the rest of the total is shown as "Uncategorised".
  const rows = adminCategoryRows(data.byCategory, data.totals)
  const top = rows.find((r) => r.categoryId !== UNCATEGORISED_ID)
  const summary = rows.length
    ? t('Tasks per category. {list}.', { list: rows.map((r) => t('{name}: {count, plural, one {# task} other {# tasks}}, {overdue} overdue', { name: r.name, count: r.count, overdue: r.overdue })).join('; ') }) + (top ? ` ${t('Busiest: {name}.', { name: top.name })}` : '')
    : t('No tasks yet.')
  return (
    <ChartCard title={t('Tasks by category')} subtitle={t('All {num} tasks, with the overdue ones overlaid', { num: fmtNum(data.totals.total) })} summary={summary} className={className}>
      {rows.length === 0 ? (
        <EmptyState title={t('No tasks yet')} />
      ) : (
        <>
          <ResponsiveContainer width="100%" height={Math.max(180, rows.length * 38 + 36)}>
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barGap={-18}>
              <CartesianGrid horizontal={false} stroke={gridStroke} />
              <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={fmtNum} />
              <YAxis type="category" dataKey="name" width={112} tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => shortLabel(v, 30)} />
              <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v) => (typeof v === 'number' ? fmtNum(v) : String(v))} />
              <Bar dataKey="count" name={t('Total')} barSize={18} radius={[0, 4, 4, 0]}>
                {rows.map((r) => (
                  <Cell key={r.categoryId} fill={r.color} fillOpacity={0.85} />
                ))}
              </Bar>
              <Bar dataKey="overdue" name={t('Overdue')} barSize={18} fill="var(--danger)" fillOpacity={0.9} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <Legend items={[{ label: t('Total (category colour)'), color: 'var(--subtle)' }, { label: t('Overdue'), color: 'var(--danger)' }]} />
        </>
      )}
    </ChartCard>
  )
}

function PriorityDonut({ data }: { data: AdminDashboardResponse }) {
  const { t } = useT()
  const rows = data.byPriority.map((p) => ({ ...p, name: PRIORITY_LABEL[p.priority] }))
  const total = rows.reduce((a, b) => a + b.count, 0)
  const slices = rows.filter((r) => r.count > 0)
  const summary = t('{total} open tasks by priority: {list}.', { total: fmtNum(total), list: rows.map((r) => `${r.name} ${r.count}`).join(', ') })
  return (
    <ChartCard title={t('Open tasks by priority')} summary={summary}>
      {total === 0 ? (
        <EmptyState title={t('No open tasks')} />
      ) : (
        <>
          <div className="relative">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={slices} dataKey="count" nameKey="name" innerRadius={60} outerRadius={90} paddingAngle={slices.length > 1 ? 2 : 0} stroke={slices.length > 1 ? 'var(--surface)' : 'none'} endAngle={slices.length > 1 ? 360 : 359.9}>
                  {slices.map((r) => (
                    <Cell key={r.priority} fill={PRIORITY_COLOR[r.priority]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} formatter={(v) => (typeof v === 'number' ? fmtNum(v) : String(v))} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-semibold text-fg tabular-nums">{fmtNum(total)}</span>
              <span className="text-xs text-subtle">{t('open')}</span>
            </div>
          </div>
          <Legend items={rows.map((r) => ({ label: `${r.name} · ${fmtNum(r.count)}`, color: PRIORITY_COLOR[r.priority] }))} />
        </>
      )}
    </ChartCard>
  )
}

function Workload({ data }: { data: AdminDashboardResponse }) {
  const { t } = useT()
  const rows = [...data.workload].sort((a, b) => b.open + b.overdue - (a.open + a.overdue))
  const max = Math.max(1, ...rows.map((r) => r.open + r.overdue))
  const busiest = rows[0]
  const summary = rows.length ? t('Workload across {count} active people. Busiest: {name} with {open} open and {overdue} overdue.', { count: rows.length, name: busiest.name, open: busiest.open, overdue: busiest.overdue }) : t('No active employees.')
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <ChartCard title={t('Employee workload')} subtitle={t('Open, overdue and completed tasks')} summary={summary} className="xl:col-span-2">
        {rows.length === 0 ? (
          <EmptyState title={t('No active employees')} />
        ) : (
          <>
            <ResponsiveContainer width="100%" height={Math.max(200, rows.length * 36 + 40)}>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={gridStroke} />
            <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={fmtNum} />
            <YAxis type="category" dataKey="name" width={104} tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => shortLabel(v, 30)} />
            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={cursorFill} formatter={(v) => (typeof v === 'number' ? fmtNum(v) : String(v))} />
            <Bar dataKey="open" name={t('Open')} stackId="w" fill="var(--brand)" />
            <Bar dataKey="overdue" name={t('Overdue')} stackId="w" fill="var(--danger)" />
            <Bar dataKey="completed" name={t('Completed')} stackId="w" fill="var(--success)" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
        <Legend items={[{ label: t('Open'), color: 'var(--brand)' }, { label: t('Overdue'), color: 'var(--danger)' }, { label: t('Completed'), color: 'var(--success)' }]} />
          </>
        )}
      </ChartCard>
      <Card className="xl:col-span-3">
        <CardHeader title={t('Workload by person')} subtitle={t('Sorted by current load')} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-subtle uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">{t('Employee')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Open')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Overdue')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('Completed')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('On-time')}</th>
                <th className="px-4 py-2 font-medium">{t('Load')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const load = r.open + r.overdue
                return (
                  <tr key={r.userId} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 font-medium text-fg">{r.name}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(r.open)}</td>
                    <td className={cn('px-3 py-2.5 text-right tabular-nums', r.overdue ? 'text-danger' : 'text-muted')}>{fmtNum(r.overdue)}</td>
                    <td className="px-3 py-2.5 text-right text-muted tabular-nums">{fmtNum(r.completed)}</td>
                    <td className={cn('px-3 py-2.5 text-right tabular-nums', !r.completed ? 'text-muted' : r.onTimeRate >= 80 ? 'text-success' : r.onTimeRate >= 50 ? 'text-warning' : 'text-danger')}>{onTimeText(r.onTimeRate, r.completed)}</td>
                    <td className="px-4 py-2.5">
                      <div className="h-2 w-full min-w-24 overflow-hidden rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={load} aria-label={t('{name} workload', { name: r.name })}>
                        <div className="flex h-full" style={{ width: `${(load / max) * 100}%` }}>
                          <div className="h-full bg-brand" style={{ flex: r.open }} />
                          <div className="h-full bg-danger" style={{ flex: r.overdue }} />
                        </div>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

const KIND: Record<Alert['kind'], { label: string; tone: 'danger' | 'warning' | 'info' }> = {
  overdue: { label: tx('Overdue'), tone: 'danger' },
  aging: { label: tx('Aging'), tone: 'warning' },
  escalated: { label: tx('Escalated'), tone: 'info' },
}

function Alerts({ alerts, canAssign }: { alerts: Alert[]; canAssign: boolean }) {
  const { t } = useT()
  const [filter, setFilter] = useState<AlertFilter>('all')
  const [action, setAction] = useState<{ alert: Alert; mode: 'reassign' | 'escalate' }>()
  const counts = useMemo(() => ({ all: alerts.length, overdue: alerts.filter((a) => a.kind === 'overdue').length, aging: alerts.filter((a) => a.kind === 'aging').length, escalated: alerts.filter((a) => a.kind === 'escalated').length }), [alerts])
  const list = filter === 'all' ? alerts : alerts.filter((a) => a.kind === filter)

  return (
    <Card>
      <CardHeader title={t('Alerts')} subtitle={t('Tasks that need attention')} />
      <div className="flex flex-wrap gap-2 border-b border-border px-5 py-3" role="group" aria-label={t('Filter alerts')}>
        {(['all', 'overdue', 'aging', 'escalated'] as AlertFilter[]).map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', filter === f ? 'border-brand bg-brand-soft text-brand-strong' : 'border-border text-muted hover:text-fg')}
          >
            {f === 'all' ? t('All') : t(KIND[f].label)} <span className="tabular-nums">({counts[f]})</span>
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title={t('Nothing needs attention')} body={t('No tasks match this filter.')} />
      ) : (
        <ul className="divide-y divide-border">
          {list.map((a) => (
            <li key={`${a.kind}-${a.taskId}`} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={KIND[a.kind].tone}>{t(KIND[a.kind].label)}</Badge>
                  <Link to={`/app/tasks/${a.taskId}`} className="min-w-0 truncate text-sm font-medium text-fg hover:text-brand-strong hover:underline">
                    {a.number && <span className="mr-1.5 text-subtle">{a.number}</span>}
                    {a.title}
                  </Link>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {t(a.detail)}
                  {a.assigneeNames.length > 0 && <> · {a.assigneeNames.join(', ')}</>}
                </p>
              </div>
              {canAssign && (
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setAction({ alert: a, mode: 'reassign' })}>
                    {t('Reassign')}</Button>
                  {a.kind !== 'escalated' && (
                    <Button size="sm" variant="outline" onClick={() => setAction({ alert: a, mode: 'escalate' })}>
                      {t('Escalate')}</Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <AssignModal
        open={!!action}
        onClose={() => setAction(undefined)}
        taskIds={action ? [action.alert.taskId] : []}
        mode={action?.mode ?? 'reassign'}
        subject={action ? `${action.alert.number ? action.alert.number + ' · ' : ''}${action.alert.title}` : undefined}
      />
    </Card>
  )
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 lg:col-span-2" />
        <Skeleton className="h-72" />
      </div>
      <Skeleton className="h-64" />
    </div>
  )
}
