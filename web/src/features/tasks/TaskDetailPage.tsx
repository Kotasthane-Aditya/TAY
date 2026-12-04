import { useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  AlarmClock,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  FileCheck2,
  FileX2,
  Hourglass,
  Paperclip,
  Pencil,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react'
import type { ActivityEntry, ExtensionRequest, Task } from '@/types/models'
import { ApiError } from '@/api/http'
import { taskApi, uploadApi } from '@/api/services'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, PageLoader, Tabs, Textarea } from '@/components/ui/primitives'
import { CategoryChip, DueLabel, PriorityBadge, StatusBadge, TaskFlags } from '@/components/tasks/TaskBits'
import { CompleteModal, ExtensionModal, SnoozeModal } from '@/components/tasks/TaskActionModals'
import { AssignModal } from '@/components/tasks/AssignModal'
import { ActivityTimeline } from '@/components/tasks/ActivityTimeline'
import { EditFollowUpModal, markFollowUpDone, RescheduleFollowUpModal } from '@/components/tasks/FollowUpModal'
import { canManageTask, changeTaskStatus, ExtensionStatusBadge, OfflineBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtBytes, fmtDate, fmtRelative } from '@/lib/format'
import { hasPermission, useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'
import { fetchTaskDetail, taskCommands, useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { tx, useT } from '@/i18n'

type ModalKind = 'complete' | 'snooze' | 'extension' | 'assign' | 'delete' | 'fu-edit' | 'fu-add' | 'fu-resched'
type Tab = 'activity' | 'deadlines' | 'comments'

const SOURCE_LABEL: Record<Task['source'], string> = { voice: tx('Voice capture'), form: tx('Form'), bulk: tx('Bulk upload'), integration: tx('Integration') }

export default function TaskDetailPage() {
  const { t } = useT()
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const revision = useTaskStore((s) => s.revision)
  const { data, error, loading, reload } = useAsync(() => fetchTaskDetail(id), [id, revision])

  if (loading && !data) return <PageLoader />
  if (error && !data) {
    if (error instanceof ApiError && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN'))
      return (
        <EmptyState
          title={t('Task not found')}
          body={t('It may have been deleted, or you don’t have access to it.')}
          action={
            <Button variant="secondary" onClick={() => navigate('/app/tasks')}>
              {t('Back to tasks')}</Button>
          }
        />
      )
    return <ErrorState error={error} onRetry={reload} />
  }
  if (!data) return null
  return <TaskDetail key={data.task.id} task={data.task} activity={data.activity} extensions={data.extensions} fromCache={data.fromCache} reload={reload} />
}

function TaskDetail({ task, activity, extensions, fromCache, reload }: { task: Task; activity: ActivityEntry[]; extensions: ExtensionRequest[]; fromCache: boolean; reload: () => void }) {
  const { t } = useT()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)!
  const organization = useAuthStore((s) => s.organization)
  const online = useSyncStore((s) => s.online)
  const person = useLookupStore((s) => s.person)
  const teams = useLookupStore((s) => s.teams)
  const [modal, setModal] = useState<ModalKind>()
  const [tab, setTab] = useState<Tab>('activity')
  const [busy, setBusy] = useState<string>()

  const live = online && !fromCache
  const isLocal = task.id.startsWith('local_')
  const serverActions = live && !isLocal
  const done = task.status === 'completed'
  const canManage = canManageTask(user, task)
  const canAssign = hasPermission(user, 'task.assign') && !!task.orgId
  const canDelete = task.createdBy === user.id || hasPermission(user, 'task.delete_any')
  const pendingExt = extensions.some((e) => e.status === 'pending')
  const canRequestExt = !!task.orgId && task.createdBy !== user.id && task.assigneeIds.includes(user.id) && !pendingExt && !done
  const close = () => setModal(undefined)

  async function setStatus(status: Task['status'], label: string) {
    setBusy(label)
    await changeTaskStatus(task, status)
    setBusy(undefined)
  }

  async function remove() {
    setBusy('delete')
    try {
      const res = await taskCommands.remove(task)
      toast(res.queued ? { kind: 'warning', title: t('Deleted offline'), body: t('Will sync when you reconnect.') } : { kind: 'success', title: t('Task deleted') })
      navigate('/app/tasks')
    } catch (e) {
      toast({ kind: 'error', title: t('Could not delete task'), body: (e as Error).message })
      setBusy(undefined)
      close()
    }
  }

  const deadlineEntries = activity.filter((a) => a.type === 'deadline_changed' || a.type.startsWith('extension_'))
  const comments = activity.filter((a) => a.type === 'comment')
  const team = teams.find((x) => x.id === task.teamId)
  const agingThreshold = organization?.carryForward.agingThreshold ?? 3
  const creator = person(task.createdBy)
  // The title is shown in bold inside one translatable sentence: translate with a placeholder, then put the title in its place.
  const [before, after] = t('{title} will be removed for everyone it is shared with. This cannot be undone.', { title: '\u0001' }).split('\u0001')

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <Link to="/app/tasks" className="mb-2 inline-flex items-center gap-1 text-xs text-subtle hover:text-fg">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {t('Tasks')}
          {task.number && <span className="text-subtle">/ {task.number}</span>}
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            {task.number && <p className="text-xs font-semibold tracking-wide text-subtle">{task.number}</p>}
            <h1 className={cn('text-xl font-semibold tracking-tight text-fg sm:text-2xl', done && 'text-muted line-through')}>{task.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={task.status} />
              <PriorityBadge priority={task.priority} />
              <CategoryChip categoryId={task.categoryId} />
              {task.escalated && !done && (
                <Badge tone="danger">
                  <ShieldAlert className="h-3 w-3" aria-hidden /> {t('Escalated')}
                </Badge>
              )}
              {pendingExt && (
                <Badge tone="warning">
                  <Hourglass className="h-3 w-3" aria-hidden /> {t('Extension pending')}
                </Badge>
              )}
              <TaskFlags task={task} />
            </div>
          </div>
        </div>
      </div>

      {(fromCache || !online || task.pendingSync) && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {fromCache || !online ? t('You’re offline — showing the saved copy of this task. Activity, attachments and follow-up changes need a connection.') : t('This task has changes waiting to sync.')}
          </span>
          {fromCache && <OfflineBadge />}
        </div>
      )}

      {/* Action bar */}
      <div className="flex flex-wrap gap-2" role="toolbar" aria-label={t('Task actions')}>
        {(task.status === 'pending' || task.status === 'overdue') && (
          <Button variant="secondary" icon={<Play className="h-4 w-4" />} loading={busy === 'start'} onClick={() => setStatus('in_progress', 'start')}>
            {t('Start')}</Button>
        )}
        {!done && (
          <Button variant="success" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setModal('complete')}>
            {t('Mark complete')}</Button>
        )}
        {done && (
          <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" />} loading={busy === 'reopen'} onClick={() => setStatus('pending', 'reopen')}>
            {t('Reopen')}</Button>
        )}
        {!done && (
          <Button variant="secondary" icon={<AlarmClock className="h-4 w-4" />} onClick={() => setModal('snooze')}>
            {t('Snooze / reschedule')}</Button>
        )}
        {canRequestExt && (
          <Button variant="secondary" icon={<Hourglass className="h-4 w-4" />} onClick={() => setModal('extension')}>
            {t('Request extension')}</Button>
        )}
        {canManage && (
          <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => navigate(`/app/tasks/${task.id}/edit`)}>
            {t('Edit')}</Button>
        )}
        {canAssign && serverActions && (
          <Button variant="secondary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setModal('assign')}>
            {t('Reassign / Escalate')}</Button>
        )}
        {canDelete && (
          <Button variant="ghost" className="text-danger hover:text-danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setModal('delete')}>
            {t('Delete')}</Button>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {/* Details */}
          <Card>
            <CardHeader title={t('Details')} />
            <div className="px-5 py-4">
              {task.description ? <p className="mb-4 text-sm whitespace-pre-wrap text-fg">{task.description}</p> : <p className="mb-4 text-sm text-subtle italic">{t('No description.')}</p>}
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <Detail label={t('Due')}>
                  <DueLabel task={task} className="text-sm" />
                </Detail>
                <Detail label={t('Reminder')}>{task.reminderAt ? fmtDate(task.reminderAt, true) : '—'}</Detail>
                {task.snoozedUntil && new Date(task.snoozedUntil) > new Date() && <Detail label={t('Snoozed until')}>{fmtDate(task.snoozedUntil, true)}</Detail>}
                <Detail label={t('Created')}>
                  {creator?.name ?? (task.createdBy === user.id ? user.name : t('Unknown'))} · <span title={fmtDate(task.createdAt, true)}>{fmtRelative(task.createdAt)}</span>
                </Detail>
                <Detail label={t('Assignees')}>
                  <ul className="flex flex-col gap-1.5">
                    {task.assigneeIds.map((a) => {
                      const p = person(a)
                      return (
                        <li key={a} className="flex items-center gap-2">
                          <Avatar name={p?.name ?? (a === user.id ? user.name : undefined)} color={p?.avatarColor} size={22} />
                          <span className="text-fg">
                            {p?.name ?? (a === user.id ? user.name : t('Unknown'))}
                            {a === user.id && <span className="text-subtle"> {t('(you)')}</span>}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </Detail>
                {team && <Detail label={t('Team')}>{team.name}</Detail>}
                <Detail label={t('Source')}>{t(SOURCE_LABEL[task.source])}</Detail>
                <Detail label={t('Tags')}>
                  {task.tags.length ? (
                    <span className="flex flex-wrap gap-1">
                      {task.tags.map((tag) => (
                        <Badge key={tag}>#{tag}</Badge>
                      ))}
                    </span>
                  ) : (
                    '—'
                  )}
                </Detail>
                {task.carryForwardCount > 0 && (
                  <Detail label={t('Carried forward')}>
                    <span className={cn('inline-flex items-center gap-1', task.carryForwardCount >= agingThreshold && 'font-medium text-warning')}>
                      {task.carryForwardCount >= agingThreshold && <AlertTriangle className="h-4 w-4" aria-hidden />}
                      {task.carryForwardCount >= agingThreshold ? t('{count}× — this task is aging', { count: task.carryForwardCount }) : t('{count}×', { count: task.carryForwardCount })}
                    </span>
                  </Detail>
                )}
                {done && (
                  <>
                    <Detail label={t('Completed')}>{fmtDate(task.completedAt, true)}</Detail>
                    {task.completionNote && (
                      <Detail label={t('Completion note')} className="sm:col-span-2">
                        <span className="whitespace-pre-wrap">{task.completionNote}</span>
                      </Detail>
                    )}
                  </>
                )}
              </dl>
            </div>
          </Card>

          {/* Tabs */}
          <Card>
            <div className="px-3 pt-1">
              <Tabs<Tab>
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'activity', label: t('Activity'), count: activity.length },
                  { value: 'deadlines', label: t('Deadline history'), count: deadlineEntries.length },
                  { value: 'comments', label: t('Comments'), count: comments.length },
                ]}
              />
            </div>
            <div className="px-5 py-4" role="tabpanel">
              {fromCache ? (
                <p className="py-6 text-center text-sm text-subtle">{t('History is available when you’re back online.')}</p>
              ) : tab === 'activity' ? (
                <ActivityTimeline entries={activity} />
              ) : tab === 'deadlines' ? (
                <ActivityTimeline entries={deadlineEntries} empty={t('The deadline has not changed.')} />
              ) : (
                <Comments taskId={task.id} entries={comments} disabled={!serverActions} onPosted={reload} />
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <FollowUpPanel task={task} disabled={!serverActions} onAdd={() => setModal('fu-add')} onEdit={() => setModal('fu-edit')} onReschedule={() => setModal('fu-resched')} />
          <AttachmentsPanel task={task} disabled={!serverActions} />
          <ExtensionsPanel extensions={extensions} />
        </div>
      </div>

      {/* Modals */}
      <CompleteModal task={task} open={modal === 'complete'} onClose={close} onDone={() => undefined} />
      <SnoozeModal task={task} open={modal === 'snooze'} onClose={close} onDone={() => undefined} />
      <ExtensionModal task={task} open={modal === 'extension'} onClose={close} onDone={() => useTaskStore.getState().bump()} />
      {canAssign && <AssignModal task={task} open={modal === 'assign'} onClose={close} />}
      <ConfirmDialog
        open={modal === 'delete'}
        onClose={close}
        onConfirm={remove}
        loading={busy === 'delete'}
        danger
        title={t('Delete this task?')}
        confirmLabel={t('Delete task')}
        body={
          <>
            {before}
            <span className="font-medium text-fg">{task.title}</span>
            {after}
          </>
        }
      />
      <EditFollowUpModal open={modal === 'fu-add'} onClose={close} taskId={task.id} />
      <EditFollowUpModal open={modal === 'fu-edit'} onClose={close} taskId={task.id} initial={task.followUp} />
      <RescheduleFollowUpModal open={modal === 'fu-resched'} onClose={close} taskId={task.id} currentDueAt={task.followUp?.dueAt} note={task.followUp?.note} />
    </div>
  )
}

function Detail({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium tracking-wide text-subtle uppercase">{label}</dt>
      <dd className="mt-0.5 text-fg">{children}</dd>
    </div>
  )
}

function FollowUpPanel({ task, disabled, onAdd, onEdit, onReschedule }: { task: Task; disabled: boolean; onAdd: () => void; onEdit: () => void; onReschedule: () => void }) {
  const { t } = useT()
  const person = useLookupStore((s) => s.person)
  const fu = task.followUp
  const [busy, setBusy] = useState(false)
  const statusTone = fu?.status === 'done' ? 'success' : fu?.status === 'rescheduled' ? 'info' : 'warning'
  const overdue = fu && fu.status !== 'done' && new Date(fu.dueAt) < new Date()
  return (
    <Card>
      <CardHeader title={t('Follow-up')} subtitle={disabled ? t('Changes need a connection') : undefined} />
      <div className="px-5 py-4">
        {!fu ? (
          <div className="text-center">
            <p className="mb-3 text-sm text-subtle">{t('No follow-up set.')}</p>
            <Button size="sm" variant="secondary" icon={<AlarmClock className="h-4 w-4" />} onClick={onAdd} disabled={disabled}>
              {t('Add follow-up')}</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-fg">{fu.note}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={statusTone}>{fu.status === 'done' ? t('Done') : fu.status === 'rescheduled' ? t('Rescheduled') : t('Pending')}</Badge>
              <Badge tone={fu.urgency === 'high' ? 'danger' : fu.urgency === 'medium' ? 'warning' : 'neutral'}>{{ high: t('High urgency'), medium: t('Medium urgency'), low: t('Low urgency') }[fu.urgency]}</Badge>
              {fu.aiGenerated && (
                <Badge tone="brand">
                  <Sparkles className="h-3 w-3" aria-hidden /> {t('AI')}
                </Badge>
              )}
            </div>
            <p className={cn('text-sm', overdue ? 'text-danger' : 'text-muted')}>
              <AlarmClock className="mr-1 inline h-3.5 w-3.5" aria-hidden />
              {overdue ? t('Was due {date}', { date: fmtDate(fu.dueAt, true) }) : t('Due {date}', { date: fmtDate(fu.dueAt, true) })}
            </p>
            {fu.status !== 'done' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="success"
                  loading={busy}
                  disabled={disabled}
                  onClick={async () => {
                    setBusy(true)
                    await markFollowUpDone(task.id)
                    setBusy(false)
                  }}
                >
                  {t('Mark done')}</Button>
                <Button size="sm" variant="secondary" disabled={disabled} onClick={onReschedule}>
                  {t('Reschedule')}</Button>
                <Button size="sm" variant="ghost" disabled={disabled} onClick={onEdit}>
                  {t('Edit')}</Button>
              </div>
            )}
            {fu.status === 'done' && (
              <Button size="sm" variant="ghost" disabled={disabled} onClick={onEdit}>
                {t('Set a new follow-up')}</Button>
            )}
            {fu.history.length > 0 && (
              <details className="text-xs text-muted">
                <summary className="cursor-pointer text-subtle hover:text-fg">{t('History ({count})', { count: fu.history.length })}</summary>
                <ol className="mt-2 space-y-1.5">
                  {[...fu.history].reverse().map((h, i) => (
                    <li key={i}>
                      <span className="font-medium text-fg">{h.status === 'done' ? t('Done') : h.status === 'rescheduled' ? t('Rescheduled') : t('Updated')}</span>
                      {h.to && h.from && h.to !== h.from && (
                        <>
                          {' '}
                          {fmtDate(h.from, true)} → {fmtDate(h.to, true)}
                        </>
                      )}
                      <span className="block text-subtle">
                        {person(h.by)?.name ?? t('Someone')} · {fmtRelative(h.at)}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

function AttachmentsPanel({ task, disabled }: { task: Task; disabled: boolean }) {
  const { t } = useT()
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  async function onFiles(list: FileList | null) {
    if (!list?.length) return
    setUploading(true)
    try {
      const ids: string[] = []
      for (const f of Array.from(list)) {
        if (f.size > 20 * 1024 * 1024) {
          toast({ kind: 'error', title: t('{name} is larger than 20 MB', { name: f.name }) })
          continue
        }
        ids.push((await uploadApi.upload(f)).id)
      }
      if (ids.length) {
        await taskApi.attach(task.id, ids)
        useTaskStore.getState().bump()
        toast({ kind: 'success', title: t('{count, plural, one {# file attached} other {# files attached}}', { count: ids.length }) })
      }
    } catch (e) {
      toast({ kind: 'error', title: t('Upload failed'), body: (e as Error).message })
    } finally {
      setUploading(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <Card>
      <CardHeader
        title={t('Attachments')}
        subtitle={disabled ? t('Uploads need a connection') : undefined}
        action={
          <>
            <Button size="sm" variant="secondary" icon={<Upload className="h-4 w-4" />} loading={uploading} disabled={disabled} onClick={() => input.current?.click()}>
              {t('Upload')}</Button>
            <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-label={t('Upload attachments')} onChange={(e) => onFiles(e.target.files)} accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv" />
          </>
        }
      />
      <div className="px-5 py-3">
        {task.attachments.length ? (
          <ul className="divide-y divide-border">
            {task.attachments.map((a) => (
              <li key={a.id} className="flex items-center gap-2 py-2">
                {a.kind === 'proof' ? <FileCheck2 className="h-4 w-4 shrink-0 text-success" aria-hidden /> : <Paperclip className="h-4 w-4 shrink-0 text-subtle" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-fg">{a.name}</p>
                  <p className="text-xs text-subtle">
                    {fmtBytes(a.size)} · {fmtRelative(a.uploadedAt)}
                  </p>
                </div>
                <Badge tone={a.kind === 'proof' ? 'success' : 'neutral'}>{a.kind === 'proof' ? t('Proof') : a.kind === 'voice' ? t('Voice') : t('File')}</Badge>
                {a.url ? (
                  <a href={a.url} target="_blank" rel="noreferrer" className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-fg" aria-label={t('Open {name}', { name: a.name })}>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                ) : (
                  <FileX2 className="h-4 w-4 text-subtle" aria-label={t('File unavailable')} />
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-center text-sm text-subtle">{t('No attachments.')}</p>
        )}
      </div>
    </Card>
  )
}

function ExtensionsPanel({ extensions }: { extensions: ExtensionRequest[] }) {
  const { t } = useT()
  const person = useLookupStore((s) => s.person)
  if (!extensions.length) return null
  return (
    <Card>
      <CardHeader title={t('Extension requests')} />
      <ul className="divide-y divide-border">
        {extensions.map((e) => (
          <li key={e.id} className="space-y-1 px-5 py-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <ExtensionStatusBadge status={e.status} />
              <span className="text-xs text-subtle">{t('Requested {when}', { when: fmtRelative(e.createdAt) })}</span>
            </div>
            <p className="text-muted">
              {fmtDate(e.currentDueAt, true)} → <span className="font-medium text-fg">{fmtDate(e.requestedDueAt, true)}</span>
            </p>
            <p className="text-fg">“{e.reason}”</p>
            <p className="text-xs text-subtle">{t('by {name}', { name: person(e.requestedBy)?.name ?? t('Unknown') })}</p>
            {e.decidedAt && (
              <p className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs text-muted">
                {e.status === 'approved' ? t('Approved by {name} {when}', { name: person(e.decidedBy)?.name ?? t('manager'), when: fmtRelative(e.decidedAt) }) : t('Rejected by {name} {when}', { name: person(e.decidedBy)?.name ?? t('manager'), when: fmtRelative(e.decidedAt) })}
                {e.decisionNote && <span className="block text-fg">“{e.decisionNote}”</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Comments({ taskId, entries, disabled, onPosted }: { taskId: string; entries: ActivityEntry[]; disabled: boolean; onPosted: () => void }) {
  const { t } = useT()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function post() {
    if (!text.trim()) return setError(t('Write a comment'))
    setBusy(true)
    setError(undefined)
    try {
      await taskApi.comment(taskId, text.trim())
      setText('')
      onPosted()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void post()
        }}
        className="space-y-2"
      >
        <Textarea
          label={t('Add a comment')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={error}
          disabled={disabled}
          placeholder={disabled ? t('Comments need a connection') : t('Share an update, ask a question…')}
          className="min-h-20"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void post()
          }}
        />
        <div className="flex justify-end">
          <Button type="submit" size="sm" loading={busy} disabled={disabled || !text.trim()}>
            {t('Post comment')}</Button>
        </div>
      </form>
      <ActivityTimeline entries={entries} empty={t('No comments yet.')} />
    </div>
  )
}
