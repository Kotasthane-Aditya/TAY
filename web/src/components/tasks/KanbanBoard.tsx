import { useState } from 'react'
import type { Task, TaskStatus } from '@/types/models'
import { cn, STATUS_LABEL } from '@/lib/format'
import { toast } from '@/store/uiStore'
import { TaskCard } from './TaskBits'
import { changeTaskStatus } from './taskActions'
import { useT } from '@/i18n'

const COLUMNS: { status: TaskStatus; accent: string }[] = [
  { status: 'pending', accent: 'bg-subtle' },
  { status: 'in_progress', accent: 'bg-info' },
  { status: 'overdue', accent: 'bg-danger' },
  { status: 'completed', accent: 'bg-success' },
]
const MOVABLE: TaskStatus[] = ['pending', 'in_progress', 'completed']

function MoveMenu({ task }: { task: Task }) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  return (
    <select
      aria-label={t('Move “{title}” to…', { title: task.title })}
      value=""
      disabled={busy}
      onChange={async (e) => {
        const to = e.target.value as TaskStatus
        if (!to) return
        setBusy(true)
        await changeTaskStatus(task, to)
        setBusy(false)
      }}
      className="h-7 w-full rounded-md border border-border bg-surface-2 px-2 text-xs text-muted focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none"
    >
      <option value="">{t('Move to…')}</option>
      {MOVABLE.filter((s) => s !== task.status).map((s) => (
        <option key={s} value={s}>
          {STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  )
}

/** Status board with HTML5 drag-and-drop and a keyboard "Move to…" menu on every card. */
export function KanbanBoard({ tasks }: { tasks: Task[] }) {
  const { t } = useT()
  const [dragId, setDragId] = useState<string>()
  const [over, setOver] = useState<TaskStatus>()

  async function onDrop(status: TaskStatus, e: React.DragEvent) {
    e.preventDefault()
    setOver(undefined)
    const id = e.dataTransfer.getData('text/plain') || dragId
    setDragId(undefined)
    const task = tasks.find((x) => x.id === id)
    if (!task || task.status === status) return
    if (status === 'overdue') {
      toast({ kind: 'info', title: t('Can’t move to Overdue'), body: t('Overdue is set automatically when a deadline passes.') })
      return
    }
    await changeTaskStatus(task, status)
  }

  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-4 lg:overflow-visible" role="list" aria-label={t('Task board')}>
      {COLUMNS.map((col) => {
        const items = tasks.filter((x) => x.status === col.status)
        const headingId = `kanban-${col.status}`
        return (
          <section
            key={col.status}
            role="listitem"
            aria-labelledby={headingId}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = col.status === 'overdue' ? 'none' : 'move'
              setOver(col.status)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(undefined)
            }}
            onDrop={(e) => onDrop(col.status, e)}
            className={cn(
              'flex w-[82vw] max-w-xs shrink-0 snap-start flex-col rounded-[var(--radius-card)] border bg-surface-2 sm:w-72 lg:w-auto lg:max-w-none',
              over === col.status ? (col.status === 'overdue' ? 'border-danger' : 'border-brand') : 'border-border',
            )}
          >
            <header className="flex items-center justify-between gap-2 px-3 py-2.5">
              <h2 id={headingId} className="flex items-center gap-2 text-sm font-semibold text-fg">
                <span className={cn('h-2 w-2 rounded-full', col.accent)} aria-hidden />
                {STATUS_LABEL[col.status]}
              </h2>
              <span className="rounded-full bg-surface px-2 text-xs font-medium text-muted tabular-nums" aria-label={t('{count, plural, one {# task} other {# tasks}}', { count: items.length })}>
                {items.length}
              </span>
            </header>
            <ul className="flex min-h-32 flex-1 flex-col gap-2 px-2 pb-2">
              {items.map((it) => (
                <li key={it.id} className={cn('space-y-1', dragId === it.id && 'opacity-50')} onDragEnd={() => setDragId(undefined)}>
                  <TaskCard
                    task={it}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', it.id)
                      e.dataTransfer.effectAllowed = 'move'
                      setDragId(it.id)
                    }}
                  />
                  <MoveMenu task={it} />
                </li>
              ))}
              {!items.length && <li className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-xs text-subtle">{col.status === 'overdue' ? t('Nothing overdue') : t('Drop tasks here')}</li>}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
