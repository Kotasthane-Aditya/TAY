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
import { cn, fmtDate, PRIORITY_LABEL } from '@/lib/format'
import { onTimeText, onTimeTone, plural } from '@/lib/stats'
import { dominantKind } from '@/lib/taskKind'
import { useAuthStore } from '@/store/authStore'
import { useIntakeStore } from '@/store/intakeStore'
import { useSyncStore } from '@/store/syncStore'
import { taskCommands, useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function PersonalDashboardPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)!
  const revision = useTaskStore((s) => s.revision)
  const online = useSyncStore((s) => s.online)
  const { data, error, loading, reload } = useAsync(() => dashboardApi.personal(), [revision, online])
  const [resched, setResched] = useState<FollowUp & { taskTitle: string }>()

  const today = format(new Date(), 'yyyy-MM-dd')
  const s = data?.stats
  // Business accounts split the task list into Individual / Organizational: send tiles to the one holding most of their tasks.
  const kindParam = (tasks: Task[] | undefined) => (user.accountType === 'business' ? `kind=${dominantKind(tasks ?? [], user.id)}` : '')
  const tasksLink = (query: string, tasks: Task[] | undefined) => `/app/tasks?${[query, kindParam(tasks)].filter(Boolean).join('&')}`

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-subtle">{format(new Date(), 'EEEE, d MMMM yyyy')}</p>
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">
          {greeting()}, {user.name.split(' ')[0]}
        </h1>
      </div>

      <QuickCapture />

      {error && !data ? (
        <div className="space-y-3">
          <ErrorState error={error} onRetry={online ? reload : undefined} />
          <p className="text-center text-sm text-muted">
            {!online && <CloudOff className="mr-1 inline h-4 w-4" aria-hidden />}
            Your saved tasks are still available —{' '}
            <Link to="/app/tasks" className="font-medium text-brand hover:underline">
              open your task list
            </Link>
            .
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
                <StatCard label="Due today" value={data!.today.length} icon={<CalendarCheck className="h-5 w-5" />} tone="brand" onClick={() => navigate(tasksLink(`from=${today}&to=${today}&status=pending&status=in_progress`, data?.today))} />
                <StatCard label="Overdue" value={data!.overdue.length} icon={<AlertTriangle className="h-5 w-5" />} tone={data!.overdue.length ? 'danger' : 'success'} onClick={() => navigate(tasksLink('status=overdue', data?.overdue))} />
                <StatCard label="Follow-ups" value={data!.followUps.length} hint="pending" icon={<AlarmClock className="h-5 w-5" />} tone="info" onClick={() => navigate('/app/follow-ups')} />
                <StatCard label="On-time rate" value={onTimeText(s!.onTimeRate, s!.completed)} hint={s!.completed ? undefined : 'Nothing completed yet'} icon={<Gauge className="h-5 w-5" />} tone={onTimeTone(s!.onTimeRate, s!.completed)} onClick={() => navigate('/app/tasks?status=completed')} />
              </>
            )}
          </div>

          {data && (
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="space-y-5 lg:col-span-2">
                <Section title="Today" subtitle={data.today.length ? `${plural(data.today.length, 'task')} due today` : undefined} link={{ to: tasksLink(`from=${today}&to=${today}`, data.today), label: 'View all' }}>
                  {data.today.length ? <QuickList tasks={data.today} /> : <Empty>Nothing due today. Enjoy the breathing room.</Empty>}
                </Section>

                {data.overdue.length > 0 && (
                  <Section title={<span className="text-danger">Overdue</span>} subtitle="These have slipped past their deadline" accent link={{ to: tasksLink('status=overdue', data.overdue), label: 'View all' }}>
                    <QuickList tasks={data.overdue} />
                  </Section>
                )}

                <Section title="Upcoming deadlines" subtitle="Next 7 days" link={{ to: tasksLink('view=calendar', data.upcoming), label: 'Calendar' }}>
                  {data.upcoming.length ? <UpcomingByDay tasks={data.upcoming} /> : <Empty>No deadlines in the next week.</Empty>}
                </Section>
              </div>

              <div className="space-y-5">
                <Section title="Pending follow-ups" link={{ to: '/app/follow-ups', label: 'All' }}>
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
                    <Empty>No follow-ups pending.</Empty>
                  )}
                </Section>

                <ChartCard
                  title="Last 14 days"
                  subtitle="Completed and created per day"
                  summary={`Over the last 14 days you completed ${plural(s!.trend.reduce((a, b) => a + b.completed, 0), 'task')} and created ${s!.trend.reduce((a, b) => a + b.created, 0)}.`}
                  height={160}
                  footer={
                    <ChartLegend
                      items={[
                        { label: 'Completed', color: 'var(--success)' },
                        { label: 'Created', color: 'var(--brand)' },
                      ]}
                    />
                  }
                >
                  <TrendChart
                    data={s!.trend}
                    xKey="date"
                    xFormatter={(d) => format(new Date(`${d}T00:00`), 'd MMM')}
                    series={[
                      { key: 'completed', label: 'Completed', color: 'var(--success)' },
                      { key: 'created', label: 'Created', color: 'var(--brand)' },
                    ]}
                  />
                </ChartCard>

                <ChartCard
                  title="Status mix"
                  summary={`${s!.completed} completed, ${s!.pending} pending, ${s!.inProgress} in progress, ${s!.overdue} overdue.`}
                  height={170}
                  footer={
                    <ChartLegend
                      items={[
                        { label: 'Completed', color: 'var(--success)', value: s!.completed },
                        { label: 'Pending', color: 'var(--subtle)', value: s!.pending },
                        { label: 'In progress', color: 'var(--info)', value: s!.inProgress },
                        { label: 'Overdue', color: 'var(--danger)', value: s!.overdue },
                      ]}
                    />
                  }
                >
                  <StatusDonut
                    center={onTimeText(s!.onTimeRate, s!.completed)}
                    centerLabel="on time"
                    data={[
                      { name: 'Completed', value: s!.completed, color: 'var(--success)' },
                      { name: 'Pending', value: s!.pending, color: 'var(--subtle)' },
                      { name: 'In progress', value: s!.inProgress, color: 'var(--info)' },
                      { name: 'Overdue', value: s!.overdue, color: 'var(--danger)' },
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
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setBusy(true)
    const intake = useIntakeStore.getState()
    intake.reset()
    intake.setTranscript(t)
    await intake.extract('text')
    setBusy(false)
    const { status, error } = useIntakeStore.getState()
    if (status === 'review') navigate('/app/capture/review')
    else if (status === 'queued') {
      setText('')
      toast({ kind: 'warning', title: 'Saved offline', body: 'We’ll turn this into a task when you reconnect. Check the Sync centre to review it.' })
    } else if (status === 'error') toast({ kind: 'error', title: 'Couldn’t understand that', body: error })
  }

  return (
    <Card className="p-3 sm:p-4">
      <form onSubmit={submit} className="flex items-center gap-2" aria-label="Quick capture">
        <Sparkles className="hidden h-5 w-5 shrink-0 text-brand sm:block" aria-hidden />
        <label htmlFor="quick-capture" className="sr-only">
          Tell me what you need to do
        </label>
        <input
          id="quick-capture"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Tell me what you need to do…"
          className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 text-sm text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none"
          autoComplete="off"
        />
        <Button type="submit" size="icon" className="h-11 w-11" loading={busy} disabled={!text.trim()} aria-label="Create task from text">
          {!busy && <SendHorizontal className="h-4 w-4" />}
        </Button>
        <Button type="button" variant="secondary" size="icon" className="h-11 w-11" onClick={() => navigate('/app/capture')} aria-label="Capture by voice">
          <Mic className="h-5 w-5" />
        </Button>
      </form>
      <p className="mt-2 hidden text-xs text-subtle sm:block">Try “Send the Q3 report to Priya by Friday 5pm and follow up Monday”.</p>
    </Card>
  )
}

