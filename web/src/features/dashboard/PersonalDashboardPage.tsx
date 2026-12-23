import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { format } from 'date-fns'
import { AlarmClock, AlertTriangle, ArrowRight, CalendarCheck, CheckCircle2, CloudOff, Gauge, Hourglass, Mic, SendHorizontal, Sparkles } from 'lucide-react'
import type { FollowUp, Task } from '@/types/models'
import { dashboardApi, extensionApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, ErrorState, Skeleton, StatCard } from '@/components/ui/primitives'
import { ChartCard, ChartLegend, StatusDonut, TrendChart } from '@/components/charts'
import { DueLabel, PriorityBadge, TaskFlags } from '@/components/tasks/TaskBits'
import { markFollowUpDone, RescheduleFollowUpModal } from '@/components/tasks/FollowUpModal'
import { ExtensionStatusBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtDate, fmtPattern } from '@/lib/format'
import { onTimeText, onTimeTone } from '@/lib/stats'
import { dominantKind } from '@/lib/taskKind'
import { useAuthStore } from '@/store/authStore'
import { useIntakeStore } from '@/store/intakeStore'
import { useSyncStore } from '@/store/syncStore'
import { taskCommands, useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { rich } from '@/lib/rich'
import { useT } from '@/i18n'

function greeting(t: (key: string, vars?: Record<string, string>) => string, name: string) {
  const h = new Date().getHours()
  return h < 12 ? t('Good morning, {name}', { name }) : h < 17 ? t('Good afternoon, {name}', { name }) : t('Good evening, {name}', { name })
}

const dayLong = (d: Date) => fmtPattern(d, 'EEEE, d MMMM yyyy', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const dayShort = (d: Date) => fmtPattern(d, 'd MMM', { day: 'numeric', month: 'short' })
const timeShort = (d: Date) => fmtPattern(d, 'h:mm a', { hour: 'numeric', minute: '2-digit' })

export default function PersonalDashboardPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)!
  const revision = useTaskStore((s) => s.revision)
  const online = useSyncStore((s) => s.online)
  const { data, error, loading, reload } = useAsync(() => dashboardApi.personal(), [revision, online])
  const [resched, setResched] = useState<FollowUp & { taskTitle: string }>()

  const today = format(new Date(), 'yyyy-MM-dd')
  const s = data?.stats
  // The task list is split into Individual / Organizational: send tiles to the one holding most of their tasks.
  const kindParam = (tasks: Task[] | undefined) => `kind=${dominantKind(tasks ?? [], user.id, user.accountType === 'business' ? 'organizational' : 'individual')}`
  const tasksLink = (query: string, tasks: Task[] | undefined) => `/app/tasks?${[query, kindParam(tasks)].filter(Boolean).join('&')}`

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-subtle">{dayLong(new Date())}</p>
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">{greeting(t, user.name.split(' ')[0])}</h1>
      </div>

      <QuickCapture />

      {error && !data ? (
        <div className="space-y-3">
          <ErrorState error={error} onRetry={online ? reload : undefined} />
          <p className="text-center text-sm text-muted">
            {!online && <CloudOff className="mr-1 inline h-4 w-4" aria-hidden />}
            {rich(t('Your saved tasks are still available — {link}'), {
              link: (
                <Link to="/app/tasks" className="font-medium text-brand hover:underline">
                  {t('open your task list')}
                </Link>
              ),
            })}
          </p>
        </div>
      ) : (
        <>
          {/* Stats */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {loading && !data ? (
              Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)
            ) : (
              <>
                <StatCard label={t('Due today')} value={data!.today.length} icon={<CalendarCheck className="h-5 w-5" />} tone="brand" onClick={() => navigate(tasksLink(`from=${today}&to=${today}&status=pending&status=in_progress`, data?.today))} />
                <StatCard label={t('Overdue')} value={data!.overdue.length} icon={<AlertTriangle className="h-5 w-5" />} tone={data!.overdue.length ? 'danger' : 'success'} onClick={() => navigate(tasksLink('status=overdue', data?.overdue))} />
                <StatCard label={t('Follow-ups')} value={data!.followUps.length} hint={t('pending')} icon={<AlarmClock className="h-5 w-5" />} tone="info" onClick={() => navigate('/app/follow-ups')} />
                <StatCard label={t('On-time rate')} value={onTimeText(s!.onTimeRate, s!.completed)} hint={s!.completed ? undefined : t('Nothing completed yet')} icon={<Gauge className="h-5 w-5" />} tone={onTimeTone(s!.onTimeRate, s!.completed)} onClick={() => navigate(tasksLink('status=completed', [...(data?.today ?? []), ...(data?.overdue ?? []), ...(data?.upcoming ?? [])]))} />
              </>
            )}
          </div>

          {data && (
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="space-y-5 lg:col-span-2">
                <Section title={t('Today')} subtitle={data.today.length ? t('{count, plural, one {# task due today} other {# tasks due today}}', { count: data.today.length }) : undefined} link={{ to: tasksLink(`from=${today}&to=${today}`, data.today), label: t('View all') }}>
                  {data.today.length ? <QuickList tasks={data.today} /> : <Empty>{t('Nothing due today. Enjoy the breathing room.')}</Empty>}
                </Section>

                {data.overdue.length > 0 && (
                  <Section title={<span className="text-danger">{t('Overdue')}</span>} subtitle={t('These have slipped past their deadline')} accent link={{ to: tasksLink('status=overdue', data.overdue), label: t('View all') }}>
                    <QuickList tasks={data.overdue} />
                  </Section>
                )}

                <Section title={t('Upcoming deadlines')} subtitle={t('Next 7 days')} link={{ to: tasksLink('view=calendar', data.upcoming), label: t('Calendar') }}>
                  {data.upcoming.length ? <UpcomingByDay tasks={data.upcoming} /> : <Empty>{t('No deadlines in the next week.')}</Empty>}
                </Section>
              </div>

              <div className="space-y-5">
                <Section title={t('Pending follow-ups')} link={{ to: '/app/follow-ups', label: t('All') }}>
                  {data.followUps.length ? (
                    <ul className="divide-y divide-border">
                      {[...data.followUps]
                        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
                        .slice(0, 5)
                        .map((f) => (
                          <FollowUpRow key={f.id} f={f} onReschedule={() => setResched(f)} />
                        ))}
                    </ul>
                  ) : (
                    <Empty>{t('No follow-ups pending.')}</Empty>
                  )}
                </Section>

                <ChartCard
                  title={t('Last 14 days')}
                  subtitle={t('Completed and created per day')}
                  summary={t('Over the last 14 days you completed {completed, plural, one {# task} other {# tasks}} and created {created}.', { completed: s!.trend.reduce((a, b) => a + b.completed, 0), created: s!.trend.reduce((a, b) => a + b.created, 0) })}
                  height={160}
                  footer={
                    <ChartLegend
                      items={[
                        { label: t('Completed'), color: 'var(--success)' },
                        { label: t('Created'), color: 'var(--brand)' },
                      ]}
                    />
                  }
                >
                  <TrendChart
                    data={s!.trend}
                    xKey="date"
                    xFormatter={(d) => dayShort(new Date(`${d}T00:00`))}
                    series={[
                      { key: 'completed', label: t('Completed'), color: 'var(--success)' },
                      { key: 'created', label: t('Created'), color: 'var(--brand)' },
                    ]}
                  />
                </ChartCard>

                <ChartCard
                  title={t('Status mix')}
                  summary={t('{completed} completed, {pending} pending, {inProgress} in progress, {overdue} overdue.', { completed: s!.completed, pending: s!.pending, inProgress: s!.inProgress, overdue: s!.overdue })}
                  height={170}
                  footer={
                    <ChartLegend
                      items={[
                        { label: t('Completed'), color: 'var(--success)', value: s!.completed },
                        { label: t('Pending'), color: 'var(--subtle)', value: s!.pending },
                        { label: t('In progress'), color: 'var(--info)', value: s!.inProgress },
                        { label: t('Overdue'), color: 'var(--danger)', value: s!.overdue },
                      ]}
                    />
                  }
                >
                  <StatusDonut
                    center={onTimeText(s!.onTimeRate, s!.completed)}
                    centerLabel={t('on time')}
                    data={[
                      { name: t('Completed'), value: s!.completed, color: 'var(--success)' },
                      { name: t('Pending'), value: s!.pending, color: 'var(--subtle)' },
                      { name: t('In progress'), value: s!.inProgress, color: 'var(--info)' },
                      { name: t('Overdue'), value: s!.overdue, color: 'var(--danger)' },
                    ]}
                  />
                </ChartCard>

                {user.role === 'employee' && <MyExtensionsMini />}
              </div>
            </div>
          )}
        </>
      )}

      {resched && <RescheduleFollowUpModal open onClose={() => setResched(undefined)} taskId={resched.taskId} currentDueAt={resched.dueAt} note={resched.note} />}
    </div>
  )
}

