import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { format, parse } from 'date-fns'
import { CalendarDays, CalendarOff, Columns3, List, ListChecks, Mic } from 'lucide-react'
import { Button, EmptyState, ErrorState, Input, PageHeader, Segmented, Skeleton } from '@/components/ui/primitives'
import { ReportsToField } from '@/components/ui/ReportsToField'
import { Modal } from '@/components/ui/Modal'
import { authApi } from '@/api/services'
import { activeFilterCount, parseTaskParams, TaskFilters } from '@/components/tasks/TaskFilters'
import { TaskListView } from '@/components/tasks/TaskListView'
import { KanbanBoard } from '@/components/tasks/KanbanBoard'
import { CalendarView } from '@/components/tasks/CalendarView'
import { OfflineBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { useTaskKind } from '@/hooks/useTaskKind'
import { useAuthStore, usePermission } from '@/store/authStore'
import { fetchTasks, useTaskStore } from '@/store/taskStore'
import { toast, useUiStore } from '@/store/uiStore'
import { useT } from '@/i18n'

type View = 'list' | 'kanban' | 'calendar'
const VIEWS: View[] = ['list', 'kanban', 'calendar']

export default function TasksPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const storedView = useUiStore((s) => s.taskView)
  const setTaskView = useUiStore((s) => s.setTaskView)
  const setTaskKind = useUiStore((s) => s.setTaskKind)
  const revision = useTaskStore((s) => s.revision)
  const kind = useTaskKind(params)
  useEffect(() => {
    setTaskKind(kind)
  }, [kind, setTaskKind])
  const canViewAll = usePermission('task.view_all')
  const dismissKey = user ? `tay.rolePromptDismissed:${user.id}` : ''
  const [promptDismissed, setPromptDismissed] = useState(() => (dismissKey ? sessionStorage.getItem(dismissKey) === '1' : false))
  const [showCalendar, setShowCalendar] = useState(true)
  const [jobRole, setJobRole] = useState('')
  const [reportsTo, setReportsTo] = useState('')
  const [roleSaving, setRoleSaving] = useState(false)
  const [roleErr, setRoleErr] = useState<string>()
  const showRolePrompt = !!user && !user.jobRole && !user.reportsTo && !promptDismissed

  function dismissRolePrompt() {
    if (dismissKey) sessionStorage.setItem(dismissKey, '1')
    setPromptDismissed(true)
  }

  async function saveRole(e: React.FormEvent) {
    e.preventDefault()
    if (!jobRole.trim() || !reportsTo.trim()) {
      setRoleErr(t('Please enter both your role and who you report to.'))
      return
    }
    setRoleSaving(true)
    setRoleErr(undefined)
    try {
      const updated = await authApi.updateProfile({ jobRole: jobRole.trim(), reportsTo: reportsTo.trim() })
      useAuthStore.getState().setUser(updated, useAuthStore.getState().organization)
      toast({ kind: 'success', title: t('Role & reporting saved') })
      dismissRolePrompt()
    } catch (err) {
      setRoleErr((err as Error).message)
    } finally {
      setRoleSaving(false)
    }
  }

  const urlView = params.get('view') as View | null
  const view: View = urlView && VIEWS.includes(urlView) ? urlView : storedView

  const monthParam = params.get('month')
  const month = useMemo(() => {
    const d = monthParam ? parse(monthParam, 'yyyy-MM', new Date()) : new Date()
    return isNaN(d.getTime()) ? new Date() : d
  }, [monthParam])

  const query = useMemo(() => {
    return parseTaskParams(params, { kind, canViewAll })
  }, [params, kind, canViewAll])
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
          <div className="flex items-center gap-2 overflow-x-auto">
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
            {view === 'calendar' && (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="h-9 w-9 shrink-0"
                title={showCalendar ? t('Hide calendar') : t('Show calendar')}
                aria-label={showCalendar ? t('Hide calendar') : t('Show calendar')}
                onClick={() => setShowCalendar((v) => !v)}
              >
                {showCalendar ? <CalendarDays className="h-4 w-4 text-brand" aria-hidden /> : <CalendarOff className="h-4 w-4 text-muted" aria-hidden />}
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
        <CalendarView tasks={tasks} month={month} onMonthChange={setMonth} showCalendar={showCalendar} />
      ) : !tasks.length ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title={filtered ? t('No tasks match these filters') : t('No tasks yet')}
          body={filtered ? t('Try clearing a filter or searching for something else.') : t('Capture your first task by voice or with the form.')}
          action={
            filtered ? (
              <Button variant="secondary" onClick={() => setParams(kind ? new URLSearchParams({ kind }) : new URLSearchParams(), { replace: true })}>
                {t('Clear filters')}</Button>
            ) : (
              <Button variant="secondary" icon={<Mic className="h-4 w-4" />} onClick={() => navigate('/app/capture')}>
                {t('Speak a task')}</Button>
            )
          }
        />
      ) : view === 'kanban' ? (
        <KanbanBoard tasks={tasks} />
      ) : (
        <TaskListView tasks={tasks} />
      )}

      <Modal open={showRolePrompt} onClose={dismissRolePrompt} title={t('Your role & reporting')} size="md">
        <form onSubmit={(e) => void saveRole(e)} className="space-y-4">
          <p className="text-sm text-muted">
            {t('Tell us your position in the company and who you report to. You can update this anytime in Settings.')}
          </p>
          <Input
            label={t('Your role / position')}
            required
            value={jobRole}
            onChange={(e) => {
              setJobRole(e.target.value)
              setRoleErr(undefined)
            }}
            placeholder={t('e.g. Junior Developer')}
            maxLength={120}
          />
          <ReportsToField
            label={t('Reports to')}
            required
            value={reportsTo}
            onChange={(v) => {
              setReportsTo(v)
              setRoleErr(undefined)
            }}
            placeholder={t('Select or type roles (e.g. Senior Developer)')}
            maxLength={500}
          />
          {roleErr && <p className="text-sm text-danger">{roleErr}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={dismissRolePrompt} disabled={roleSaving}>
              {t('Skip for now')}
            </Button>
            <Button type="submit" loading={roleSaving}>
              {t('Save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
