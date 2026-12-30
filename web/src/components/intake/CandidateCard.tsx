import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CalendarClock, Check, ChevronDown, Pencil, RotateCcw, Sparkles, Trash2, X } from 'lucide-react'
import { Badge, Button, ConfidencePill, Input, Segmented, Select, Switch, Textarea } from '@/components/ui/primitives'
import { DueLabel, StatusBadge, TaskAssignees } from '@/components/tasks/TaskBits'
import { cn, fromLocalInput, toLocalInput } from '@/lib/format'
import { hasDirectReports, usePermission, useAuthStore } from '@/store/authStore'
import { useT } from '@/i18n'
import type { CaptureKind } from '@/lib/smartCapture'
import { TASK_KIND_LABEL, TASK_KINDS, type TaskKind } from '@/lib/taskKind'
import { useIntakeStore, type CandidateDraft, type EditableField } from '@/store/intakeStore'
import { useLookupStore } from '@/store/lookupStore'
import type { Priority } from '@/types/models'
import { AssigneePicker } from './AssigneePicker'
import { DeadlineField } from './DeadlineField'
import { candidateColor, CandidateMarker } from './highlight'
import { TagInput } from './TagInput'

export const PRIORITY_OPTIONS: { value: Priority; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

/** DOM ids used by the review footer to jump to blocking fields. */
export const candidateFieldId = (candidateId: string, field: 'title' | 'deadline' | 'card') => `cand-${candidateId}-${field}`

const LOW = 0.6

/** Undo a correction: restore AI values and drop the field from the corrections list. */
function resetField(id: string, field: EditableField, patch: Partial<CandidateDraft>) {
  useIntakeStore.setState((s) => ({
    candidates: s.candidates.map((c) => (c.candidateId === id ? { ...c, ...patch, corrections: c.corrections.filter((f) => f !== field) } : c)),
  }))
}

interface AiFieldProps {
  label: string
  htmlFor?: string
  labelId?: string
  confidence?: number
  aiSuggested?: boolean
  edited: boolean
  onReset?: () => void
  children: ReactNode
  className?: string
}

function AiField({ label, htmlFor, labelId, confidence, aiSuggested = true, edited, onReset, children, className }: AiFieldProps) {
  const low = confidence !== undefined && confidence < LOW && !edited
  return (
    <div className={cn('flex flex-col gap-1.5 rounded-lg', low && 'border border-warning p-2.5 ring-2 ring-warning-soft', className)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {htmlFor ? (
          <label htmlFor={htmlFor} id={labelId} className="text-sm font-medium text-fg">
            {label}
          </label>
        ) : (
          <span id={labelId} className="text-sm font-medium text-fg">
            {label}
          </span>
        )}
        {aiSuggested && !edited && (
          <span className="inline-flex items-center gap-1 text-xs text-brand-strong" title="AI suggested">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only sm:not-sr-only">AI suggested</span>
          </span>
        )}
        {aiSuggested && confidence !== undefined && <ConfidencePill value={confidence} />}
        {edited && <Badge tone="info">Edited</Badge>}
        {edited && onReset && (
          <button type="button" onClick={onReset} className="inline-flex items-center gap-1 text-xs text-brand-strong underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand">
            <RotateCcw className="h-3 w-3" aria-hidden />
            Reset to AI suggestion
          </button>
        )}
      </div>
      {children}
      {low && (
        <p className="flex items-center gap-1 text-xs font-medium text-warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          Please check
        </p>
      )}
    </div>
  )
}

export interface CandidateCardProps {
  draft: CandidateDraft
  index: number
  total: number
  active?: boolean
  onActivate?: (id: string | undefined) => void
  /** The kind badge becomes a switch (task / expense / income / birthday / anniversary). */
  onKindChange?: (kind: CaptureKind) => void
}

export function CandidateCard({ draft: c, index, total, active, onActivate }: CandidateCardProps) {
  const update = useIntakeStore((s) => s.updateCandidate)
  const categories = useLookupStore((s) => s.categories)
  const user = useAuthStore((s) => s.user)
  const people = useLookupStore((s) => s.people)
  useEffect(() => {
    void useLookupStore.getState().load(true)
  }, [])
  const canAssign = usePermission('task.assign') || hasDirectReports(user, people)
  const { t } = useT()
  // Individual accounts have no one to assign to; they choose which list the task goes to instead.
  const chooseKind = useAuthStore((s) => s.user?.accountType !== 'business')
  const meId = useAuthStore((s) => s.user?.id)
  const [editing, setEditing] = useState(false)
  const [quickField, setQuickField] = useState<'deadline' | 'assignee' | null>(null)
  const [prioOpen, setPrioOpen] = useState(false)
  const prioRef = useRef<HTMLDivElement>(null)
  const uid = useId()

  useEffect(() => {
    if (!prioOpen) return
    const onDown = (e: MouseEvent) => {
      if (prioRef.current && !prioRef.current.contains(e.target as Node)) setPrioOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPrioOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [prioOpen])
  const o = c.original
  const color = candidateColor(index)
  const edited = (f: EditableField) => c.corrections.includes(f)
  const set = (patch: Partial<CandidateDraft>, field: EditableField) => update(c.candidateId, patch, field)

  const ids = {
    title: candidateFieldId(c.candidateId, 'title'),
    desc: `${uid}-desc`,
    deadline: candidateFieldId(c.candidateId, 'deadline'),
    category: `${uid}-cat`,
    tags: `${uid}-tags`,
    prio: `${uid}-prio`,
    fuUrg: `${uid}-fuurg`,
    assignees: `${uid}-asg`,
  }

  const catOptions = [
    { value: '', label: 'None' },
    ...categories.filter((x) => x.active || x.id === c.categoryId).map((x) => ({ value: x.id, label: `${x.name} (${x.prefix})` })),
  ]
  const followUpAfterDeadline = c.followUpEnabled && c.followUpDueAt && c.dueAt && new Date(c.followUpDueAt) >= new Date(c.dueAt)
  const titleMissing = c.include && !c.title.trim()
  const compactAssignees = c.assigneeIds.length ? c.assigneeIds : meId ? [meId] : []

  if (!editing) {
    return (
      <article
        id={candidateFieldId(c.candidateId, 'card')}
        aria-labelledby={`${uid}-heading`}
        onMouseEnter={() => onActivate?.(c.candidateId)}
        onMouseLeave={() => onActivate?.(undefined)}
        onFocus={() => onActivate?.(c.candidateId)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onActivate?.(undefined)
        }}
        className={cn('scroll-mt-24 rounded-[var(--radius-card)] border bg-surface p-4 shadow-[var(--shadow-card)] transition-[box-shadow,border-color]', active ? 'border-transparent ring-2' : 'border-border', !c.include && 'opacity-50')}
        style={{ ['--tw-ring-color' as string]: color.solid }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={`${uid}-heading`} className="min-w-0 truncate text-sm font-semibold text-fg">
            {c.title.trim() || t('Untitled task')}
          </h2>
          <div ref={prioRef} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={prioOpen}
              aria-label={t('Priority')}
              onClick={() => setPrioOpen((o) => !o)}
              className={cn(
                'inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors focus:ring-2 focus:ring-brand-soft focus:outline-none',
                c.priority === 'high'
                  ? 'border-danger/30 bg-danger-soft text-danger'
                  : c.priority === 'medium'
                    ? 'border-warning/30 bg-warning-soft text-warning'
                    : 'border-border bg-surface-2 text-muted',
              )}
            >
              {t(PRIORITY_OPTIONS.find((p) => p.value === c.priority)?.label ?? 'Medium')}
              <ChevronDown className={cn('h-3 w-3 transition-transform', prioOpen && 'rotate-180')} aria-hidden />
            </button>
            {prioOpen && (
              <div
                role="listbox"
                aria-label={t('Priority')}
                className="absolute right-0 z-20 mt-1.5 min-w-[120px] rounded-lg border border-border bg-surface p-1 shadow-lg"
              >
                {PRIORITY_OPTIONS.map((p) => {
                  const selected = p.value === c.priority
                  return (
                    <button
                      key={p.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        set({ priority: p.value }, 'priority')
                        setPrioOpen(false)
                      }}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-surface-2',
                        p.value === 'high' ? 'text-danger' : p.value === 'medium' ? 'text-warning' : 'text-fg',
                        selected && 'bg-surface-2',
                      )}
                    >
                      <span>{t(p.label)}</span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setQuickField((f) => (f === 'deadline' ? null : 'deadline'))}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus:ring-2 focus:ring-brand-soft focus:outline-none',
              quickField === 'deadline'
                ? 'border-brand bg-brand-soft text-brand-strong'
                : 'border-border bg-surface-2 text-fg hover:border-brand/50',
            )}
            title={t('Change deadline')}
          >
            {c.dueAt ? (
              <DueLabel task={{ dueAt: c.dueAt, status: 'pending' }} />
            ) : (
              <>
                <CalendarClock className="h-3.5 w-3.5 text-muted" aria-hidden />
                <span>{t('No deadline')}</span>
              </>
            )}
            <ChevronDown className={cn('h-3 w-3 text-subtle transition-transform', quickField === 'deadline' && 'rotate-180')} aria-hidden />
          </button>
          <div className="flex items-center gap-2">
            {canAssign ? (
              <button
                type="button"
                onClick={() => setQuickField((f) => (f === 'assignee' ? null : 'assignee'))}
                className="inline-flex items-center rounded-full p-0.5 transition-colors hover:bg-surface-2 focus:ring-2 focus:ring-brand-soft focus:outline-none"
                title={t('Change assignee')}
                aria-label={t('Change assignee')}
              >
                <TaskAssignees ids={compactAssignees} />
              </button>
            ) : (
              <TaskAssignees ids={compactAssignees} />
            )}
            <StatusBadge status="pending" />
          </div>
        </div>
        {quickField === 'deadline' && (
          <div className="mt-3 rounded-lg border border-border bg-surface-2 p-3">
            <DeadlineField
              id={`${uid}-quick-deadline`}
              value={c.dueAt}
              phrase={o.deadline.phrase}
              detected={!!o.deadline.value}
              ambiguous={o.deadline.ambiguous}
              confirmed={c.deadlineConfirmed}
              alternatives={o.deadline.alternatives}
              onChange={(iso, via) => {
                const patch = { dueAt: iso, deadlineConfirmed: true }
                if (via === 'alternative' && iso === o.deadline.value) update(c.candidateId, patch)
                else set(patch, 'dueAt')
              }}
            />
          </div>
        )}
        {quickField === 'assignee' && canAssign && (
          <div className="mt-3 rounded-lg border border-border bg-surface-2 p-3">
            <AssigneePicker id={`${uid}-quick-assignees`} label="Assignee" hint="Defaults to you" value={c.assigneeIds} onChange={(assigneeIds) => set({ assigneeIds }, 'assigneeIds')} />
          </div>
        )}
        {!c.include && <p className="mt-2 text-xs text-subtle">{t('Discarded — this task won’t be saved.')}</p>}
        <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
          <Button type="button" variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => { if (!c.include) update(c.candidateId, { include: true }); setQuickField(null); setEditing(true) }}>
            {t('Edit')}
          </Button>
          {c.include ? (
            <Button type="button" variant="ghost" size="sm" className="text-danger hover:text-danger" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => update(c.candidateId, { include: false })}>
              {t('Discard')}
            </Button>
          ) : (
            <Button type="button" variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />} onClick={() => update(c.candidateId, { include: true })}>
              {t('Restore')}
            </Button>
          )}
        </div>
      </article>
    )
  }

  return (
    <article
      id={candidateFieldId(c.candidateId, 'card')}
      aria-labelledby={`${uid}-heading`}
      onMouseEnter={() => onActivate?.(c.candidateId)}
      onMouseLeave={() => onActivate?.(undefined)}
      onFocus={() => onActivate?.(c.candidateId)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onActivate?.(undefined)
      }}
      className={cn('scroll-mt-24 rounded-[var(--radius-card)] border bg-surface shadow-[var(--shadow-card)] transition-[box-shadow,border-color]', active ? 'border-transparent ring-2' : 'border-border')}
      style={{ ['--tw-ring-color' as string]: color.solid }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5" style={{ background: color.tint }}>
        <h2 id={`${uid}-heading`} className="flex items-center gap-2 text-sm font-semibold text-fg">
          <CandidateMarker index={index} />
          Task {index + 1} of {total}
        </h2>
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-fg">
            <input
              type="checkbox"
              checked={c.include}
              onChange={(e) => update(c.candidateId, { include: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
              aria-describedby={`${uid}-heading`}
            />
            Include
          </label>
          <Button type="button" variant="ghost" size="sm" icon={<X className="h-4 w-4" aria-hidden />} onClick={() => setEditing(false)}>
            {t('Close')}
          </Button>
        </div>
      </header>

      <div className={cn('flex flex-col gap-4 p-4 transition-opacity sm:p-5', !c.include && 'opacity-50')} aria-disabled={!c.include || undefined}>
        {!c.include && <p className="text-xs text-subtle">Excluded — this task won’t be saved.</p>}

        <AiField label="Action item" htmlFor={ids.title} confidence={o.actionItem.confidence} edited={edited('title')} onReset={() => resetField(c.candidateId, 'title', { title: o.actionItem.value })}>
          <Input
            id={ids.title}
            value={c.title}
            required
            aria-required
            error={titleMissing ? 'A title is required' : undefined}
            onChange={(e) => set({ title: e.target.value }, 'title')}
          />
        </AiField>

        <AiField label="Description" htmlFor={ids.desc} edited={edited('description')} onReset={() => resetField(c.candidateId, 'description', { description: o.description ?? '' })}>
          <Textarea id={ids.desc} value={c.description} rows={2} className="min-h-16" onChange={(e) => set({ description: e.target.value }, 'description')} />
        </AiField>

        <AiField
          label="Deadline"
          htmlFor={ids.deadline}
          confidence={o.deadline.value ? o.deadline.confidence : undefined}
          aiSuggested={!!o.deadline.value}
          edited={edited('dueAt')}
          onReset={() => resetField(c.candidateId, 'dueAt', { dueAt: o.deadline.value, deadlineConfirmed: !o.deadline.ambiguous })}
        >
          <DeadlineField
            id={ids.deadline}
            value={c.dueAt}
            phrase={o.deadline.phrase}
            detected={!!o.deadline.value}
            ambiguous={o.deadline.ambiguous}
            confirmed={c.deadlineConfirmed}
            alternatives={o.deadline.alternatives}
            onChange={(iso, via) => {
              const patch = { dueAt: iso, deadlineConfirmed: true }
              // Picking one of the AI's own readings confirms rather than corrects.
              if (via === 'alternative' && iso === o.deadline.value) update(c.candidateId, patch)
              else set(patch, 'dueAt')
            }}
          />
        </AiField>

        <div className="grid gap-4 sm:grid-cols-2">
          <AiField
            label="Category"
            htmlFor={ids.category}
            confidence={o.category.confidence || undefined}
            aiSuggested={!!o.category.categoryId}
            edited={edited('categoryId')}
            onReset={() => resetField(c.candidateId, 'categoryId', { categoryId: o.category.categoryId })}
          >
            <Select id={ids.category} options={catOptions} value={c.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value || undefined }, 'categoryId')} />
          </AiField>

          <AiField label="Priority" labelId={ids.prio} confidence={o.priority.confidence} edited={edited('priority')} onReset={() => resetField(c.candidateId, 'priority', { priority: o.priority.value })}>
            <div>
              <Segmented label="Priority" value={c.priority} onChange={(v) => set({ priority: v }, 'priority')} options={PRIORITY_OPTIONS} />
            </div>
          </AiField>
        </div>

        <AiField label="Tags" htmlFor={ids.tags} confidence={o.tags.value.length ? o.tags.confidence : undefined} aiSuggested={o.tags.value.length > 0} edited={edited('tags')} onReset={() => resetField(c.candidateId, 'tags', { tags: o.tags.value })}>
          <TagInput id={ids.tags} value={c.tags} onChange={(tags) => set({ tags }, 'tags')} />
        </AiField>

        <AiField
          label="Follow-up"
          labelId={`${uid}-fu`}
          confidence={o.followUp.required ? o.followUp.confidence : undefined}
          aiSuggested={o.followUp.required}
          edited={edited('followUp')}
          onReset={() =>
            resetField(c.candidateId, 'followUp', {
              followUpEnabled: o.followUp.required,
              followUpNote: o.followUp.note ?? '',
              followUpDueAt: o.followUp.dueAt,
              followUpUrgency: o.followUp.urgency ?? 'medium',
            })
          }
        >
          <Switch checked={c.followUpEnabled} onChange={(v) => set({ followUpEnabled: v }, 'followUp')} label="Follow-up needed" />
          {o.followUp.required && o.followUp.cue && <p className="text-xs text-subtle">Detected: “{o.followUp.cue}”</p>}
          {c.followUpEnabled && (
            <div className="mt-1 grid gap-3 rounded-lg bg-surface-2 p-3 sm:grid-cols-2">
              <Input label="Follow-up note" wrapperClassName="sm:col-span-2" value={c.followUpNote} onChange={(e) => set({ followUpNote: e.target.value }, 'followUp')} placeholder="e.g. Chase legal for sign-off" />
              <Input
                type="datetime-local"
                label="Follow up on"
                value={toLocalInput(c.followUpDueAt)}
                onChange={(e) => set({ followUpDueAt: fromLocalInput(e.target.value) }, 'followUp')}
                hint={followUpAfterDeadline ? undefined : 'Should be before the deadline'}
                className={followUpAfterDeadline ? 'border-warning' : undefined}
              />
              <div className="flex flex-col gap-1.5">
                <span id={ids.fuUrg} className="text-sm font-medium text-fg">
                  Urgency
                </span>
                <div>
                  <Segmented label="Follow-up urgency" value={c.followUpUrgency} onChange={(v) => set({ followUpUrgency: v }, 'followUp')} options={PRIORITY_OPTIONS} />
                </div>
              </div>
              {followUpAfterDeadline && (
                <p className="flex items-center gap-1 text-xs font-medium text-warning sm:col-span-2" role="status">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  The follow-up is on or after the deadline — consider an earlier date.
                </p>
              )}
              {!c.followUpDueAt && <p className="text-xs text-subtle sm:col-span-2">Pick a date or the follow-up won’t be scheduled.</p>}
            </div>
          )}
        </AiField>

        {chooseKind && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-fg">{t('Task kind')}</span>
            <div>
              <Segmented<TaskKind>
                label={t('Task kind')}
                value={c.kind ?? 'individual'}
                onChange={(kind) => update(c.candidateId, { kind })}
                options={TASK_KINDS.map((k) => ({ value: k, label: t(TASK_KIND_LABEL[k]) }))}
              />
            </div>
          </div>
        )}

        {canAssign && (
          <div className="space-y-3">
            <AssigneePicker id={ids.assignees} label="Assignee" hint="Defaults to you" value={c.assigneeIds} onChange={(assigneeIds) => set({ assigneeIds }, 'assigneeIds')} />
            {c.kind === 'organizational' && meId && (
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-fg">{t('Show in your Organizational tab')}</span>
                <Segmented<'others' | 'me_and_others'>
                  label={t('Task visibility')}
                  value={c.assigneeIds.includes(meId) ? 'me_and_others' : 'others'}
                  onChange={(mode) => {
                    const existingOthers = c.assigneeIds.filter((id) => id !== meId)
                    const normPhone = (s?: string) => (s ?? '').replace(/\D/g, '').slice(-10)
                    const myName = user?.name?.trim().toLowerCase() || ''
                    const myPhone = normPhone(user?.phone)
                    const myRoles = [user?.jobRole, user?.designationName]
                      .filter((s): s is string => !!s?.trim())
                      .map((s) => s.trim().toLowerCase())
                    const autoReports = people
                      .filter((p) => p.active && p.id !== meId && p.reportsTo)
                      .filter((p) =>
                        p.reportsTo!
                          .split(',')
                          .map((x) => x.trim().toLowerCase())
                          .filter(Boolean)
                          .some((token) => {
                            if (myPhone && normPhone(token) === myPhone && /\d{7,}/.test(token.replace(/\D/g, ''))) return true
                            if (myName && token.includes(' — ') && token.slice(token.indexOf(' — ') + 3).split('·')[0].trim() === myName) return true
                            if (myName && token === myName) return true
                            return myRoles.includes(token)
                          }),
                      )
                      .map((p) => p.id)
                    const others = existingOthers.length ? existingOthers : autoReports
                    set({ assigneeIds: mode === 'me_and_others' ? [meId, ...others] : others }, 'assigneeIds')
                  }}
                  options={[
                    { value: 'others', label: t('Others only') },
                    { value: 'me_and_others', label: t('Me & others') },
                  ]}
                />
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end border-t border-border pt-3">
          <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(false)}>
            {t('Close')}
          </Button>
        </div>
      </div>
    </article>
  )
}
