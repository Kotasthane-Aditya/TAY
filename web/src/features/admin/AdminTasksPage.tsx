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
import { useT } from '@/i18n'

const STATUSES: TaskStatus[] = ['pending', 'in_progress', 'overdue', 'completed']
const PRIORITIES: Priority[] = ['high', 'medium', 'low']

export default function AdminTasksPage() {
  const { t } = useT()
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
    const timer = setTimeout(() => setQ(search.trim()), 250)
    return () => clearTimeout(timer)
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
      const visible = new Set(tasks.map((x) => x.id))
      const next = new Set([...s].filter((id) => visible.has(id)))
      return next.size === s.size ? s : next
    })
  }, [tasks])

  const selTasks = tasks.filter((x) => selected.has(x.id))
  const allChecked = tasks.length > 0 && selected.size === tasks.length
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(tasks.map((x) => x.id)))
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

  async function runBulk(kind: 'complete' | 'delete', fn: (task: Task) => Promise<unknown>) {
    setBusy(true)
    let ok = 0
    let firstErr: string | undefined
    for (const task of selTasks) {
      try {
        await fn(task)
        ok++
      } catch (e) {
        firstErr ??= errorMessage(e)
      }
    }
    setBusy(false)
    setModal(null)
    setSelected(new Set())
    if (ok) toast({ kind: 'success', title: kind === 'complete' ? t('Completed {count, plural, one {# task} other {# tasks}}', { count: ok }) : t('Deleted {count, plural, one {# task} other {# tasks}}', { count: ok }) })
    if (firstErr) toast({ kind: 'error', title: t('{count} task(s) failed', { count: selTasks.length - ok }), body: firstErr })
  }

  const markComplete = () => runBulk('complete', (task) => (task.status === 'completed' ? Promise.resolve() : taskCommands.complete(task, { note: 'Marked complete by admin' })))
  const remove = () => runBulk('delete', (task) => taskCommands.remove(task))

  async function exportCsv() {
    const name = (id: string) => people.find((p) => p.id === id)?.name ?? id
    const rows = tasks.map((x) => ({
      [t('Number')]: x.number ?? '',
      [t('Title')]: x.title,
      [t('Category')]: categories.find((c) => c.id === x.categoryId)?.name ?? '',
      [t('Assignees')]: x.assigneeIds.map(name).join('; '),
      [t('Priority')]: PRIORITY_LABEL[x.priority],
      [t('Status')]: STATUS_LABEL[x.status],
      [t('Due date')]: x.dueAt ? new Date(x.dueAt).toLocaleString() : '',
      [t('Tags')]: x.tags.join('; '),
      [t('Escalated')]: x.escalated ? t('Yes') : '',
      [t('Carried forward')]: x.carryForwardCount,
    }))
    try {
      await downloadWorkbook(`tasks-${stamp()}.csv`, [{ name: t('Tasks'), rows: rows.length ? rows : [[t('No tasks')]] }], 'csv')
    } catch (e) {
      toast({ kind: 'error', title: t('Export failed'), body: errorMessage(e) })
    }
  }

  const assignable = people.filter((p) => p.active || tasks.some((x) => x.assigneeIds.includes(p.id)))

  return (
    <div>
      <PageHeader
        title={t('Task manager')}
        subtitle={t('Every task across the organisation')}
        actions={
          <>
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={!tasks.length}>
              {t('Export CSV')}</Button>
            {canBulk && (
              <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => navigate('/admin/tasks/bulk')}>
                {t('Bulk upload')}</Button>
            )}
            {canAssign && (
              <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => navigate('/admin/tasks/assign')}>
                {t('Assign task')}</Button>
            )}
          </>
        }
      />

      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Input aria-label={t('Search tasks')} placeholder={t('Search number, title, tag…')} value={search} onChange={(e) => setSearch(e.target.value)} leading={<Search className="h-4 w-4" />} wrapperClassName="lg:col-span-2" />
          <Select aria-label={t('Status')} value={status} onChange={(e) => setStatus(e.target.value)} placeholder={t('All statuses')} options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
          <Select aria-label={t('Priority')} value={priority} onChange={(e) => setPriority(e.target.value)} placeholder={t('All priorities')} options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
          <Select aria-label={t('Category')} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} placeholder={t('All categories')} options={categories.map((c) => ({ value: c.id, label: `${c.name} (${c.prefix})` }))} />
          <Select aria-label={t('Assignee')} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} placeholder={t('All assignees')} options={assignable.map((p) => ({ value: p.id, label: p.name }))} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-muted">
            <label htmlFor="tm-sort">{t('Sort by')}</label>
            <select id="tm-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-8 rounded-lg border border-border bg-surface px-2 text-sm text-fg">
              <option value="dueAt">{t('Due date (soonest)')}</option>
              <option value="-dueAt">{t('Due date (latest)')}</option>
              <option value="priority">{t('Priority')}</option>
              <option value="-updatedAt">{t('Recently updated')}</option>
              <option value="createdAt">{t('Created (oldest)')}</option>
            </select>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted">
            <span aria-live="polite">{loading ? t('Loading…') : t('{count, plural, one {# task} other {# tasks}}', { count: tasks.length })}</span>
            {filtersActive && (
              <button className="inline-flex items-center gap-1 text-brand-strong hover:underline" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" /> {t('Clear filters')}
              </button>
            )}
          </div>
        </div>
      </Card>

      {selected.size > 0 && (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand bg-surface p-2 pl-4 shadow-[var(--shadow-pop)]" role="region" aria-label={t('Bulk actions')}>
          <span className="mr-auto text-sm font-medium text-fg">{t('{count} selected', { count: selected.size })}</span>
          {canAssign && (
            <>
              <Button size="sm" variant="secondary" icon={<Users className="h-4 w-4" />} onClick={() => setModal('reassign')}>
                {t('Reassign')}</Button>
              <Button size="sm" variant="secondary" icon={<ShieldAlert className="h-4 w-4" />} onClick={() => setModal('escalate')}>
                {t('Escalate')}</Button>
            </>
          )}
          <Button size="sm" variant="secondary" icon={<CheckCircle2 className="h-4 w-4" />} loading={busy && modal === null} onClick={markComplete}>
            {t('Mark complete')}</Button>
          {canDelete && (
            <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setModal('delete')}>
              {t('Delete')}</Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} aria-label={t('Clear selection')}>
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
          <EmptyState title={t('No tasks found')} body={filtersActive ? t('Try clearing some filters.') : t('Assign a task to get started.')} />
        </Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          {data.fromCache && <p className="border-b border-border bg-warning-soft px-4 py-2 text-xs text-warning">{t('Showing cached tasks — you appear to be offline.')}</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
                <tr>
                  <th className="w-10 px-4 py-2.5">
                    <input type="checkbox" aria-label={t('Select all tasks')} checked={allChecked} onChange={toggleAll} className="h-4 w-4 accent-[var(--brand)]" />
                  </th>
                  <th className="px-3 py-2.5 font-medium">{t('Number')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Title')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Category')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Assignees')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Priority')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Status')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Due')}</th>
                  <th className="px-3 py-2.5 font-medium">
                    <span className="sr-only">{t('Flags')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr
                    key={task.id}
                    onClick={() => navigate(`/app/tasks/${task.id}`)}
                    className={cn('cursor-pointer border-t border-border hover:bg-surface-2', selected.has(task.id) && 'bg-brand-soft')}
                  >
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={t('Select {name}', { name: task.number ?? task.title })} checked={selected.has(task.id)} onChange={() => toggle(task.id)} className="h-4 w-4 accent-[var(--brand)]" />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap text-muted">{task.number ?? '—'}</td>
                    <td className="max-w-72 px-3 py-2.5">
                      <a
                        href={`/app/tasks/${task.id}`}
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          navigate(`/app/tasks/${task.id}`)
                        }}
                        className={cn('block truncate font-medium text-fg hover:text-brand-strong', task.status === 'completed' && 'text-muted line-through')}
                      >
                        {task.title}
                      </a>
                    </td>
                    <td className="px-3 py-2.5">
                      <CategoryChip categoryId={task.categoryId} />
                    </td>
                    <td className="px-3 py-2.5">
                      <TaskAssignees ids={task.assigneeIds} />
                    </td>
                    <td className="px-3 py-2.5">
                      <PriorityBadge priority={task.priority} />
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={task.status} />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <DueLabel task={task} />
                    </td>
                    <td className="px-3 py-2.5">
                      <TaskFlags task={task} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <AssignModal open={modal === 'reassign' || modal === 'escalate'} onClose={() => setModal(null)} mode={modal === 'escalate' ? 'escalate' : 'reassign'} taskIds={selTasks.map((x) => x.id)} onDone={() => setSelected(new Set())} />
      <ConfirmDialog
        open={modal === 'delete'}
        onClose={() => setModal(null)}
        onConfirm={remove}
        loading={busy}
        danger
        title={t('Delete {count, plural, one {# task} other {# tasks}}?', { count: selected.size })}
        body={t('Deleted tasks are removed for everyone, including assignees. This cannot be undone.')}
        confirmLabel={t('Delete')}
      />
    </div>
  )
}
