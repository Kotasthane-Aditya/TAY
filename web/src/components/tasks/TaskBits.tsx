import { Link } from 'react-router'
import { AlarmClock, CalendarClock, CloudOff, Mic, Paperclip, Repeat2, ShieldAlert } from 'lucide-react'
import type { Priority, Task, TaskStatus } from '@/types/models'
import { Badge, AvatarStack } from '@/components/ui/primitives'
import { cn, dueTone, fmtDate, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { useT } from '@/i18n'

export function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useT()
  const tone = priority === 'high' ? 'danger' : priority === 'medium' ? 'warning' : 'neutral'
  return (
    <Badge tone={tone}>
      <span className="sr-only">{t('Priority:')}</span>
      {PRIORITY_LABEL[priority]}
    </Badge>
  )
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  const tone = status === 'completed' ? 'success' : status === 'overdue' ? 'danger' : status === 'in_progress' ? 'info' : 'neutral'
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>
}

export function CategoryChip({ categoryId }: { categoryId?: string }) {
  const cat = useLookupStore((s) => s.category(categoryId))
  if (!cat) return null
  return <Badge dot={cat.color}>{cat.name}</Badge>
}

/** Category as a dot and plain text (no pill) for tight card meta lines. */
function CategoryText({ categoryId }: { categoryId?: string }) {
  const cat = useLookupStore((s) => s.category(categoryId))
  if (!cat) return null
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: cat.color }} aria-hidden />
      <span className="truncate">{cat.name}</span>
    </span>
  )
}

export function DueLabel({ task, className }: { task: Pick<Task, 'dueAt' | 'status'>; className?: string }) {
  const { t } = useT()
  const tone = dueTone(task.dueAt, task.status)
  if (!task.dueAt) return <span className={cn('text-xs text-subtle', className)}>{t('No deadline')}</span>
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs', tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-muted', className)}>
      <CalendarClock className="h-3.5 w-3.5" aria-hidden />
      {fmtDate(task.dueAt, true)}
    </span>
  )
}

export function TaskFlags({ task }: { task: Task }) {
  const { t } = useT()
  return (
    <span className="inline-flex items-center gap-1.5 text-subtle">
      {task.pendingSync && (
        <span title={t('Waiting to sync')} className="text-warning">
          <CloudOff className="h-3.5 w-3.5" aria-label={t('Waiting to sync')} />
        </span>
      )}
      {task.source === 'voice' && <Mic className="h-3.5 w-3.5" aria-label={t('Captured by voice')} />}
      {task.followUp && task.followUp.status !== 'done' && <AlarmClock className="h-3.5 w-3.5" aria-label={t('Has follow-up')} />}
      {task.carryForwardCount > 0 && (
        <span className="inline-flex items-center text-xs" title={t('Carried forward {carryForwardCount}×', { carryForwardCount: task.carryForwardCount })}>
          <Repeat2 className="h-3.5 w-3.5" aria-hidden />
          {task.carryForwardCount}
        </span>
      )}
      {task.attachments.length > 0 && <Paperclip className="h-3.5 w-3.5" aria-label={t('Has attachments')} />}
      {task.escalated && task.status !== 'completed' && <ShieldAlert className="h-3.5 w-3.5 text-danger" aria-label={t('Escalated')} />}
    </span>
  )
}

export function TaskAssignees({ ids }: { ids: string[] }) {
  const people = useLookupStore((s) => s.people)
  const list = ids.map((id) => people.find((p) => p.id === id)).map((p) => ({ name: p?.name, color: p?.avatarColor }))
  return <AvatarStack people={list} />
}

/** Compact card used by Kanban and dashboards. */
export function TaskCard({ task, draggable, onDragStart, compact }: { task: Task; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void; compact?: boolean }) {
  return (
    <Link
      to={`/app/tasks/${task.id}`}
      draggable={draggable}
      onDragStart={onDragStart}
      className="block rounded-xl border border-border bg-surface px-3 py-2 shadow-[var(--shadow-card)] transition-colors hover:border-border-strong focus-visible:border-brand"
    >
      <div className="flex items-start justify-between gap-2">
        <p className={cn('min-w-0 text-sm leading-snug font-medium text-fg', task.status === 'completed' && 'text-muted line-through')}>{task.title}</p>
        <PriorityBadge priority={task.priority} />
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <DueLabel task={task} />
        <div className="flex items-center gap-2">
          <TaskFlags task={task} />
          {!compact && <TaskAssignees ids={task.assigneeIds} />}
        </div>
      </div>
      {(task.number || (!compact && task.categoryId)) && (
        <div className="mt-1 flex min-w-0 items-center gap-2 text-[11px] text-subtle">
          {task.number && <span className="font-semibold tracking-wide">{task.number}</span>}
          {!compact && <CategoryText categoryId={task.categoryId} />}
        </div>
      )}
    </Link>
  )
}
