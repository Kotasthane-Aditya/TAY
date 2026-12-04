import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Hash, Info, User, Users } from 'lucide-react'
import { subDays } from 'date-fns'
import type { Priority } from '@/types/models'
import type { CreateTaskRequest } from '@/api/contracts'
import { dashboardApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, Checkbox, Input, PageHeader, Segmented, Select, Textarea } from '@/components/ui/primitives'
import { fromLocalInput, toLocalInput } from '@/lib/format'
import type { AssignFill } from '@/lib/assignVoice'
import { usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { taskCommands } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { PeoplePicker } from './components/PeoplePicker'
import { TaskVoiceBox } from './TaskVoiceBox'
import { errorFields, errorMessage } from './shared'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'

const NUMBER_RE = /^[A-Z]{2,5}-\d{1,6}$/

type Mode = 'shared' | 'separate'

export default function AssignTaskPage() {
  const { t } = useT()
  const navigate = useNavigate()
  // Where the person lands after assigning (or cancelling): the Task manager needs task.view_all, so people who may only assign
  // go to their own Tasks page, whose Organizational list shows the tasks they created for others.
  const canViewAll = usePermission('task.view_all')
  const tasksHome = canViewAll ? '/admin/tasks' : '/app/tasks?kind=organizational'
  const { categories, teams, load } = useLookupStore()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [numberOverride, setNumberOverride] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [due, setDue] = useState('')
  const [reminder, setReminder] = useState('')
  const [tags, setTags] = useState('')
  const [followUp, setFollowUp] = useState(false)
  const [fuDays, setFuDays] = useState('1')
  const [fuNote, setFuNote] = useState('')
  const [mode, setMode] = useState<Mode>('shared')
  const [assignees, setAssignees] = useState<string[]>([])
  const [teamId, setTeamId] = useState<string>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [workload, setWorkload] = useState<Record<string, number>>()
  // 'voice' once the form was filled from dictated words, so the task shows the microphone like voice-captured tasks.
  const [source, setSource] = useState<'form' | 'voice'>('form')

  useEffect(() => {
    void load()
    dashboardApi
      .admin()
      .then((d) => setWorkload(Object.fromEntries(d.workload.map((w) => [w.userId, w.open + w.overdue]))))
      .catch(() => setWorkload(undefined))
  }, [load])

  const activeCats = categories.filter((c) => c.active)
  const cat = categories.find((c) => c.id === categoryId)
  const preview = cat ? `${cat.prefix}-${String(cat.nextSequence).padStart(4, '0')}` : undefined

  // The team id is only kept while the selection still contains the whole team.
  const effectiveTeamId = useMemo(() => {
    const team = teams.find((x) => x.id === teamId)
    return team && team.memberIds.every((id) => assignees.includes(id)) ? team.id : undefined
  }, [teams, teamId, assignees])

  const set = (k: string) => setErrors((e) => (e[k] ? { ...e, [k]: '' } : e))

  /** The voice box understood a sentence: put what it found into the form (the user reviews it and presses Assign). */
  function applyFill(f: AssignFill) {
    if (f.title) setTitle(f.title)
    if (f.description) setDescription(f.description)
    if (f.categoryId) setCategoryId(f.categoryId)
    if (f.priority) setPriority(f.priority)
    if (f.dueAt) setDue(toLocalInput(f.dueAt))
    if (f.tags.length) setTags(f.tags.join(', '))
    if (f.followUpDays !== undefined) {
      setFollowUp(true)
      setFuDays(String(f.followUpDays))
      if (f.followUpNote) setFuNote(f.followUpNote)
    }
    if (f.assigneeIds.length) {
      setAssignees(f.assigneeIds)
      setTeamId(f.teamId)
    }
    if (f.viaVoice) setSource('voice')
    setErrors((e) => ({ ...e, title: '', assigneeIds: '', dueAt: '', categoryId: '' }))
  }

  function validate() {
    const e: Record<string, string> = {}
    if (!title.trim()) e.title = t('Title is required')
    if (!assignees.length) e.assigneeIds = t('Pick at least one person')
    if (mode === 'shared' && numberOverride && !NUMBER_RE.test(numberOverride)) e.numberOverride = t('Use the format PREFIX-1234 (2–5 capital letters, a dash, 1–6 digits)')
    const dueIso = fromLocalInput(due)
    if (due && dueIso && new Date(dueIso) < new Date()) e.dueAt = t('Deadline is in the past')
    if (reminder && due && new Date(reminder) > new Date(due)) e.reminderAt = t('Reminder should be before the deadline')
    if (followUp) {
      if (!due) e.followUp = t('Set a deadline to schedule a follow-up')
      const d = Number(fuDays)
      if (!Number.isFinite(d) || d < 0 || d > 60) e.followUp = t('Enter 0–60 days')
    }
    setErrors(e)
    return Object.keys(e).filter((k) => e[k]).length === 0
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    if (!validate()) return
    const dueAt = fromLocalInput(due)
    const base: Omit<CreateTaskRequest, 'clientId' | 'assigneeIds'> = {
      title: title.trim(),
      description: description.trim() || undefined,
      categoryId: categoryId || undefined,
      priority,
      dueAt,
      reminderAt: fromLocalInput(reminder),
      tags: tags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      source,
      followUp:
        followUp && dueAt
          ? {
              note: fuNote.trim() || `Follow up on "${title.trim()}"`,
              dueAt: subDays(new Date(dueAt), Number(fuDays)).toISOString(),
              urgency: priority,
              aiGenerated: false,
            }
          : undefined,
    }
    setBusy(true)
    const numbers: string[] = []
    let queued = 0
    try {
      if (mode === 'shared') {
        const r = await taskCommands.create({ ...base, assigneeIds: assignees, teamId: effectiveTeamId, numberOverride: numberOverride || undefined })
        if (r.queued) queued++
        else if (r.data.number) numbers.push(r.data.number)
      } else {
        for (const id of assignees) {
          const r = await taskCommands.create({ ...base, assigneeIds: [id] })
          if (r.queued) queued++
          else if (r.data.number) numbers.push(r.data.number)
        }
      }
      const count = mode === 'shared' ? 1 : assignees.length
      toast({
        kind: 'success',
        title: t('{count, plural, one {# task assigned} other {# tasks assigned}}', { count }),
        body: [numbers.length ? numbers.join(', ') : '', queued ? t('{count} queued to sync when you are back online', { count: queued }) : ''].filter(Boolean).join(' · ') || undefined,
      })
      navigate(tasksHome)
    } catch (e) {
      const f = errorFields(e)
      setErrors(f)
      toast({ kind: 'error', title: numbers.length ? t('Created {numbers} before an error', { numbers: numbers.join(', ') }) : t('Could not assign task'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader title={t('Assign tasks')} subtitle={t('Create a task and assign it to one or more people or a whole team')} breadcrumb={t('Task manager / Assign')} />
      <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-5">
        <div className="flex flex-col gap-6 lg:col-span-3">
          <TaskVoiceBox onFill={applyFill} />
          <Card>
            <CardHeader title={t('Task details')} />
            <div className="flex flex-col gap-4 p-5">
              <Input
                label={t('Title')}
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  set('title')
                }}
                error={errors.title}
                placeholder={t('e.g. Submit quarterly compliance checklist')}
                maxLength={200}
              />
              <Textarea label={t('Description')} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('Context, links, acceptance criteria…')} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Select
                    label={t('Category')}
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    placeholder={t('No category')}
                    options={activeCats.map((c) => ({ value: c.id, label: `${c.name} (${c.prefix})` }))}
                    error={errors.categoryId}
                  />
                  {preview && (
                    <p className="flex items-center gap-1 text-xs text-muted">
                      <Hash className="h-3.5 w-3.5" aria-hidden />
                      {mode === 'shared' && numberOverride ? (
                        <>{rich(t('Will be numbered {number} (manual)'), { number: <strong className="font-mono text-fg">{numberOverride}</strong> })}</>
                      ) : (
                        <>
                          {mode === 'separate' && assignees.length > 1
                            ? rich(t('Will be numbered {number} onwards'), { number: <strong className="font-mono text-fg">{preview}</strong> })
                            : rich(t('Will be numbered {number}'), { number: <strong className="font-mono text-fg">{preview}</strong> })}
                        </>
                      )}
                    </p>
                  )}
                </div>
                {mode === 'shared' ? (
                  <Input
                    label={t('Manual number (optional)')}
                    value={numberOverride}
                    onChange={(e) => {
                      setNumberOverride(e.target.value.toUpperCase().replace(/\s/g, ''))
                      set('numberOverride')
                    }}
                    placeholder={preview ?? t('e.g. HR-0420')}
                    error={errors.numberOverride}
                    hint={t('Overrides the automatic number. Format PREFIX-1234.')}
                    className="font-mono"
                  />
                ) : (
                  <div className="flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-muted">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    {t('Manual numbers are only available for a single shared task. Each separate task gets the next automatic number.')}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-fg">{t('Priority')}</span>
                <Segmented
                  label={t('Priority')}
                  value={priority}
                  onChange={setPriority}
                  options={[
                    { value: 'high', label: t('High') },
                    { value: 'medium', label: t('Medium') },
                    { value: 'low', label: t('Low') },
                  ]}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label={t('Deadline')}
                  type="datetime-local"
                  value={due}
                  onChange={(e) => {
                    setDue(e.target.value)
                    set('dueAt')
                  }}
                  error={errors.dueAt}
                />
                <Input
                  label={t('Reminder')}
                  type="datetime-local"
                  value={reminder}
                  onChange={(e) => {
                    setReminder(e.target.value)
                    set('reminderAt')
                  }}
                  error={errors.reminderAt}
                  hint={t('Assignees get a reminder notification at this time.')}
                />
              </div>
              <Input label={t('Tags')} value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('compliance, q4, audit')} hint={t('Separate tags with commas.')} />
              {tags.trim() && (
                <div className="-mt-2 flex flex-wrap gap-1.5">
                  {tags
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((tag) => (
                      <Badge key={tag}>#{tag}</Badge>
                    ))}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title={t('Follow-up')} subtitle={t('Automatically remind the owner to check in before the deadline')} />
            <div className="flex flex-col gap-4 p-5">
              <Checkbox label={t('Schedule follow-up')} checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} description={t('Creates a follow-up reminder linked to this task.')} />
              {followUp && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <Input label={t('Days before deadline')} type="number" min={0} max={60} value={fuDays} onChange={(e) => setFuDays(e.target.value)} error={errors.followUp} />
                  <Input label={t('Follow-up note')} value={fuNote} onChange={(e) => setFuNote(e.target.value)} placeholder={t('Check progress with assignee')} wrapperClassName="sm:col-span-2" />
                </div>
              )}
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader title={t('Assign to')} subtitle={t('Pick people or add a whole team')} />
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-fg">{t('Assignment mode')}</span>
                <Segmented
                  label={t('Assignment mode')}
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'shared', label: t('One shared task'), icon: <Users className="h-4 w-4" /> },
                    { value: 'separate', label: t('Separate task per person'), icon: <User className="h-4 w-4" /> },
                  ]}
                />
                <p className="text-xs text-subtle">
                  {mode === 'shared' ? t('Everyone selected works on the same task and sees the same status.') : assignees.length ? t('Creates {count, plural, one {# independent task} other {# independent tasks}}, one per person.', { count: assignees.length }) : t('Creates one independent task, one per person.')}
                </p>
              </div>
              <PeoplePicker
                selected={assignees}
                onChange={(v) => {
                  setAssignees(v)
                  set('assigneeIds')
                }}
                workload={workload}
                showTeams
                onTeam={setTeamId}
                label={t('Assignees')}
              />
              {errors.assigneeIds && (
                <p className="text-xs text-danger" role="alert">
                  {errors.assigneeIds}
                </p>
              )}
              {effectiveTeamId && <p className="text-xs text-muted">{t('Linked to team {name}.', { name: teams.find((x) => x.id === effectiveTeamId)?.name })}</p>}
            </div>
          </Card>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => navigate(tasksHome)}>
              {t('Cancel')}</Button>
            <Button type="submit" loading={busy}>
              {mode === 'separate' && assignees.length > 1 ? t('Create {length} tasks', { length: assignees.length }) : t('Assign task')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}