// ---------- Quick capture ----------

function QuickCapture() {
  const { t } = useT()
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed) return
    setBusy(true)
    const intake = useIntakeStore.getState()
    intake.reset()
    intake.setTranscript(trimmed)
    await intake.extract('text')
    setBusy(false)
    const { status, error } = useIntakeStore.getState()
    if (status === 'review') navigate('/app/capture/review')
    else if (status === 'queued') {
      setText('')
      toast({ kind: 'warning', title: t('Saved offline'), body: t('We’ll turn this into a task when you reconnect. Check the Sync centre to review it.') })
    } else if (status === 'error') toast({ kind: 'error', title: t('Couldn’t understand that'), body: error })
  }

  return (
    <Card className="p-3 sm:p-4">
      <form onSubmit={submit} className="flex items-center gap-2" aria-label={t('Quick capture')}>
        <Sparkles className="hidden h-5 w-5 shrink-0 text-brand sm:block" aria-hidden />
        <label htmlFor="quick-capture" className="sr-only">
          {t('Tell me what you need to do')}</label>
        <input
          id="quick-capture"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('Tell me what you need to do…')}
          className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 text-sm text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none"
          autoComplete="off"
        />
        <Button type="submit" size="icon" className="h-11 w-11" loading={busy} disabled={!text.trim()} aria-label={t('Create task from text')}>
          {!busy && <SendHorizontal className="h-4 w-4" />}
        </Button>
        <Button type="button" variant="secondary" size="icon" className="h-11 w-11" onClick={() => navigate('/app/capture')} aria-label={t('Capture by voice')}>
          <Mic className="h-5 w-5" />
        </Button>
      </form>
      <p className="mt-2 hidden text-xs text-subtle sm:block">{t('Try “Send the Q3 report to Priya by Friday 5pm and follow up Monday”.')}</p>
    </Card>
  )
}

