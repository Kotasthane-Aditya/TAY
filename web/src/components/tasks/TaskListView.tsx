import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CheckCheck } from 'lucide-react'
import type { Task, TaskStatus } from '@/types/models'
import { Button } from '@/components/ui/primitives'
import { cn, fmtDayHeading } from '@/lib/format'
import { groupTasksByCreatedDay, groupTasksByDueDay } from '@/lib/taskDays'
import { taskCommands } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { CategoryChip, DueLabel, PriorityBadge, TaskAssignees, TaskCard, TaskFlags } from './TaskBits'
import { changeTaskStatus, STATUS_OPTIONS } from './taskActions'
import { useT } from '@/i18n'

function StatusSelect({ task }: { task: Task }) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  return (
    <select
      aria-label={t('Status of {title}', { title: task.title })}
      value={task.status}
      disabled={busy}
      onChange={async (e) => {
        setBusy(true)
        await changeTaskStatus(task, e.target.value as TaskStatus)
        setBusy(false)
      }}
      className={cn(
        'h-8 rounded-md border border-border bg-surface px-2 text-xs font-medium focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none disabled:opacity-50',
        task.status === 'completed' ? 'text-success' : task.status === 'overdue' ? 'text-danger' : task.status === 'in_progress' ? 'text-info' : 'text-fg',
      )}
    >
      {STATUS_OPTIONS.map((o) => (
        <option key={o.value} value={o.value} disabled={o.value === 'overdue'}>
          {t(o.label)}
        </option>
      ))}
    </select>
  )
}

type Entry = { kind: 'day'; key: string; date: Date; noDeadline?: boolean } | { kind: 'task'; task: Task }
export type TaskGrouping = 'created' | 'due' | 'none'

/** The centred day chip between groups, like the dates in a chat ("Today" is tinted). */
function DayChip({ date, noDeadline = false }: { date: Date; noDeadline?: boolean }) {
  const { t } = useT()
  const today = !noDeadline && fmtDayHeading(date) === fmtDayHeading(new Date())
  return (
    <div className="flex justify-center py-1">
      <h3 className={cn('rounded-full px-3 py-0.5 text-xs font-medium', today ? 'bg-brand-soft text-brand-strong' : 'bg-surface-2 text-muted')}>{noDeadline ? t('No deadline') : fmtDayHeading(date)}</h3>
    </div>
  )
}

/**
 * Desktop table with bulk selection; card list on small screens. With `grouping` the tasks are grouped by the day they are due
 * (earliest first, tasks without a deadline last) or by the day they were created (newest first), with the day shown in the
 * middle above that day's tasks.
 */
