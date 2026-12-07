import { useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { format, parse } from 'date-fns'
import { CalendarDays, CheckCheck, Columns3, List, ListChecks, Mic, Plus } from 'lucide-react'
import { Button, EmptyState, ErrorState, PageHeader, Segmented, Skeleton } from '@/components/ui/primitives'
import { activeFilterCount, OPEN_STATUSES, parseTaskParams, showingCompletedOnly, TaskFilters } from '@/components/tasks/TaskFilters'
import { TaskListView } from '@/components/tasks/TaskListView'
import { KanbanBoard } from '@/components/tasks/KanbanBoard'
import { CalendarView, calendarRange } from '@/components/tasks/CalendarView'
import { OfflineBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { useTaskKind } from '@/hooks/useTaskKind'
import { usePermission } from '@/store/authStore'
import { fetchTasks, useTaskStore } from '@/store/taskStore'
import { useUiStore } from '@/store/uiStore'
import { useT } from '@/i18n'

type View = 'list' | 'kanban' | 'calendar'
const VIEWS: View[] = ['list', 'kanban', 'calendar']

export default function TasksPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const storedView = useUiStore((s) => s.taskView)
  const setTaskView = useUiStore((s) => s.setTaskView)
  const revision = useTaskStore((s) => s.revision)
  const kind = useTaskKind(params)
  const canViewAll = usePermission('task.view_all')

  const urlView = params.get('view') as View | null
  const view: View = urlView && VIEWS.includes(urlView) ? urlView : storedView

  const monthParam = params.get('month')
  const month = useMemo(() => {
    const d = monthParam ? parse(monthParam, 'yyyy-MM', new Date()) : new Date()
    return isNaN(d.getTime()) ? new Date() : d
  }, [monthParam])

  const query = useMemo(() => {
    const q = parseTaskParams(params, { kind, canViewAll })
    if (view === 'calendar') {
      const { from, to } = calendarRange(month)
      q.dueFrom = from.toISOString()
      q.dueTo = to.toISOString()
    }
    // The list shows what is still open; completed tasks appear only when asked for (double-tick button or the status filter).
    if (view === 'list' && !q.status) q.status = OPEN_STATUSES
    return q
  }, [params, view, month, kind, canViewAll])
  const queryKey = JSON.stringify(query)

  const { data, error, loading, reload } = useAsync(() => fetchTasks(query), [queryKey, revision])

  const setView = (v: View) => {
    setTaskView(v)
    const next = new URLSearchParams(params)
    next.delete('view')
    setParams(next, { replace: true })
  }
  const setMonth = (d: Date) => {
    const next = new URLSearchParams(params)
    next.set('month', format(d, 'yyyy-MM'))
    setParams(next, { replace: true })
  }

  const filtered = activeFilterCount(params) > 0
  const completedOnly = showingCompletedOnly(params)
  const toggleCompleted = () => {
    const next = new URLSearchParams(params)
    next.delete('status')
    if (!completedOnly) next.set('status', 'completed')
    setParams(next, { replace: true })
  }
  const tasks = data?.items ?? []

  return (
    <div>
      <PageHeader
        title={t('Tasks')}
        subtitle={t('Everything on your plate, in the view that suits you.')}
        actions={
          <>
            {data?.fromCache && <OfflineBadge />}
            <Button variant="secondary" icon={<Mic className="h-4 w-4" />} onClick={() => navigate('/app/capture')}>
              {t('Voice')}</Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate(`/app/tasks/new?kind=${kind}`)}>
              {t('New task')}</Button>
          </>
        }
      />

      <TaskFilters
        params={params}
        setParams={(p) => setParams(p, { replace: true })}
        resultCount={data?.items.length}
        loading={loading}
        hideDueRange={view === 'calendar'}
        afterSearch={
          <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <Segmented<View>
              label={t('Task view')}
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: t('List'), icon: <List className="h-4 w-4" aria-hidden /> },
                { value: 'kanban', label: t('Board'), icon: <Columns3 className="h-4 w-4" aria-hidden /> },
                { value: 'calendar', label: t('Calendar'), icon: <CalendarDays className="h-4 w-4" aria-hidden /> },
              ]}
            />
          </div>
          {view === 'list' && (
            <Button
              variant={completedOnly ? 'primary' : 'secondary'}
              size="sm"
              className="h-9 shrink-0"
              aria-pressed={completedOnly}
              title={completedOnly ? t('Back to open tasks') : t('Show completed tasks')}
              onClick={toggleCompleted}
              icon={<CheckCheck className="h-4 w-4" aria-hidden />}
            >
              {t('Completed')}
            </Button>
          )}
          </div>
        }
      />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="space-y-2" aria-busy>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : view === 'calendar' ? (
        <CalendarView tasks={tasks} month={month} onMonthChange={setMonth} />
      ) : !tasks.length ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title={completedOnly && activeFilterCount(params) === 1 ? t('No completed tasks yet') : filtered ? t('No tasks match these filters') : t('No tasks yet')}
          body={completedOnly && activeFilterCount(params) === 1 ? t('Tasks you finish will show up here.') : filtered ? t('Try clearing a filter or searching for something else.') : t('Capture your first task by voice or with the form.')}
          action={
            completedOnly && activeFilterCount(params) === 1 ? (
              <Button variant="secondary" onClick={toggleCompleted}>
                {t('Back to open tasks')}</Button>
            ) : filtered ? (
              <Button variant="secondary" onClick={() => setParams(kind ? new URLSearchParams({ kind }) : new URLSearchParams(), { replace: true })}>
                {t('Clear filters')}</Button>
            ) : (
              <div className="flex gap-2">
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate(`/app/tasks/new?kind=${kind}`)}>
                  {t('New task')}</Button>
                <Button variant="secondary" icon={<Mic className="h-4 w-4" />} onClick={() => navigate('/app/capture')}>
                  {t('Speak a task')}</Button>
              </div>
            )
          }
        />
      ) : view === 'kanban' ? (
        <KanbanBoard tasks={tasks} />
      ) : (
        <TaskListView tasks={tasks} grouping={query.sort === 'dueAt' ? 'due' : query.sort === '-createdAt' ? 'created' : 'none'} />
      )}
    </div>
  )
}
