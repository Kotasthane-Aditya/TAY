import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { CheckCircle2, Download, FileSpreadsheet, Search, ShieldAlert, Trash2, UserPlus, Users, X } from 'lucide-react'
import type { Priority, Task, TaskStatus } from '@/types/models'
import type { TaskQuery } from '@/api/contracts'
import { Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { CategoryChip, DueLabel, PriorityBadge, StatusBadge, TaskAssignees, TaskFlags } from '@/components/tasks/TaskBits'
import { useAsync } from '@/hooks/useAsync'
import { cn, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format'
import { usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { fetchTasks, taskCommands, useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { AssignModal } from './components/PeoplePicker'
import { downloadWorkbook, errorMessage, stamp } from './shared'

const STATUSES: TaskStatus[] = ['pending', 'in_progress', 'overdue', 'completed']
const PRIORITIES: Priority[] = ['high', 'medium', 'low']

export default function AdminTasksPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const revision = useTaskStore((s) => s.revision)
  const { categories, people, load } = useLookupStore()
  const canAssign = usePermission('task.assign')
  const canBulk = usePermission('task.bulk')
  const canDelete = usePermission('task.delete_any')

  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<string>(params.get('status') ?? '')
  const [priority, setPriority] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [sort, setSort] = useState<NonNullable<TaskQuery['sort']>>('dueAt')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState<'reassign' | 'escalate' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])

  const query: TaskQuery = {
    scope: 'org',
    q: q || undefined,
    status: status ? [status as TaskStatus] : undefined,
    priority: priority ? [priority as Priority] : undefined,
    categoryId: categoryId ? [categoryId] : undefined,
    assigneeId: assigneeId ? [assigneeId] : undefined,
    sort,
  }
  const { data, error, loading, reload } = useAsync(() => fetchTasks(query), [q, status, priority, categoryId, assigneeId, sort, revision])
  const tasks = useMemo(() => data?.items ?? [], [data])

  // Drop selections that are no longer visible.
  useEffect(() => {
    setSelected((s) => {
      const visible = new Set(tasks.map((t) => t.id))
      const next = new Set([...s].filter((id) => visible.has(id)))
      return next.size === s.size ? s : next
    })
  }, [tasks])

  const selTasks = tasks.filter((t) => selected.has(t.id))
  const allChecked = tasks.length > 0 && selected.size === tasks.length
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(tasks.map((t) => t.id)))
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const filtersActive = !!(search || status || priority || categoryId || assigneeId)
  const clearFilters = () => {
    setSearch('')
    setStatus('')
    setPriority('')
    setCategoryId('')
    setAssigneeId('')
  }

  async function runBulk(label: string, fn: (t: Task) => Promise<unknown>) {
    setBusy(true)
    let ok = 0
    let firstErr: string | undefined
    for (const t of selTasks) {
      try {
        await fn(t)
        ok++
      } catch (e) {
        firstErr ??= errorMessage(e)
      }
    }
    setBusy(false)
    setModal(null)
    setSelected(new Set())
    if (ok) toast({ kind: 'success', title: `${label} ${ok} task${ok === 1 ? '' : 's'}` })
    if (firstErr) toast({ kind: 'error', title: `${selTasks.length - ok} task(s) failed`, body: firstErr })
  }

  const markComplete = () => runBulk('Completed', (t) => (t.status === 'completed' ? Promise.resolve() : taskCommands.complete(t, { note: 'Marked complete by admin' })))
  const remove = () => runBulk('Deleted', (t) => taskCommands.remove(t))

  async function exportCsv() {
    const name = (id: string) => people.find((p) => p.id === id)?.name ?? id
    const rows = tasks.map((t) => ({
      Number: t.number ?? '',
      Title: t.title,
      Category: categories.find((c) => c.id === t.categoryId)?.name ?? '',
      Assignees: t.assigneeIds.map(name).join('; '),
      Priority: PRIORITY_LABEL[t.priority],
      Status: STATUS_LABEL[t.status],
      'Due date': t.dueAt ? new Date(t.dueAt).toLocaleString() : '',
      Tags: t.tags.join('; '),
      Escalated: t.escalated ? 'Yes' : '',
      'Carried forward': t.carryForwardCount,
    }))
    try {
      await downloadWorkbook(`tasks-${stamp()}.csv`, [{ name: 'Tasks', rows: rows.length ? rows : [['No tasks']] }], 'csv')
    } catch (e) {
      toast({ kind: 'error', title: 'Export failed', body: errorMessage(e) })
    }
  }

  const assignable = people.filter((p) => p.active || tasks.some((t) => t.assigneeIds.includes(p.id)))

  return (
    <div>
      <PageHeader
        title="Task manager"
        subtitle="Every task across the organisation"
        actions={
          <>
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={!tasks.length}>
              Export CSV
            </Button>
            {canBulk && (
              <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => navigate('/admin/tasks/bulk')}>
                Bulk upload
              </Button>
            )}
            {canAssign && (
              <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => navigate('/admin/tasks/assign')}>
                Assign task
              </Button>
            )}
          </>
        }
      />

      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Input aria-label="Search tasks" placeholder="Search number, title, tag…" value={search} onChange={(e) => setSearch(e.target.value)} leading={<Search className="h-4 w-4" />} wrapperClassName="lg:col-span-2" />
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
          <Select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} placeholder="All priorities" options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
          <Select aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} placeholder="All categories" options={categories.map((c) => ({ value: c.id, label: `${c.name} (${c.prefix})` }))} />
          <Select aria-label="Assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} placeholder="All assignees" options={assignable.map((p) => ({ value: p.id, label: p.name }))} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-muted">
            <label htmlFor="tm-sort">Sort by</label>
            <select id="tm-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-8 rounded-lg border border-border bg-surface px-2 text-sm text-fg">
              <option value="dueAt">Due date (soonest)</option>
              <option value="-dueAt">Due date (latest)</option>
              <option value="priority">Priority</option>
              <option value="-updatedAt">Recently updated</option>
              <option value="createdAt">Created (oldest)</option>
            </select>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted">
            <span aria-live="polite">{loading ? 'Loading…' : `${tasks.length} task${tasks.length === 1 ? '' : 's'}`}</span>
            {filtersActive && (
              <button className="inline-flex items-center gap-1 text-brand-strong hover:underline" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" /> Clear filters
              </button>
            )}
          </div>
        </div>
      </Card>

      {selected.size > 0 && (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand bg-surface p-2 pl-4 shadow-[var(--shadow-pop)]" role="region" aria-label="Bulk actions">
          <span className="mr-auto text-sm font-medium text-fg">{selected.size} selected</span>
          {canAssign && (
            <>
              <Button size="sm" variant="secondary" icon={<Users className="h-4 w-4" />} onClick={() => setModal('reassign')}>
                Reassign
              </Button>
              <Button size="sm" variant="secondary" icon={<ShieldAlert className="h-4 w-4" />} onClick={() => setModal('escalate')}>
                Escalate
              </Button>
            </>
          )}
          <Button size="sm" variant="secondary" icon={<CheckCircle2 className="h-4 w-4" />} loading={busy && modal === null} onClick={markComplete}>
            Mark complete
          </Button>
          {canDelete && (
            <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setModal('delete')}>
              Delete
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} aria-label="Clear selection">
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Card className="p-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="mb-2 h-10" />
          ))}
        </Card>
      ) : tasks.length === 0 ? (
        <Card>
          <EmptyState title="No tasks found" body={filtersActive ? 'Try clearing some filters.' : 'Assign a task to get started.'} />
        </Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          {data.fromCache && <p className="border-b border-border bg-warning-soft px-4 py-2 text-xs text-warning">Showing cached tasks — you appear to be offline.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
                <tr>
                  <th className="w-10 px-4 py-2.5">
                    <input type="checkbox" aria-label="Select all tasks" checked={allChecked} onChange={toggleAll} className="h-4 w-4 accent-[var(--brand)]" />
                  </th>
                  <th className="px-3 py-2.5 font-medium">Number</th>
                  <th className="px-3 py-2.5 font-medium">Title</th>
                  <th className="px-3 py-2.5 font-medium">Category</th>
                  <th className="px-3 py-2.5 font-medium">Assignees</th>
                  <th className="px-3 py-2.5 font-medium">Priority</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Due</th>
                  <th className="px-3 py-2.5 font-medium">
                    <span className="sr-only">Flags</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/app/tasks/${t.id}`)}
                    className={cn('cursor-pointer border-t border-border hover:bg-surface-2', selected.has(t.id) && 'bg-brand-soft')}
                  >
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Select ${t.number ?? t.title}`} checked={selected.has(t.id)} onChange={() => toggle(t.id)} className="h-4 w-4 accent-[var(--brand)]" />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap text-muted">{t.number ?? '—'}</td>
                    <td className="max-w-72 px-3 py-2.5">
                      <a
                        href={`/app/tasks/${t.id}`}
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          navigate(`/app/tasks/${t.id}`)
                        }}
                        className={cn('block truncate font-medium text-fg hover:text-brand-strong', t.status === 'completed' && 'text-muted line-through')}
                      >
                        {t.title}
                      </a>
                    </td>
                    <td className="px-3 py-2.5">
                      <CategoryChip categoryId={t.categoryId} />
                    </td>
                    <td className="px-3 py-2.5">
                      <TaskAssignees ids={t.assigneeIds} />
                    </td>
                    <td className="px-3 py-2.5">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <DueLabel task={t} />
                    </td>
                    <td className="px-3 py-2.5">
                      <TaskFlags task={t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <AssignModal open={modal === 'reassign' || modal === 'escalate'} onClose={() => setModal(null)} mode={modal === 'escalate' ? 'escalate' : 'reassign'} taskIds={selTasks.map((t) => t.id)} onDone={() => setSelected(new Set())} />
      <ConfirmDialog
        open={modal === 'delete'}
        onClose={() => setModal(null)}
        onConfirm={remove}
        loading={busy}
        danger
        title={`Delete ${selected.size} task${selected.size === 1 ? '' : 's'}?`}
        body="Deleted tasks are removed for everyone, including assignees. This cannot be undone."
        confirmLabel="Delete"
      />
    </div>
  )
}
