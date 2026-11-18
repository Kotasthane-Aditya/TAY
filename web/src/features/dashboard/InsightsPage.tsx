import { useMemo } from 'react'
import { differenceInHours, eachDayOfInterval, format, startOfWeek, subDays } from 'date-fns'
import { AlertTriangle, CheckCircle2, Clock, Gauge } from 'lucide-react'
import type { ProductivityStats, ReportResponse } from '@/api/contracts'
import type { Priority, Task } from '@/types/models'
import { ApiError } from '@/api/http'
import { dashboardApi, reportApi } from '@/api/services'
import { ErrorState, PageHeader, Skeleton, StatCard } from '@/components/ui/primitives'
import { ChartCard, ChartLegend, SimpleBarChart, StatusDonut, TrendChart } from '@/components/charts'
import { OfflineBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { PRIORITY_LABEL } from '@/lib/format'
import { usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { fetchTasks, useTaskStore } from '@/store/taskStore'

/** Mirrors the server's ProductivityStats so the page still works from the offline cache. */
function computeStats(tasks: Task[]): ProductivityStats {
  const completed = tasks.filter((t) => t.status === 'completed')
  const onTime = completed.filter((t) => !t.dueAt || (t.completedAt && new Date(t.completedAt) <= new Date(t.dueAt)))
  const key = (iso: string) => format(new Date(iso), 'yyyy-MM-dd')
  return {
    completed: completed.length,
    pending: tasks.filter((t) => t.status === 'pending').length,
    inProgress: tasks.filter((t) => t.status === 'in_progress').length,
    overdue: tasks.filter((t) => t.status === 'overdue').length,
    onTimeRate: completed.length ? Math.round((onTime.length / completed.length) * 100) : 100,
    trend: eachDayOfInterval({ start: subDays(new Date(), 13), end: new Date() }).map((d) => {
      const k = format(d, 'yyyy-MM-dd')
      return { date: k, completed: completed.filter((t) => t.completedAt && key(t.completedAt) === k).length, created: tasks.filter((t) => key(t.createdAt) === k).length }
    }),
  }
}

/** Weekly average turnaround (created → completed) over the last 30 days. */
function computeTurnaround(tasks: Task[]) {
  const since = subDays(new Date(), 30)
  const weeks = Array.from(new Set(eachDayOfInterval({ start: since, end: new Date() }).map((d) => format(startOfWeek(d), 'dd MMM'))))
  const done = tasks.filter((t) => t.completedAt && new Date(t.completedAt) >= since)
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0)
  const hours = (t: Task) => Math.max(differenceInHours(new Date(t.completedAt!), new Date(t.createdAt)), 1)
  return {
    series: weeks.map((w) => ({ period: `Wk ${w}`, avgHours: avg(done.filter((t) => format(startOfWeek(new Date(t.completedAt!)), 'dd MMM') === w).map(hours)) })),
    avgHours: avg(done.map(hours)),
  }
}

const fmtHours = (h: number) => (h >= 48 ? `${Math.round(h / 24)}d` : `${h}h`)
const PRIORITY_COLOR: Record<Priority, string> = { high: 'var(--danger)', medium: 'var(--warning)', low: 'var(--info)' }

export default function InsightsPage() {
  const revision = useTaskStore((s) => s.revision)
  const canReport = usePermission('report.view')
  const categories = useLookupStore((s) => s.categories)

  const { data, error, loading, reload } = useAsync(async () => {
    const [tasksRes, dash, report] = await Promise.all([
      fetchTasks({ scope: 'mine' }),
      dashboardApi.personal().catch((e) => {
        if (e instanceof ApiError && e.retryable) return undefined
        throw e
      }),
      canReport ? reportApi.run({ from: subDays(new Date(), 30).toISOString(), to: new Date().toISOString(), groupBy: 'week' }).catch(() => undefined as ReportResponse | undefined) : Promise.resolve(undefined),
    ])
    return { tasks: tasksRes.items, fromCache: tasksRes.fromCache || !dash, stats: dash?.stats ?? computeStats(tasksRes.items), report }
  }, [revision, canReport])

  const derived = useMemo(() => {
    if (!data) return undefined
    const { tasks } = data
    const byCat = new Map<string, number>()
    for (const t of tasks) byCat.set(t.categoryId ?? '', (byCat.get(t.categoryId ?? '') ?? 0) + 1)
    const categoryData = [...byCat.entries()]
      .map(([id, count]) => {
        const c = categories.find((x) => x.id === id)
        return { name: c?.name ?? 'Uncategorised', count, color: c?.color ?? 'var(--subtle)' }
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
    const priorityData = (['high', 'medium', 'low'] as Priority[]).map((p) => ({ name: PRIORITY_LABEL[p], value: tasks.filter((t) => t.priority === p).length, color: PRIORITY_COLOR[p] }))
    const turnaround = data.report ? { series: data.report.turnaround, avgHours: data.report.summary.avgTurnaroundHours } : computeTurnaround(tasks)
    const onTimeRate = data.report?.summary.onTimeRate ?? data.stats.onTimeRate
    return { categoryData, priorityData, turnaround, onTimeRate }
  }, [data, categories])

  if (error && !data) return <ErrorState error={error} onRetry={reload} />

  const s = data?.stats
  const statusData = s
    ? [
        { name: 'Completed', count: s.completed, color: 'var(--success)' },
        { name: 'Pending', count: s.pending, color: 'var(--subtle)' },
        { name: 'In progress', count: s.inProgress, color: 'var(--info)' },
        { name: 'Overdue', count: s.overdue, color: 'var(--danger)' },
      ]
    : []
  const trendTotals = s ? { completed: s.trend.reduce((a, b) => a + b.completed, 0), created: s.trend.reduce((a, b) => a + b.created, 0) } : undefined

  return (
    <div className="space-y-6">
      <PageHeader title="Insights" subtitle="How you’re tracking on your own work." actions={data?.fromCache ? <OfflineBadge /> : undefined} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!s || !derived ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <StatCard label="Completed" value={s.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
            <StatCard label="Pending" value={s.pending + s.inProgress} hint={`${s.inProgress} in progress`} icon={<Clock className="h-5 w-5" />} tone="info" />
            <StatCard label="Overdue" value={s.overdue} icon={<AlertTriangle className="h-5 w-5" />} tone={s.overdue ? 'danger' : 'success'} />
            <StatCard label="On-time rate" value={`${derived.onTimeRate}%`} hint={derived.turnaround.avgHours ? `Avg turnaround ${fmtHours(derived.turnaround.avgHours)}` : undefined} icon={<Gauge className="h-5 w-5" />} tone={derived.onTimeRate >= 80 ? 'success' : derived.onTimeRate >= 60 ? 'warning' : 'danger'} />
          </>
        )}
      </div>

      {loading && !data ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : (
        s &&
        derived && (
          <div className="grid gap-5 lg:grid-cols-2">
            <ChartCard title="Completed vs pending" subtitle="All your tasks by status" summary={statusData.map((d) => `${d.name}: ${d.count}`).join(', ')}>
              <SimpleBarChart data={statusData} xKey="name" colorKey="color" series={[{ key: 'count', label: 'Tasks', color: 'var(--brand)' }]} />
            </ChartCard>

            <ChartCard
              title="14-day trend"
              subtitle="Tasks completed vs created per day"
              summary={`In the last 14 days you completed ${trendTotals!.completed} tasks and created ${trendTotals!.created}.`}
              footer={
                <ChartLegend
                  items={[
                    { label: 'Completed', color: 'var(--success)', value: trendTotals!.completed },
                    { label: 'Created', color: 'var(--brand)', value: trendTotals!.created },
                  ]}
                />
              }
            >
              <TrendChart
                kind="line"
                data={s.trend}
                xKey="date"
                xFormatter={(d) => format(new Date(`${d}T00:00`), 'd MMM')}
                series={[
                  { key: 'completed', label: 'Completed', color: 'var(--success)' },
                  { key: 'created', label: 'Created', color: 'var(--brand)' },
                ]}
              />
            </ChartCard>

            <ChartCard
              title="Tasks by category"
              summary={derived.categoryData.length ? derived.categoryData.map((d) => `${d.name}: ${d.count}`).join(', ') : 'No tasks yet.'}
              height={Math.max(200, derived.categoryData.length * 34)}
            >
              <SimpleBarChart layout="vertical" data={derived.categoryData} xKey="name" colorKey="color" series={[{ key: 'count', label: 'Tasks', color: 'var(--brand)' }]} />
            </ChartCard>

            <ChartCard
              title="Tasks by priority"
              summary={derived.priorityData.map((d) => `${d.name}: ${d.value}`).join(', ')}
              height={200}
              footer={<ChartLegend items={derived.priorityData.map((d) => ({ label: d.name, color: d.color, value: d.value }))} />}
            >
              <StatusDonut data={derived.priorityData} center={data!.tasks.length} centerLabel="tasks" />
            </ChartCard>

            <ChartCard
              className="lg:col-span-2"
              title="Turnaround time"
              subtitle={data!.report ? 'Average hours from creation to completion, by week (last 30 days, from reports)' : 'Average hours from creation to completion, by week (last 30 days)'}
              summary={`Average turnaround ${fmtHours(derived.turnaround.avgHours)}. ${derived.turnaround.series.map((p) => `${p.period}: ${p.avgHours} hours`).join(', ')}.`}
              height={220}
            >
              <SimpleBarChart data={derived.turnaround.series} xKey="period" series={[{ key: 'avgHours', label: 'Avg hours', color: 'var(--brand)' }]} yFormatter={(v) => `${v}h`} />
            </ChartCard>
          </div>
        )
      )}
    </div>
  )
}