export function TaskListView({ tasks, grouping = 'none' }: { tasks: Task[]; grouping?: TaskGrouping }) {
  const { t } = useT()
  const entries = useMemo<Entry[]>(() => {
    const groups = grouping === 'due' ? groupTasksByDueDay(tasks) : grouping === 'created' ? groupTasksByCreatedDay(tasks) : undefined
    if (!groups) return tasks.map((task): Entry => ({ kind: 'task', task }))
    return groups.flatMap((g): Entry[] => [{ kind: 'day', key: g.key, date: g.date, noDeadline: g.noDeadline }, ...g.tasks.map((task): Entry => ({ kind: 'task', task }))])
  }, [tasks, grouping])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)

  // Drop selections that are no longer visible.
  const ids = useMemo(() => new Set(tasks.map((x) => x.id)), [tasks])
  useEffect(() => {
    setSelected((s) => {
      const next = new Set([...s].filter((id) => ids.has(id)))
      return next.size === s.size ? s : next
    })
  }, [ids])

  const allSelected = tasks.length > 0 && selected.size === tasks.length
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  async function bulkComplete() {
    const list = tasks.filter((x) => selected.has(x.id) && x.status !== 'completed')
    if (!list.length) return toast({ kind: 'info', title: t('Selected tasks are already complete') })
    setBulkBusy(true)
    let ok = 0
    let queued = 0
    let failed = 0
    for (const item of list) {
      try {
        const res = await taskCommands.complete(item, {})
        ok++
        if (res.queued) queued++
      } catch {
        failed++
      }
    }
    setBulkBusy(false)
    setSelected(new Set())
    toast({
      kind: failed ? 'warning' : 'success',
      title: t('{count, plural, one {# task marked complete} other {# tasks marked complete}}', { count: ok }),
      body: [queued && t('{count} saved offline', { count: queued }), failed && t('{count} could not be updated', { count: failed })].filter(Boolean).join(' · ') || undefined,
    })
  }

  const renderRow = (task: Task) => (
    <tr key={task.id} className={cn('transition-colors hover:bg-surface-2', selected.has(task.id) && 'bg-brand-soft')}>
      <td className="px-3 py-2">
        <input type="checkbox" aria-label={t('Select {title}', { title: task.title })} checked={selected.has(task.id)} onChange={() => toggle(task.id)} className="h-4 w-4 accent-[var(--brand)]" />
      </td>
      <td className="px-3 py-2 text-xs font-semibold whitespace-nowrap text-subtle">{task.number ?? '—'}</td>
      <td className="max-w-md px-3 py-2">
        <div className="flex items-center gap-2">
          <Link to={`/app/tasks/${task.id}`} className={cn('font-medium text-fg hover:text-brand hover:underline', task.status === 'completed' && 'text-muted line-through')}>
            {task.title}
          </Link>
          <TaskFlags task={task} />
        </div>
      </td>
      <td className="px-3 py-2">
        <CategoryChip categoryId={task.categoryId} />
      </td>
      <td className="px-3 py-2">
        <PriorityBadge priority={task.priority} />
      </td>
      <td className="px-3 py-2">
        <StatusSelect task={task} />
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        <DueLabel task={task} />
      </td>
      <td className="px-3 py-2">
        <TaskAssignees ids={task.assigneeIds} />
      </td>
    </tr>
  )

  const renderCard = (task: Task) => (
    <li key={task.id} className="flex items-start gap-2">
      <input type="checkbox" aria-label={t('Select {title}', { title: task.title })} checked={selected.has(task.id)} onChange={() => toggle(task.id)} className="mt-3 h-4 w-4 shrink-0 accent-[var(--brand)]" />
      <div className="min-w-0 flex-1">
        <TaskCard task={task} />
      </div>
    </li>
  )

  return (
    <>
      {selected.size > 0 && (
        <div className="sticky top-2 z-10 mb-3 flex items-center justify-between gap-3 rounded-xl border border-brand bg-brand-soft px-4 py-2 text-sm" role="region" aria-label={t('Bulk actions')}>
          <span className="font-medium text-brand-strong">{t('{count} selected', { count: selected.size })}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              {t('Clear')}</Button>
            <Button size="sm" variant="success" loading={bulkBusy} onClick={bulkComplete} icon={<CheckCheck className="h-4 w-4" />}>
              {t('Mark complete')}</Button>
          </div>
        </div>
      )}

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('Tasks')}</caption>
          <thead className="border-b border-border bg-surface-2 text-left text-xs font-medium tracking-wide text-subtle uppercase">
            <tr>
              <th scope="col" className="w-10 px-3 py-2">
                <input type="checkbox" aria-label={t('Select all tasks')} checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(tasks.map((x) => x.id)))} className="h-4 w-4 accent-[var(--brand)]" />
              </th>
              <th scope="col" className="px-3 py-2">{t('Number')}</th>
              <th scope="col" className="px-3 py-2">{t('Title')}</th>
              <th scope="col" className="px-3 py-2">{t('Category')}</th>
              <th scope="col" className="px-3 py-2">{t('Priority')}</th>
              <th scope="col" className="px-3 py-2">{t('Status')}</th>
              <th scope="col" className="px-3 py-2">{t('Due')}</th>
              <th scope="col" className="px-3 py-2">{t('Assignees')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {entries.map((entry) => entry.kind === 'day' ? (
              <tr key={`day:${entry.key}`}>
                <td colSpan={8} className="bg-surface-2/50 px-3 py-1">
                  <DayChip date={entry.date} noDeadline={entry.noDeadline} />
                </td>
              </tr>
            ) : renderRow(entry.task))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="space-y-1.5 md:hidden">
        {entries.map((entry) => entry.kind === 'day' ? (
          <li key={`day:${entry.key}`} aria-label={entry.noDeadline ? t('No deadline') : fmtDayHeading(entry.date)}>
            <DayChip date={entry.date} noDeadline={entry.noDeadline} />
          </li>
        ) : renderCard(entry.task))}
      </ul>
    </>
  )
}