// ---------- Building blocks ----------

function Section({ title, subtitle, link, accent, children }: { title: ReactNode; subtitle?: string; link?: { to: string; label: string }; accent?: boolean; children: ReactNode }) {
  return (
    <Card className={cn(accent && 'border-l-4 border-l-danger')}>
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
  const [busy, setBusy] = useState<string>()
  async function complete(t: Task) {
    setBusy(t.id)
    try {
      const res = await taskCommands.complete(t, {})
      toast(res.queued ? { kind: 'warning', title: 'Saved offline', body: `“${t.title}” will be completed when you reconnect.` } : { kind: 'success', title: 'Nice work!', body: `“${t.title}” is done.` })
    } catch (e) {
      toast({ kind: 'error', title: 'Could not complete task', body: (e as Error).message })
    } finally {
      setBusy(undefined)
    }
  }
  return (
    <ul className="divide-y divide-border">
      {tasks.map((t) => (
        <li key={t.id} className="flex items-start gap-3 px-3 py-2.5">
          <input
            type="checkbox"
            aria-label={`Mark “${t.title}” complete`}
            checked={busy === t.id}
            disabled={!!busy}
            onChange={() => complete(t)}
            className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--success)]"
          />
          <div className="min-w-0 flex-1">
            <Link to={`/app/tasks/${t.id}`} className="block text-sm font-medium text-fg hover:text-brand hover:underline">
              {t.number && <span className="mr-1.5 text-xs font-semibold text-subtle">{t.number}</span>}
              {t.title}
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <DueLabel task={t} />
              <TaskFlags task={t} />
            </div>
          </div>
          <PriorityBadge priority={t.priority} />
        </li>
      ))}
    </ul>
  )
}