// ---------- Building blocks ----------

function Section({ title, subtitle, link, accent, children }: { title: ReactNode; subtitle?: string; link?: { to: string; label: string }; accent?: boolean; children: ReactNode }) {
  return (
    <Card className={cn(accent && 'border-s-4 border-s-danger')}>
      <CardHeader
        title={title}
        subtitle={subtitle}
        action={
          link && (
            <Link to={link.to} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand hover:underline">
              {link.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )
        }
      />
      <div className="px-2 py-1">{children}</div>
    </Card>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-center text-sm text-subtle">{children}</p>
}

function QuickList({ tasks }: { tasks: Task[] }) {
  const { t } = useT()
  const [busy, setBusy] = useState<string>()
  async function complete(task: Task) {
    setBusy(task.id)
    try {
      const res = await taskCommands.complete(task, {})
      toast(res.queued ? { kind: 'warning', title: t('Saved offline'), body: t('“{title}” will be completed when you reconnect.', { title: task.title }) } : { kind: 'success', title: t('Nice work!'), body: t('“{title}” is done.', { title: task.title }) })
    } catch (e) {
      toast({ kind: 'error', title: t('Could not complete task'), body: (e as Error).message })
    } finally {
      setBusy(undefined)
    }
  }
  return (
    <ul className="divide-y divide-border">
      {tasks.map((task) => (
        <li key={task.id} className="flex items-start gap-3 px-3 py-2.5">
          <input
            type="checkbox"
            aria-label={t('Mark “{title}” complete', { title: task.title })}
            checked={busy === task.id}
            disabled={!!busy}
            onChange={() => complete(task)}
            className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--success)]"
          />
          <div className="min-w-0 flex-1">
            <Link to={`/app/tasks/${task.id}`} className="block text-sm font-medium text-fg hover:text-brand hover:underline">
              {task.number && <span className="mr-1.5 text-xs font-semibold text-subtle">{task.number}</span>}
              {task.title}
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <DueLabel task={task} />
              <TaskFlags task={task} />
            </div>
          </div>
          <PriorityBadge priority={task.priority} />
        </li>
      ))}
    </ul>
  )
}

