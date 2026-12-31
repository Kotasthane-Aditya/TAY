import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AlertCircle, AlertTriangle, Mic, Paperclip, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi, taskApi, uploadApi } from '@/api/services'
import { AssigneePicker } from '@/components/tasks/AssigneePicker'
import { AudienceControl } from '@/components/tasks/AudienceControl'
import { PRIORITY_OPTIONS } from '@/components/intake/CandidateCard'
import { SmartCaptureBox, type SmartFill } from '@/components/intake/SmartCaptureBox'
import { fmtPolishDue, fmtPriority, PolishSuggestion, type PolishField, type PolishRow } from '@/components/intake/PolishSuggestion'
import { TagInput } from '@/components/tasks/TagInput'
import { Button, Card, ErrorState, Input, PageHeader, PageLoader, Segmented, Select, Switch, Textarea } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { useAudience } from '@/hooks/useAudience'
import { cn, fmtBytes, fmtDate, fromLocalInput, toLocalInput } from '@/lib/format'
import { hasDirectReports, useAuthStore, usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'
import { fetchTaskDetail, taskCommands } from '@/store/taskStore'
import { toast, useUiStore } from '@/store/uiStore'
import { isTaskKind, resolveTaskKind, TASK_KIND_LABEL, TASK_KINDS, type TaskKind } from '@/lib/taskKind'
import type { Priority, Task } from '@/types/models'
import { useT } from '@/i18n'

interface FileRef {
  id: string
  name: string
  size: number
  /** Already attached to the task on the server (edit mode). */
  existing?: boolean
}

interface FormState {
  title: string
  description: string
  categoryId: string
  priority: Priority
  dueAt: string
  reminderAt: string
  tags: string[]
  files: FileRef[]
  followUpEnabled: boolean
  followUpNote: string
  followUpDueAt: string
  followUpUrgency: Priority
  assigneeIds: string[]
  /** Individual accounts only: which list the task belongs to. */
  kind: TaskKind
  numberOverride: string
  changeReason: string
}

const PRIORITIES: Priority[] = ['high', 'medium', 'low']

function emptyForm(params: URLSearchParams, userId?: string, defaultKind?: TaskKind): FormState {
  const p = params.get('priority') as Priority | null
  const k = params.get('kind')
  const due = params.get('dueAt') ?? ''
  return {
    title: params.get('title') ?? '',
    description: '',
    categoryId: params.get('categoryId') ?? '',
    priority: p && PRIORITIES.includes(p) ? p : 'medium',
    dueAt: due ? toLocalInput(due) : '',
    reminderAt: '',
    tags: [],
    files: [],
    followUpEnabled: false,
    followUpNote: '',
    followUpDueAt: '',
    followUpUrgency: 'medium',
    assigneeIds: userId ? [userId] : [],
    kind: isTaskKind(k) ? k : defaultKind ?? 'individual',
    numberOverride: '',
    changeReason: '',
  }
}

function fromTask(t: Task): FormState {
  const fu = t.followUp && t.followUp.status !== 'done' ? t.followUp : undefined
  return {
    title: t.title,
    description: t.description ?? '',
    categoryId: t.categoryId ?? '',
    priority: t.priority,
    dueAt: toLocalInput(t.dueAt),
    reminderAt: toLocalInput(t.reminderAt),
    tags: [...t.tags],
    files: t.attachments.filter((a) => a.kind === 'attachment').map((a) => ({ id: a.id, name: a.name, size: a.size, existing: true })),
    followUpEnabled: !!fu,
    followUpNote: fu?.note ?? '',
    followUpDueAt: toLocalInput(fu?.dueAt),
    followUpUrgency: fu?.urgency ?? 'medium',
    assigneeIds: [...t.assigneeIds],
    kind: t.kind ?? 'individual',
    numberOverride: '',
    changeReason: '',
  }
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

/** Form fields each AI suggestion row writes to. */
const POLISH_KEYS: Record<PolishField, (keyof FormState)[]> = {
  title: ['title'],
  description: ['description'],
  categoryId: ['categoryId'],
  priority: ['priority'],
  tags: ['tags'],
  dueAt: ['dueAt'],
  followUp: ['followUpEnabled', 'followUpNote', 'followUpDueAt', 'followUpUrgency'],
}

function polishPatch(s: C.PolishTaskResponse, field: PolishField, base: FormState): Partial<FormState> {
  switch (field) {
    case 'title':
      return { title: s.title }
    case 'description':
      return { description: s.description ?? '' }
    case 'categoryId':
      return { categoryId: s.categoryId ?? '' }
    case 'priority':
      return { priority: s.priority }
    case 'tags':
      return { tags: Array.from(new Set([...base.tags, ...s.tags])) }
    case 'dueAt':
      return { dueAt: toLocalInput(s.dueAt) }
    case 'followUp':
      return s.followUp ? { followUpEnabled: true, followUpNote: s.followUp.note, followUpDueAt: toLocalInput(s.followUp.dueAt), followUpUrgency: s.followUp.urgency } : {}
  }
}

interface PolishState {
  suggestion: C.PolishTaskResponse
  /** Form as it was when the suggestion arrived: rows are diffed against it and Undo restores it. */
  base: FormState
  applied: PolishField[]
}

export default function TaskFormPage() {
  const { t } = useT()
  const { id } = useParams()
  const editing = !!id
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const people = useLookupStore((s) => s.people)
  useEffect(() => {
    void useLookupStore.getState().load(true)
  }, [])
  const canAssign = usePermission('task.assign') || hasDirectReports(user, people)
  const showAssign = canAssign && user?.accountType === 'business'
  // Individual accounts have no one to assign to: they choose Individual / Organizational instead (business accounts derive it).
  const showKind = !!user && user.accountType !== 'business'
  const lastKind = useUiStore((s) => s.taskKind)
  const resolvedKind = resolveTaskKind({ kind: params.get('kind'), scope: params.get('scope'), stored: lastKind, isBusiness: user?.accountType === 'business' })
  const online = useSyncStore((s) => s.online)
  const categories = useLookupStore((s) => s.categories)
  const teams = useLookupStore((s) => s.teams)

  const detail = useAsync(() => (id ? fetchTaskDetail(id) : Promise.resolve(null)), [id])
  const task = detail.data?.task

  const [form, setForm] = useState<FormState>(() => emptyForm(params, user?.id, resolvedKind))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState<false | 'save' | 'another'>(false)
  const [uploading, setUploading] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const [polish, setPolish] = useState<PolishState>()
  const [polishing, setPolishing] = useState(false)
  /** Fields the smart-capture box just filled: outlined until the person edits them. */
  const [filled, setFilled] = useState<string[]>([])
  /** What was said to fill the form: it may name the audience the cleaned title leaves out ("with the backend team"). */
  const [saidText, setSaidText] = useState<string>()

  useEffect(() => {
    void useLookupStore.getState().load()
  }, [])

  // (Re)initialise from the server copy — also after "Reload latest".
  useEffect(() => {
    if (task) {
      setForm(fromTask(task))
      setErrors({})
    }
  }, [task?.id, task?.version]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (key === 'title') setSaidText(undefined)
    if (errors[key]) setErrors(({ [key]: _omit, ...rest }) => rest)
    setFilled((xs) => (xs.includes(key) ? xs.filter((x) => x !== key) : xs))
  }

  /** One task from the smart-capture box fills the form (nothing is saved); the person reviews it and presses Save. */
  const applyFill = ({ fill, sourceText }: SmartFill) => {
    setSaidText(sourceText)
    setForm((f) => ({
      ...f,
      title: fill.title ?? f.title,
      description: fill.description ?? f.description,
      dueAt: fill.dueAt ? toLocalInput(fill.dueAt) : f.dueAt,
      categoryId: fill.categoryId ?? f.categoryId,
      priority: fill.priority ?? f.priority,
      tags: fill.tags ? Array.from(new Set([...f.tags, ...fill.tags])) : f.tags,
    }))
    setErrors({})
    setFilled(['title', 'description', 'dueAt', 'categoryId', 'priority', 'tags'].filter((k) => (k === 'dueAt' ? fill.dueAt : fill[k as keyof typeof fill])))
  }
  const aiRing = (key: keyof FormState) => (filled.includes(key) ? 'border-brand ring-2 ring-brand-soft' : undefined)

  // Organizational tasks: only me / only others / me and others, with the people picked by the AI from those under this person.
  const showAudience = showAssign && form.kind === 'organizational'
  const audience = useAudience({
    auto: showAudience && !editing,
    online,
    meId: user?.id ?? '',
    language: user?.language,
    title: form.title,
    description: form.description,
    sourceText: saidText,
    value: form.assigneeIds,
    onChange: (ids) => set('assigneeIds', ids),
  })

  const category = categories.find((c) => c.id === form.categoryId)
  const numberPreview = category ? `${category.prefix}-${String(category.nextSequence).padStart(4, '0')}` : ''
  const categoryOptions = categories.filter((c) => c.active || c.id === form.categoryId).map((c) => ({ value: c.id, label: `${c.name} (${c.prefix})` }))

  const reminderAfterDue = !!form.reminderAt && !!form.dueAt && new Date(form.reminderAt) >= new Date(form.dueAt)
  const followUpAfterDue = form.followUpEnabled && !!form.followUpDueAt && !!form.dueAt && new Date(form.followUpDueAt) >= new Date(form.dueAt)
  const dueChanged = editing && !!task && form.dueAt !== toLocalInput(task.dueAt)
  const assignedToOthers = !!task && task.assigneeIds.some((a) => a !== user?.id)
  const needsReason = dueChanged && assignedToOthers

  const patch = useMemo((): Omit<C.UpdateTaskRequest, 'version'> => {
    if (!task) return {}
    const p: Omit<C.UpdateTaskRequest, 'version'> = {}
    if (form.title.trim() !== task.title) p.title = form.title.trim()
    if (form.description !== (task.description ?? '')) p.description = form.description
    if (form.categoryId !== (task.categoryId ?? '')) p.categoryId = form.categoryId || null
    if (form.priority !== task.priority) p.priority = form.priority
    if (!sameSet(form.tags, task.tags)) p.tags = form.tags
    if (form.dueAt !== toLocalInput(task.dueAt)) p.dueAt = fromLocalInput(form.dueAt) ?? null
    if (form.reminderAt !== toLocalInput(task.reminderAt)) p.reminderAt = fromLocalInput(form.reminderAt) ?? null
    if (showAssign && !sameSet(form.assigneeIds, task.assigneeIds)) p.assigneeIds = form.assigneeIds
    if (showKind && form.kind !== (task.kind ?? 'individual')) p.kind = form.kind
    if (p.dueAt !== undefined && needsReason) p.changeReason = form.changeReason.trim()
    return p
  }, [form, task, showAssign, showKind, needsReason])

  const followUpChanged = useMemo(() => {
    if (!task) return false
    const before = fromTask(task)
    return (
      before.followUpEnabled !== form.followUpEnabled ||
      (form.followUpEnabled && (before.followUpNote !== form.followUpNote || before.followUpDueAt !== form.followUpDueAt || before.followUpUrgency !== form.followUpUrgency))
    )
  }, [form, task])
  const newFiles = form.files.filter((f) => !f.existing)

  const validate = () => {
    const e: Record<string, string> = {}
    if (!form.title.trim()) e.title = t('Give the task a title')
    if (form.followUpEnabled && !form.followUpDueAt) e.followUpDueAt = t('Pick when to follow up')
    if (needsReason && !form.changeReason.trim()) e.changeReason = t('Explain why the deadline is changing — assignees will see this')
    if (showAudience && audience.incomplete) e.assigneeIds = t('Choose at least one person')
    setErrors(e)
    if (e.title) titleRef.current?.focus()
    else if (Object.keys(e).length) document.querySelector<HTMLElement>(`[data-field="${Object.keys(e)[0]}"]`)?.focus()
    return !Object.keys(e).length
  }

  const handleError = (err: unknown) => {
    if (err instanceof ApiError) {
      if (err.code === 'VERSION_CONFLICT') {
        setConflict(true)
        setFormError(undefined)
        return
      }
      if (err.fields) setErrors((prev) => ({ ...prev, ...err.fields }))
      setFormError(err.message)
    } else setFormError((err as Error).message || t('Something went wrong'))
  }

  const onUpload = async (files: FileList | null) => {
    if (!files?.length) return
    for (const file of Array.from(files)) {
      setUploading((n) => n + 1)
      try {
        const r = await uploadApi.upload(file)
        setForm((f) => ({ ...f, files: [...f.files, { id: r.id, name: r.name, size: r.size }] }))
      } catch (e) {
        toast({ kind: 'error', title: t('Couldn’t upload {name}', { name: file.name }), body: (e as Error).message })
      } finally {
        setUploading((n) => n - 1)
      }
    }
    if (fileInput.current) fileInput.current.value = ''
  }

  // ---------- Improve with AI ----------
  const improve = async () => {
    if (!user || !form.title.trim()) return
    setPolishing(true)
    try {
      const suggestion = await aiApi.polishTask({
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        language: user.language || 'en-IN',
        timezone: user.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
        referenceTime: new Date().toISOString(),
      })
      setPolish({ suggestion, base: form, applied: [] })
    } catch (e) {
      const err = e as ApiError
      toast({
        kind: 'error',
        title: t('Couldn’t improve this task'),
        body: err.code === 'AI_UNAVAILABLE' ? t('The AI service is unavailable right now. Your text is unchanged.') : err.code === 'OFFLINE' ? t('You’re offline — try again once you’re connected.') : err.message,
      })
    } finally {
      setPolishing(false)
    }
  }

  const polishRows = useMemo((): PolishRow[] => {
    if (!polish) return []
    const { suggestion: s, base } = polish
    const rows: PolishRow[] = []
    const none = <span className="italic">{t('None')}</span>
    if (s.title && s.title !== base.title.trim()) rows.push({ field: 'title', label: t('Title'), current: base.title || none, suggested: s.title })
    if (s.description && s.description !== base.description.trim()) rows.push({ field: 'description', label: t('Description'), current: base.description || none, suggested: <span className="whitespace-pre-line">{s.description}</span> })
    const cat = categories.find((c) => c.id === s.categoryId)
    if (cat && cat.id !== base.categoryId) rows.push({ field: 'categoryId', label: t('Category'), current: categories.find((c) => c.id === base.categoryId)?.name ?? none, suggested: cat.name })
    if (s.priority !== base.priority) rows.push({ field: 'priority', label: t('Priority'), current: fmtPriority(base.priority), suggested: fmtPriority(s.priority) })
    if (s.tags.some((tag) => !base.tags.includes(tag))) rows.push({ field: 'tags', label: t('Tags'), current: base.tags.length ? base.tags.join(', ') : none, suggested: Array.from(new Set([...base.tags, ...s.tags])).join(', ') })
    if (s.dueAt && toLocalInput(s.dueAt) !== base.dueAt) rows.push({ field: 'dueAt', label: t('Due date'), current: base.dueAt ? fmtDate(fromLocalInput(base.dueAt), true) : none, suggested: fmtPolishDue(s) })
    if (s.followUp && (!base.followUpEnabled || base.followUpNote !== s.followUp.note)) {
      rows.push({ field: 'followUp', label: t('Follow-up'), current: base.followUpEnabled ? base.followUpNote || t('Follow up') : none, suggested: `${s.followUp.note} · ${fmtDate(s.followUp.dueAt, true)}` })
    }
    return rows
  }, [polish, categories, t])

  const applyPolish = (fields: PolishField[]) => {
    if (!polish) return
    const patch = Object.assign({}, ...fields.map((f) => polishPatch(polish.suggestion, f, polish.base))) as Partial<FormState>
    setForm((f) => ({ ...f, ...patch }))
    setErrors({})
    setPolish({ ...polish, applied: Array.from(new Set([...polish.applied, ...fields])) })
  }

  const undoPolish = () => {
    if (!polish) return
    const keys = polish.applied.flatMap((f) => POLISH_KEYS[f])
    const restore = Object.fromEntries(keys.map((k) => [k, polish.base[k]])) as Partial<FormState>
    setForm((f) => ({ ...f, ...restore }))
    setPolish({ ...polish, applied: [] })
    toast({ kind: 'info', title: t('AI changes undone') })
  }

  const followUpBody = () =>
    form.followUpEnabled && form.followUpDueAt ? { note: form.followUpNote.trim() || t('Follow up'), dueAt: fromLocalInput(form.followUpDueAt)!, urgency: form.followUpUrgency } : undefined

  const create = async (another: boolean) => {
    const fu = followUpBody()
    const res = await taskCommands.create({
      title: form.title.trim(),
      description: form.description.trim() || undefined,
      categoryId: form.categoryId || undefined,
      numberOverride: showAssign && form.categoryId && form.numberOverride.trim() ? form.numberOverride.trim() : undefined,
      tags: form.tags,
      priority: form.priority,
      dueAt: fromLocalInput(form.dueAt),
      reminderAt: fromLocalInput(form.reminderAt),
      assigneeIds: showAssign && form.assigneeIds.length ? form.assigneeIds : undefined,
      kind: form.kind,
      source: 'form',
      followUp: fu ? { ...fu, aiGenerated: false } : undefined,
      attachmentIds: newFiles.length ? newFiles.map((f) => f.id) : undefined,
    })
    toast(res.queued ? { kind: 'warning', title: t('Saved offline'), body: t('The task will sync when you’re back online.') } : { kind: 'success', title: t('Task created'), body: res.data.number ? `${res.data.number} · ${res.data.title}` : res.data.title })
    if (another) {
      setForm({ ...emptyForm(new URLSearchParams(), user?.id, form.kind), categoryId: form.categoryId, assigneeIds: form.assigneeIds })
      setErrors({})
      setSaidText(undefined)
      audience.reset()
      titleRef.current?.focus()
      return
    }
    navigate(res.data.id.startsWith('local_') ? '/app/tasks' : `/app/tasks/${res.data.id}`)
  }

  const update = async () => {
    if (!task) return
    const hasPatch = Object.keys(patch).length > 0
    let current = task
    let queued = false
    if (hasPatch) {
      const res = await taskCommands.update(task, patch)
      current = res.data
      queued = res.queued
    }
    const extrasSkipped: string[] = []
    if (followUpChanged) {
      if (online && !task.id.startsWith('local_')) {
        const fu = followUpBody()
        if (fu) await taskApi.setFollowUp(task.id, fu)
        else if (task.followUp && task.followUp.status !== 'done') await taskApi.updateFollowUp(task.id, { status: 'done' })
      } else extrasSkipped.push('follow-up')
    }
    if (newFiles.length) {
      if (online && !task.id.startsWith('local_')) await taskApi.attach(task.id, newFiles.map((f) => f.id))
      else extrasSkipped.push('attachments')
    }
    if (!hasPatch && !followUpChanged && !newFiles.length) {
      toast({ kind: 'info', title: t('No changes to save') })
    } else {
      toast(
        queued
          ? { kind: 'warning', title: t('Saved offline'), body: t('Your changes will sync when you’re back online.') }
          : { kind: 'success', title: t('Task updated') },
      )
      if (extrasSkipped.length) toast({ kind: 'warning', title: extrasSkipped.length === 2 ? t('Couldn’t update follow-up and attachments offline') : extrasSkipped[0] === 'follow-up' ? t('Couldn’t update follow-up offline') : t('Couldn’t update attachments offline'), body: t('Edit them again once you’re online.') })
    }
    navigate(current.id.startsWith('local_') ? '/app/tasks' : `/app/tasks/${current.id}`)
  }

  const submit = async (e: FormEvent | null, another = false) => {
    e?.preventDefault()
    setFormError(undefined)
    setSaving(another ? 'another' : 'save')
    try {
      // Saved before the AI finished: show who it picked first, because these people are notified.
      if (await audience.settle()) {
        setFormError(t('Check who this task is for, then save it.'))
        return
      }
      if (!validate()) return
      if (editing) await update()
      else await create(another)
    } catch (err) {
      handleError(err)
    } finally {
      setSaving(false)
    }
  }

  const reloadLatest = async () => {
    setConflict(false)
    await detail.reload()
  }

  // ---------- Loading / error (edit) ----------
  if (editing && detail.loading && !task) return <PageLoader />
  if (editing && detail.error && !task) return <ErrorState error={detail.error} onRetry={() => void detail.reload()} />

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={editing ? t('Edit task') : t('New task')}
        subtitle={editing ? (task?.number ? t('{number} · {title}', { number: task.number, title: task.title }) : task?.title) : t('Fill in the details, or let the assistant do it for you.')}
        breadcrumb={
          <Link to="/app/tasks" className="hover:text-fg">
            {t('Tasks')}</Link>
        }
        actions={
          !editing && (
            <Link to="/app/capture" className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-sm font-medium text-fg hover:bg-surface-3">
              <Mic className="h-4 w-4" aria-hidden />
              {t('Faster: speak it')}
            </Link>
          )
        }
      />

      {conflict && (
        <div role="alert" className="mb-4 flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t('Someone else changed this task while you were editing. Reload the latest version and re-apply your changes.')}
          </p>
          <Button size="sm" variant="secondary" icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={() => void reloadLatest()}>
            {t('Reload latest')}</Button>
        </div>
      )}

      {!editing && <SmartCaptureBox onFill={applyFill} />}

      <form onSubmit={(e) => void submit(e)} noValidate>
        <Card className="flex flex-col gap-5 p-4 sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <Input ref={titleRef} label={t('Title')} required value={form.title} error={errors.title} onChange={(e) => set('title', e.target.value)} placeholder={t('e.g. Send Q3 budget report to finance')} maxLength={200} wrapperClassName="flex-1" className={aiRing('title')} />
            <Button
              type="button"
              variant="secondary"
              className="sm:mt-[26px]"
              icon={<Sparkles className="h-4 w-4 text-brand" aria-hidden />}
              loading={polishing}
              disabled={!form.title.trim() || !online || polishing}
              onClick={() => void improve()}
              title={!online ? t('Needs a connection') : !form.title.trim() ? t('Type a title first') : t('Rewrite this as a clear task and suggest details')}
            >
              {t('Improve with AI')}</Button>
          </div>
          {polish && (
            <PolishSuggestion
              suggestion={polish.suggestion}
              rows={polishRows}
              applied={polish.applied}
              onApply={(f) => applyPolish([f])}
              onApplyAll={() => applyPolish(polishRows.map((r) => r.field))}
              onDismiss={() => setPolish(undefined)}
              onUndo={polish.applied.length ? undoPolish : undefined}
            />
          )}
          <Textarea label={t('Description')} value={form.description} error={errors.description} onChange={(e) => set('description', e.target.value)} rows={3} placeholder={t('Add context, links or acceptance criteria')} className={aiRing('description')} />

          {showKind && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg">{t('Task kind')}</span>
              <div>
                <Segmented<TaskKind> label={t('Task kind')} value={form.kind} onChange={(v) => set('kind', v)} options={TASK_KINDS.map((k) => ({ value: k, label: t(TASK_KIND_LABEL[k]) }))} />
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={t('Category')} value={form.categoryId} error={errors.categoryId} onChange={(e) => set('categoryId', e.target.value)} options={categoryOptions} placeholder={t('None')} className={aiRing('categoryId')} />
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg">{t('Priority')}</span>
              <div>
                <Segmented label={t('Priority')} value={form.priority} onChange={(v) => set('priority', v)} options={PRIORITY_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} />
              </div>
            </div>
          </div>

          {showAssign && form.categoryId && !editing && (
            <Input
              label={t('Task number override')}
              value={form.numberOverride}
              error={errors.numberOverride}
              onChange={(e) => set('numberOverride', e.target.value)}
              placeholder={numberPreview}
              hint={t('Leave blank to use the next number automatically ({numberPreview}).', { numberPreview: numberPreview })}
              wrapperClassName="sm:max-w-xs"
            />
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('Due date & time')} type="datetime-local" value={form.dueAt} error={errors.dueAt} onChange={(e) => set('dueAt', e.target.value)} className={aiRing('dueAt')} />
            <Input
              label={t('Reminder')}
              type="datetime-local"
              value={form.reminderAt}
              error={errors.reminderAt}
              onChange={(e) => set('reminderAt', e.target.value)}
              hint={reminderAfterDue ? undefined : t('Optional')}
              className={reminderAfterDue ? 'border-warning' : undefined}
            />
            {reminderAfterDue && (
              <p className="flex items-center gap-1 text-xs font-medium text-warning sm:col-span-2" role="status">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                {t('The reminder is at or after the due time — you may want it earlier.')}
              </p>
            )}
          </div>

          {needsReason && (
            <Textarea
              data-field="changeReason"
              label={t('Reason for deadline change')}
              required
              rows={2}
              value={form.changeReason}
              error={errors.changeReason}
              onChange={(e) => set('changeReason', e.target.value)}
              hint={t('This task is assigned to other people — they’ll see why the deadline moved.')}
            />
          )}

          <TagInput label={t('Tags')} value={form.tags} onChange={(v) => set('tags', v)} />

          {showAudience && <AudienceControl mode={audience.mode} onMode={audience.chooseMode} info={audience.info} onSuggest={audience.suggest} canSuggest={audience.ready} />}
          {showAssign && !(showAudience && audience.mode === 'me') && (
            <AssigneePicker label={t('Assignees')} value={form.assigneeIds} onChange={showAudience ? audience.choosePeople : (v) => set('assigneeIds', v)} teams={teams} error={errors.assigneeIds} hint={t('Add people individually or a whole team at once.')} />
          )}

          {/* Attachments */}
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg" id="attach-label">
              {t('Attachments')}</span>
            {form.files.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border" aria-labelledby="attach-label">
                {form.files.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <Paperclip className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-fg">{f.name}</span>
                    <span className="text-xs text-subtle">{fmtBytes(f.size)}</span>
                    {!f.existing && (
                      <button
                        type="button"
                        onClick={() => set('files', form.files.filter((x) => x.id !== f.id))}
                        className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand"
                        aria-label={t('Remove {name}', { name: f.name })}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileInput} type="file" multiple className="sr-only" id="task-files" onChange={(e) => void onUpload(e.target.files)} disabled={!online} tabIndex={-1} />
              <Button type="button" variant="secondary" size="sm" disabled={!online} loading={uploading > 0} icon={<Upload className="h-4 w-4" aria-hidden />} onClick={() => fileInput.current?.click()} aria-describedby="attach-hint">
                {uploading > 0 ? t('Uploading…') : t('Add files')}
              </Button>
              <span id="attach-hint" className={cn('text-xs', online ? 'text-subtle' : 'text-warning')}>
                {online ? t('Up to 20 MB per file.') : t('Attachments need a connection — add them once you’re back online.')}
              </span>
            </div>
          </div>

          {/* Follow-up */}
          <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <Switch checked={form.followUpEnabled} onChange={(v) => set('followUpEnabled', v)} label={t('Follow-up needed')} description={t('Get nudged to chase someone before the deadline.')} />
            {form.followUpEnabled && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input label={t('Follow-up note')} wrapperClassName="sm:col-span-2" value={form.followUpNote} onChange={(e) => set('followUpNote', e.target.value)} placeholder={t('e.g. Check with legal on approval')} />
                <Input
                  data-field="followUpDueAt"
                  label={t('Follow up on')}
                  type="datetime-local"
                  required
                  value={form.followUpDueAt}
                  error={errors.followUpDueAt}
                  onChange={(e) => set('followUpDueAt', e.target.value)}
                  className={followUpAfterDue ? 'border-warning' : undefined}
                />
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-fg">{t('Urgency')}</span>
                  <div>
                    <Segmented label={t('Follow-up urgency')} value={form.followUpUrgency} onChange={(v) => set('followUpUrgency', v)} options={PRIORITY_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} />
                  </div>
                </div>
                {followUpAfterDue && (
                  <p className="flex items-center gap-1 text-xs font-medium text-warning sm:col-span-2" role="status">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                    {t('The follow-up is on or after the due date.')}
                  </p>
                )}
              </div>
            )}
            {editing && !form.followUpEnabled && task?.followUp && task.followUp.status !== 'done' && <p className="text-xs text-subtle">{t('Turning this off marks the existing follow-up as done.')}</p>}
          </div>

          {formError && (
            <p role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => navigate(-1)} disabled={!!saving}>
              {t('Cancel')}</Button>
            {!editing && (
              <Button type="button" variant="secondary" loading={saving === 'another'} disabled={!!saving || uploading > 0} onClick={() => void submit(null, true)}>
                {t('Save & add another')}</Button>
            )}
            <Button type="submit" loading={saving === 'save'} disabled={!!saving || uploading > 0}>
              {editing ? t('Save changes') : t('Create task')}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  )
}
