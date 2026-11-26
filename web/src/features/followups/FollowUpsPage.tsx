import { useState } from 'react'
import { Link } from 'react-router'
import { endOfDay } from 'date-fns'
import { AlarmClock, ArrowUpRight, CheckCircle2, CloudOff, Sparkles } from 'lucide-react'
import type { FollowUpStatus } from '@/types/models'
import { taskApi, type FollowUpWithTask } from '@/api/services'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Segmented, Skeleton, Tabs } from '@/components/ui/primitives'
import { markFollowUpDone, RescheduleFollowUpModal } from '@/components/tasks/FollowUpModal'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtDate, fmtRelative, PRIORITY_LABEL } from '@/lib/format'
import { usePermission } from '@/store/authStore'
import { useSyncStore } from '@/store/syncStore'
import { useTaskStore } from '@/store/taskStore'
import { useT } from '@/i18n'

type Scope = 'mine' | 'org'

export default function FollowUpsPage() {
  const { t } = useT()
  const revision = useTaskStore((s) => s.revision)
  const online = useSyncStore((s) => s.online)
  const canViewAll = usePermission('task.view_all')
  const [status, setStatus] = useState<FollowUpStatus>('pending')
  const [scope, setScope] = useState<Scope>('mine')
  const [resched, setResched] = useState<FollowUpWithTask>()

  // Fetch all statuses once so the tab counts are accurate.
  const { data, error, loading, reload } = useAsync(() => taskApi.followUps(scope === 'org' ? { scope: 'org' } : {}), [scope, revision, online])

  const all = data ?? []
  const list = all.filter((f) => f.status === status)
  const counts = { pending: 0, rescheduled: 0, done: 0 } as Record<FollowUpStatus, number>
  all.forEach((f) => counts[f.status]++)

  let body: React.ReactNode
  if (!online && !data) {
    body = <EmptyState icon={<CloudOff className="h-5 w-5" />} title={t('Follow-ups need a connection')} body={t('Reconnect to see and update your follow-ups. Your tasks are still available offline.')} action={<Link to="/app/tasks" className="text-sm font-medium text-brand hover:underline">{t('Go to tasks')}</Link>} />
  } else if (error && !data) {
    body = <ErrorState error={error} onRetry={reload} />
  } else if (loading && !data) {
    body = (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    )
  } else if (!list.length) {
    body = <EmptyState icon={<AlarmClock className="h-5 w-5" />} title={status === 'done' ? t('No completed follow-ups yet') : status === 'pending' ? t('No pending follow-ups') : t('No rescheduled follow-ups')} body={t('Follow-ups are created from tasks — the assistant suggests them when you say things like “check back with Priya on Monday”.')} />
  } else if (status === 'done') {
    body = <FollowUpList items={list} onReschedule={setResched} online={online} />
  } else {
    const now = new Date()
    const todayEnd = endOfDay(now)
    const groups = [
      { key: 'overdue', title: t('Overdue'), items: list.filter((f) => new Date(f.dueAt) < now), tone: 'text-danger' },
      { key: 'today', title: t('Today'), items: list.filter((f) => new Date(f.dueAt) >= now && new Date(f.dueAt) <= todayEnd), tone: 'text-fg' },
      { key: 'upcoming', title: t('Upcoming'), items: list.filter((f) => new Date(f.dueAt) > todayEnd), tone: 'text-fg' },
    ].filter((g) => g.items.length)
    body = (
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.key} aria-labelledby={`fu-${g.key}`}>
            <h2 id={`fu-${g.key}`} className={cn('mb-2 flex items-center gap-2 text-sm font-semibold', g.tone)}>
              {g.title} <span className="rounded-full bg-surface-2 px-1.5 text-xs font-medium text-muted">{g.items.length}</span>
            </h2>
            <FollowUpList items={g.items} onReschedule={setResched} online={online} overdue={g.key === 'overdue'} />
          </section>
        ))}
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title={t('Follow-ups')}
        subtitle={t('Things you promised to check back on.')}
        actions={
          canViewAll ? (
            <Segmented<Scope>
              label={t('Follow-up scope')}
              value={scope}
              onChange={setScope}
              options={[
                { value: 'mine', label: t('Mine') },
                { value: 'org', label: t('Organisation') },
              ]}
            />
          ) : undefined
        }
      />
      <div className="mb-4">
        <Tabs<FollowUpStatus>
          value={status}
          onChange={setStatus}
          tabs={[
            { value: 'pending', label: t('Pending'), count: data ? counts.pending : undefined },
            { value: 'rescheduled', label: t('Rescheduled'), count: data ? counts.rescheduled : undefined },
            { value: 'done', label: t('Done'), count: data ? counts.done : undefined },
          ]}
        />
      </div>
      <div role="tabpanel">{body}</div>
      {resched && <RescheduleFollowUpModal open onClose={() => setResched(undefined)} taskId={resched.taskId} currentDueAt={resched.dueAt} note={resched.note} />}
    </div>
  )
}

function FollowUpList({ items, onReschedule, online, overdue }: { items: FollowUpWithTask[]; onReschedule: (f: FollowUpWithTask) => void; online: boolean; overdue?: boolean }) {
  const { t } = useT()
  const [busy, setBusy] = useState<string>()
  return (
    <Card>
      <ul className="divide-y divide-border">
        {items.map((f) => (
          <li key={f.id} className={cn('flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center', overdue && 'border-l-4 border-l-danger')}>
            <div className="min-w-0 flex-1">
              <p className={cn('text-sm font-medium text-fg', f.status === 'done' && 'text-muted line-through')}>{f.note}</p>
              <p className="mt-0.5 truncate text-xs text-muted">
                <Link to={`/app/tasks/${f.taskId}`} className="hover:text-brand hover:underline">
                  {f.taskNumber && <span className="font-semibold text-subtle">{f.taskNumber} · </span>}
                  {f.taskTitle}
                </Link>
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className={cn('inline-flex items-center gap-1 text-xs', overdue ? 'text-danger' : 'text-muted')} title={fmtDate(f.dueAt, true)}>
                  <AlarmClock className="h-3.5 w-3.5" aria-hidden />
                  {fmtDate(f.dueAt, true)}
                  {overdue && <span className="text-subtle">({fmtRelative(f.dueAt)})</span>}
                </span>
                <Badge tone={f.urgency === 'high' ? 'danger' : f.urgency === 'medium' ? 'warning' : 'neutral'}>{PRIORITY_LABEL[f.urgency]}</Badge>
                {f.aiGenerated && (
                  <Badge tone="brand">
                    <Sparkles className="h-3 w-3" aria-hidden /> {t('AI suggested')}
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {f.status !== 'done' && (
                <>
                  <Button
                    size="sm"
                    variant="success"
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    loading={busy === f.id}
                    disabled={!online}
                    onClick={async () => {
                      setBusy(f.id)
                      await markFollowUpDone(f.taskId)
                      setBusy(undefined)
                    }}
                  >
                    {t('Done')}</Button>
                  <Button size="sm" variant="secondary" disabled={!online} onClick={() => onReschedule(f)}>
                    {t('Reschedule')}</Button>
                </>
              )}
              <Link to={`/app/tasks/${f.taskId}`} className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('Open task {taskTitle}', { taskTitle: f.taskTitle })}>
                {t('Open')} <ArrowUpRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
