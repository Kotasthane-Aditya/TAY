import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { AlarmClock, ArrowLeftRight, CalendarClock, ChevronDown, CircleCheck, CirclePlay, Clock, CloudOff, Mic, Paperclip, Repeat2, ShieldAlert } from 'lucide-react'
import type { Priority, Task, TaskStatus } from '@/types/models'
import { Badge, AvatarStack } from '@/components/ui/primitives'
import { cn, dueTone, fmtDate, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { changeTaskStatus } from './taskActions'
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

/** Category as a dot and plain text (no pill) for tight card meta lines; falls back to Work / Personal when uncategorized. */
function CategoryText({ task }: { task: Task }) {
  const { t } = useT()
  const cat = useLookupStore((s) => s.category(task.categoryId))
  const isPersonal = task.kind === 'individual' || (!task.kind && !task.orgId)
  const label = cat?.name ?? (isPersonal ? t('Personal') : t('Work'))
  const color = cat?.color ?? (isPersonal ? '#d97706' : '#0891b2')
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
      <span className="truncate">{label}</span>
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

const MOVE_TARGETS: { value: TaskStatus; label: string; icon: typeof Clock; tone: string }[] = [
  { value: 'pending', label: 'Pending', icon: Clock, tone: 'text-muted' },
  { value: 'in_progress', label: 'In progress', icon: CirclePlay, tone: 'text-info' },
  { value: 'completed', label: 'Completed', icon: CircleCheck, tone: 'text-success' },
]

/** Outlined brand pill showing current status with a custom dropdown to move status. */
export function StatusPillMenu({ task }: { task: Task }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const targets = MOVE_TARGETS.filter((m) => m.value !== task.status)

  return (
    <div
      ref={ref}
      className="relative shrink-0"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <button
        type="button"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-brand/35 bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand-strong transition-colors hover:border-brand disabled:opacity-60"
      >
        <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{busy ? t('Updating…') : t(STATUS_LABEL[task.status])}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 bottom-full z-30 mb-1.5 min-w-[168px] rounded-2xl border border-border bg-surface p-1.5 shadow-lg"
        >
          <p className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-subtle uppercase">{t('Move to')}</p>
          {targets.map((m) => {
            const Icon = m.icon
            return (
              <button
                key={m.value}
                type="button"
                role="menuitem"
                onClick={async () => {
                  setOpen(false)
                  setBusy(true)
                  await changeTaskStatus(task, m.value)
                  setBusy(false)
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-surface-2"
              >
                <Icon className={cn('h-4 w-4 shrink-0', m.tone)} aria-hidden />
                <span>{t(m.label)}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Compact two-row task card matching the mobile card layout. */
export function TaskCard({ task, draggable, onDragStart, compact }: { task: Task; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void; compact?: boolean }) {
  return (
    <Link
      to={`/app/tasks/${task.id}`}
      draggable={draggable}
      onDragStart={onDragStart}
      className={cn(
        'block rounded-2xl border border-border bg-surface px-3.5 py-2.5 shadow-[var(--shadow-card)] transition-colors hover:border-brand/50 focus-visible:border-brand',
        task.status === 'completed' && 'opacity-75',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={cn('min-w-0 line-clamp-2 text-sm leading-snug font-semibold text-fg', task.status === 'completed' && 'text-muted line-through')}>
          {task.title}
        </p>
        <PriorityBadge priority={task.priority} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <DueLabel task={task} className="shrink-0" />
          {!compact && <CategoryText task={task} />}
          <TaskFlags task={task} />
        </div>
        {!compact && (
          <div className="flex shrink-0 items-center gap-2">
            <TaskAssignees ids={task.assigneeIds} />
            <StatusPillMenu task={task} />
          </div>
        )}
      </div>
    </Link>
  )
}