function UpcomingByDay({ tasks }: { tasks: Task[] }) {
  const { t } = useT()
  const groups = new Map<string, Task[]>()
  for (const task of tasks) {
    const k = format(new Date(task.dueAt!), 'yyyy-MM-dd')
    groups.set(k, [...(groups.get(k) ?? []), task])
  }
  return (
    <div className="divide-y divide-border">
      {[...groups.entries()].map(([k, list]) => (
        <section key={k} className="py-2" aria-label={fmtDate(list[0].dueAt)}>
          <h3 className="px-3 pt-1 text-xs font-semibold tracking-wide text-subtle uppercase">
            {fmtDate(list[0].dueAt)} <span className="font-normal normal-case">· {dayShort(new Date(list[0].dueAt!))}</span>
          </h3>
          <ul>
            {list.map((task) => (
              <li key={task.id} className="flex items-center gap-3 px-3 py-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', task.priority === 'high' ? 'bg-danger' : task.priority === 'medium' ? 'bg-warning' : 'bg-info')} aria-label={{ high: t('High priority'), medium: t('Medium priority'), low: t('Low priority') }[task.priority]} />
                <Link to={`/app/tasks/${task.id}`} className="min-w-0 flex-1 truncate text-sm text-fg hover:text-brand hover:underline">
                  {task.title}
                </Link>
                <span className="shrink-0 text-xs text-muted">{timeShort(new Date(task.dueAt!))}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function FollowUpRow({ f, onReschedule }: { f: FollowUp & { taskTitle: string }; onReschedule: () => void }) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const overdue = new Date(f.dueAt) < new Date()
  return (
    <li className="space-y-1.5 px-3 py-2.5">
      <p className="text-sm text-fg">{f.note}</p>
      <Link to={`/app/tasks/${f.taskId}`} className="block truncate text-xs text-muted hover:text-brand hover:underline">
        {f.taskTitle}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn('inline-flex items-center gap-1 text-xs', overdue ? 'text-danger' : 'text-muted')}>
          <AlarmClock className="h-3.5 w-3.5" aria-hidden />
          {fmtDate(f.dueAt, true)}
          {f.aiGenerated && (
            <Badge tone="brand" className="ml-1">
              AI
            </Badge>
          )}
        </span>
        <span className="flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-success"
            loading={busy}
            icon={<CheckCircle2 className="h-4 w-4" />}
            onClick={async () => {
              setBusy(true)
              await markFollowUpDone(f.taskId)
              setBusy(false)
            }}
          >
            {t('Done')}</Button>
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onReschedule}>
            {t('Reschedule')}</Button>
        </span>
      </div>
    </li>
  )
}

function MyExtensionsMini() {
  const { t } = useT()
  const revision = useTaskStore((s) => s.revision)
  const { data, error } = useAsync(() => extensionApi.list({ mine: true }), [revision])
  return (
    <Section title={t('My extension requests')} link={{ to: '/app/extensions', label: t('All') }}>
      {error && !data ? (
        <Empty>{t('Couldn’t load requests.')}</Empty>
      ) : !data ? (
        <div className="space-y-2 p-3">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : !data.length ? (
        <Empty>
          <Hourglass className="mx-auto mb-1 h-4 w-4" aria-hidden />
          {t('No requests yet.')}
        </Empty>
      ) : (
        <ul className="divide-y divide-border">
          {data.slice(0, 3).map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <Link to={`/app/tasks/${e.task.id}`} className="block truncate text-sm font-medium text-fg hover:text-brand hover:underline">
                  {e.task.title}
                </Link>
                <p className="text-xs text-muted">{t('to {date}', { date: fmtDate(e.requestedDueAt, true) })}</p>
              </div>
              <ExtensionStatusBadge status={e.status} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
