import { useMemo } from 'react'
import { eachDayOfInterval, format, subDays } from 'date-fns'
import { AlertTriangle, CheckCircle2, Clock, Gauge } from 'lucide-react'
import type { ProductivityStats } from '@/api/contracts'
import type { Priority, Task } from '@/types/models'
import { ApiError } from '@/api/http'
import { dashboardApi } from '@/api/services'
import { ErrorState, PageHeader, Skeleton, StatCard } from '@/components/ui/primitives'
import { ChartCard, ChartLegend, SimpleBarChart, StatusDonut, TrendChart } from '@/components/charts'
import { OfflineBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { fmtPattern, fmtPeriod, PRIORITY_LABEL } from '@/lib/format'
import { categoryBreakdown, computeTurnaround, fmtHoursShort, onTimeText, onTimeTone } from '@/lib/stats'
import { useLookupStore } from '@/store/lookupStore'
import { fetchTasks, useTaskStore } from '@/store/taskStore'
import { useT } from '@/i18n'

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

const NoData = ({ children }: { children: string }) => <p className="flex h-full items-center justify-center px-4 text-center text-sm text-subtle">{children}</p>

const PRIORITY_COLOR: Record<Priority, string> = { high: 'var(--danger)', medium: 'var(--warning)', low: 'var(--info)' }

export default function InsightsPage() {
  const { t } = useT()
  const revision = useTaskStore((s) => s.revision)
  const categories = useLookupStore((s) => s.categories)

  // Everything on this page is about the signed-in user's own tasks. (The /reports endpoint covers the whole organisation
  // for admins and managers, so it is not used here: it made "your" on-time rate and turnaround organisation-wide.)
  const { data, error, loading, reload } = useAsync(async () => {
    const [tasksRes, dash] = await Promise.all([
      fetchTasks({ scope: 'mine' }),
      dashboardApi.personal().catch((e) => {
        if (e instanceof ApiError && e.retryable) return undefined
        throw e
      }),
    ])
    return { tasks: tasksRes.items, fromCache: tasksRes.fromCache || !dash, stats: dash?.stats ?? computeStats(tasksRes.items) }
  }, [revision])

  const derived = useMemo(() => {
    if (!data) return undefined
    const { tasks } = data
    const categoryData = categoryBreakdown(tasks, categories, 8, t)
    const priorityData = (['high', 'medium', 'low'] as Priority[]).map((p) => ({ name: PRIORITY_LABEL[p], value: tasks.filter((t) => t.priority === p).length, color: PRIORITY_COLOR[p] }))
    const turnaround = computeTurnaround(tasks)
    return { categoryData, priorityData, turnaround, onTimeRate: data.stats.onTimeRate }
  }, [data, categories, t])

  if (error && !data) return <ErrorState error={error} onRetry={reload} />

  const s = data?.stats
  const statusData = s
    ? [
        { name: t('Completed'), count: s.completed, color: 'var(--success)' },
        { name: t('Pending'), count: s.pending, color: 'var(--subtle)' },
        { name: t('In progress'), count: s.inProgress, color: 'var(--info)' },
        { name: t('Overdue'), count: s.overdue, color: 'var(--danger)' },
      ]
    : []
  const trendTotals = s ? { completed: s.trend.reduce((a, b) => a + b.completed, 0), created: s.trend.reduce((a, b) => a + b.created, 0) } : undefined

  return (
    <div className="space-y-6">
      <PageHeader title={t('Insights')} subtitle={t('How you’re tracking on your own work.')} actions={data?.fromCache ? <OfflineBadge /> : undefined} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!s || !derived ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <StatCard label={t('Completed')} value={s.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
            <StatCard label={t('Pending')} value={s.pending + s.inProgress} hint={t('{inProgress} in progress', { inProgress: s.inProgress })} icon={<Clock className="h-5 w-5" />} tone="info" />
            <StatCard label={t('Overdue')} value={s.overdue} icon={<AlertTriangle className="h-5 w-5" />} tone={s.overdue ? 'danger' : 'success'} />
            <StatCard label={t('On-time rate')} value={onTimeText(derived.onTimeRate, s.completed)} hint={derived.turnaround.avgHours ? t('Avg turnaround {hoursShort}', { hoursShort: fmtHoursShort(derived.turnaround.avgHours, t) }) : undefined} icon={<Gauge className="h-5 w-5" />} tone={onTimeTone(derived.onTimeRate, s.completed)} />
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
            <ChartCard title={t('Completed vs pending')} subtitle={t('All your tasks by status')} summary={statusData.map((d) => `${d.name}: ${d.count}`).join(', ')}>
              <SimpleBarChart data={statusData} xKey="name" colorKey="color" series={[{ key: 'count', label: t('Tasks'), color: 'var(--brand)' }]} />
            </ChartCard>

            <ChartCard
              title={t('14-day trend')}
              subtitle={t('Tasks completed vs created per day')}
              summary={t('In the last 14 days you completed {completed, plural, one {# task} other {# tasks}} and created {created}.', { completed: trendTotals!.completed, created: trendTotals!.created })}
              footer={
                <ChartLegend
                  items={[
                    { label: t('Completed'), color: 'var(--success)', value: trendTotals!.completed },
                    { label: t('Created'), color: 'var(--brand)', value: trendTotals!.created },
                  ]}
                />
              }
            >
              <TrendChart
                kind="line"
                data={s.trend}
                xKey="date"
                xFormatter={(d) => fmtPattern(new Date(`${d}T00:00`), 'd MMM', { day: 'numeric', month: 'short' })}
                series={[
                  { key: 'completed', label: t('Completed'), color: 'var(--success)' },
                  { key: 'created', label: t('Created'), color: 'var(--brand)' },
                ]}
              />
            </ChartCard>

            <ChartCard
              title={t('Tasks by category')}
              summary={derived.categoryData.length ? derived.categoryData.map((d) => `${d.name}: ${d.count}`).join(', ') : t('No tasks yet.')}
              height={Math.max(200, derived.categoryData.length * 34)}
            >
              {derived.categoryData.length ? <SimpleBarChart layout="vertical" data={derived.categoryData} xKey="name" colorKey="color" series={[{ key: 'count', label: t('Tasks'), color: 'var(--brand)' }]} /> : <NoData>{t('No tasks yet.')}</NoData>}
            </ChartCard>

            <ChartCard
              title={t('Tasks by priority')}
              summary={derived.priorityData.map((d) => `${d.name}: ${d.value}`).join(', ')}
              height={200}
              footer={<ChartLegend items={derived.priorityData.map((d) => ({ label: d.name, color: d.color, value: d.value }))} />}
            >
              <StatusDonut data={derived.priorityData} center={data!.tasks.length} centerLabel={t('tasks')} />
            </ChartCard>

            <ChartCard
              className="lg:col-span-2"
              title={t('Turnaround time')}
              subtitle={t('Average hours from creation to completion, by week (last 30 days; weeks start on Monday)')}
              summary={
                derived.turnaround.series.some((p) => p.avgHours !== null)
                  ? t('Average turnaround {hoursShort}. {details}.', { hoursShort: fmtHoursShort(derived.turnaround.avgHours, t), details: derived.turnaround.series.map((p) => (p.avgHours === null ? t('{period}: nothing completed', { period: fmtPeriod(p.period) }) : t('{period}: {hours, plural, one {# hour} other {# hours}}', { period: fmtPeriod(p.period), hours: p.avgHours }))).join(', ') })
                  : t('You have not completed any task in the last 30 days.')
              }
              height={220}
            >
              {derived.turnaround.series.some((p) => p.avgHours !== null) ? <SimpleBarChart data={derived.turnaround.series.map((p) => ({ ...p, period: fmtPeriod(p.period, 'compact') }))} xKey="period" series={[{ key: 'avgHours', label: t('Avg hours'), color: 'var(--brand)' }]} yFormatter={(v) => t('{count}h', { count: v })} /> : <NoData>{t('No completed tasks in the last 30 days.')}</NoData>}
            </ChartCard>
          </div>
        )
      )}
    </div>
  )
}
