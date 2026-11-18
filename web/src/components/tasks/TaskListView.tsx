import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CheckCheck } from 'lucide-react'
import type { Task, TaskStatus } from '@/types/models'
import { Button } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { taskCommands } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { CategoryChip, DueLabel, PriorityBadge, TaskAssignees, TaskCard, TaskFlags } from './TaskBits'
import { changeTaskStatus, STATUS_OPTIONS } from './taskActions'

function StatusSelect({ task }: { task: Task }) {
  const [busy, setBusy] = useState(false)
  return (
    <select
      aria-label={`Status of ${task.title}`}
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
          {o.label}
        </option>
      ))}
    </select>
  )
}

/** Desktop table with bulk selection; card list on small screens. */
export function TaskListView({ tasks }: { tasks: Task[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)

  // Drop selections that are no longer visible.
  const ids = useMemo(() => new Set(tasks.map((t) => t.id)), [tasks])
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
    const list = tasks.filter((t) => selected.has(t.id) && t.status !== 'completed')
    if (!list.length) return toast({ kind: 'info', title: 'Selected tasks are already complete' })
    setBulkBusy(true)
    let ok = 0
    let queued = 0
    let failed = 0
    for (const t of list) {
      try {
        const res = await taskCommands.complete(t, {})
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
      title: `${ok} task${ok === 1 ? '' : 's'} marked complete`,
      body: [queued && `${queued} saved offline`, failed && `${failed} could not be updated`].filter(Boolean).join(' · ') || undefined,
    })
  }

  return (
    <>
      {selected.size > 0 && (
        <div className="sticky top-2 z-10 mb-3 flex items-center justify-between gap-3 rounded-xl border border-brand bg-brand-soft px-4 py-2 text-sm" role="region" aria-label="Bulk actions">
          <span className="font-medium text-brand-strong">{selected.size} selected</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button size="sm" variant="success" loading={bulkBusy} onClick={bulkComplete} icon={<CheckCheck className="h-4 w-4" />}>
              Mark complete
            </Button>
          </div>
        </div>
      )}

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">Tasks</caption>
          <thead className="border-b border-border bg-surface-2 text-left text-xs font-medium tracking-wide text-subtle uppercase">
            <tr>
              <th scope="col" className="w-10 px-3 py-2.5">
                <input type="checkbox" aria-label="Select all tasks" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(tasks.map((t) => t.id)))} className="h-4 w-4 accent-[var(--brand)]" />
              </th>
              <th scope="col" className="px-3 py-2.5">Number</th>
              <th scope="col" className="px-3 py-2.5">Title</th>
              <th scope="col" className="px-3 py-2.5">Category</th>
              <th scope="col" className="px-3 py-2.5">Priority</th>
              <th scope="col" className="px-3 py-2.5">Status</th>
              <th scope="col" className="px-3 py-2.5">Due</th>
              <th scope="col" className="px-3 py-2.5">Assignees</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {tasks.map((t) => (
              <tr key={t.id} className={cn('transition-colors hover:bg-surface-2', selected.has(t.id) && 'bg-brand-soft')}>
                <td className="px-3 py-2.5">
                  <input type="checkbox" aria-label={`Select ${t.title}`} checked={selected.has(t.id)} onChange={() => toggle(t.id)} className="h-4 w-4 accent-[var(--brand)]" />
                </td>
                <td className="px-3 py-2.5 text-xs font-semibold whitespace-nowrap text-subtle">{t.number ?? '—'}</td>
                <td className="max-w-md px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <Link to={`/app/tasks/${t.id}`} className={cn('font-medium text-fg hover:text-brand hover:underline', t.status === 'completed' && 'text-muted line-through')}>
                      {t.title}
                    </Link>
                    <TaskFlags task={t} />
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <CategoryChip categoryId={t.categoryId} />
                </td>
                <td className="px-3 py-2.5">
                  <PriorityBadge priority={t.priority} />
                </td>
                <td className="px-3 py-2.5">
                  <StatusSelect task={t} />
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <DueLabel task={t} />
                </td>
                <td className="px-3 py-2.5">
                  <TaskAssignees ids={t.assigneeIds} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="space-y-2 md:hidden">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-start gap-2">
            <input type="checkbox" aria-label={`Select ${t.title}`} checked={selected.has(t.id)} onChange={() => toggle(t.id)} className="mt-4 h-4 w-4 shrink-0 accent-[var(--brand)]" />
            <div className="min-w-0 flex-1">
              <TaskCard task={t} />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