function UpcomingByDay({ tasks }: { tasks: Task[] }) {
  const groups = new Map<string, Task[]>()
  for (const t of tasks) {
    const k = format(new Date(t.dueAt!), 'yyyy-MM-dd')
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  return (
    <div className="divide-y divide-border">
      {[...groups.entries()].map(([k, list]) => (
        <section key={k} className="py-2" aria-label={fmtDate(list[0].dueAt)}>
          <h3 className="px-3 pt-1 text-xs font-semibold tracking-wide text-subtle uppercase">
            {fmtDate(list[0].dueAt)} <span className="font-normal normal-case">· {format(new Date(list[0].dueAt!), 'd MMM')}</span>
          </h3>
          <ul>
            {list.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', t.priority === 'high' ? 'bg-danger' : t.priority === 'medium' ? 'bg-warning' : 'bg-info')} aria-label={`${PRIORITY_LABEL[t.priority]} priority`} />
                <Link to={`/app/tasks/${t.id}`} className="min-w-0 flex-1 truncate text-sm text-fg hover:text-brand hover:underline">
                  {t.title}
                </Link>
                <span className="shrink-0 text-xs text-muted">{format(new Date(t.dueAt!), 'h:mm a')}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function FollowUpRow({ f, onReschedule }: { f: FollowUp & { taskTitle: string }; onReschedule: () => void }) {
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
            Done
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onReschedule}>
            Reschedule
          </Button>
        </span>
      </div>
    </li>
  )
}

function MyExtensionsMini() {
  const revision = useTaskStore((s) => s.revision)
  const { data, error } = useAsync(() => extensionApi.list({ mine: true }), [revision])
  return (
    <Section title="My extension requests" link={{ to: '/app/extensions', label: 'All' }}>
      {error && !data ? (
        <Empty>Couldn’t load requests.</Empty>
      ) : !data ? (
        <div className="space-y-2 p-3">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : !data.length ? (
        <Empty>
          <Hourglass className="mx-auto mb-1 h-4 w-4" aria-hidden />
          No requests yet.
        </Empty>
      ) : (
        <ul className="divide-y divide-border">
          {data.slice(0, 3).map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <Link to={`/app/tasks/${e.task.id}`} className="block truncate text-sm font-medium text-fg hover:text-brand hover:underline">
                  {e.task.title}
                </Link>
                <p className="text-xs text-muted">to {fmtDate(e.requestedDueAt, true)}</p>
              </div>
              <ExtensionStatusBadge status={e.status} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
