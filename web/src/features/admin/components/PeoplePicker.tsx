import { useEffect, useMemo, useState } from 'react'
import { Search, UsersRound } from 'lucide-react'
import type { DirectoryEntry } from '@/api/services'
import { taskApi } from '@/api/services'
import { Avatar, Badge, Button, Input, Textarea } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { errorMessage } from '../shared'
import { tx, useT } from '@/i18n'
import { contactOf } from '@/lib/loginIdentifier'

const ROLE_LABEL: Record<DirectoryEntry['role'], string> = { admin: tx('Admin'), manager: tx('Manager'), employee: tx('Employee'), individual: tx('Individual') }

interface PeoplePickerProps {
  selected: string[]
  onChange: (ids: string[]) => void
  /** Only show people passing this filter (always restricted to active people). */
  filter?: (p: DirectoryEntry) => boolean
  /** userId -> open task count, shown next to each person. */
  workload?: Record<string, number>
  showTeams?: boolean
  single?: boolean
  className?: string
  /** Called when a team chip is applied. */
  onTeam?: (teamId: string) => void
  label?: string
}

/** Searchable checklist of active people with optional team quick-select chips. */
export function PeoplePicker({ selected, onChange, filter, workload, showTeams, single, className, onTeam, label: labelProp }: PeoplePickerProps) {
  const { t } = useT()
  const label = labelProp ?? t('People')
  const { people, teams, load } = useLookupStore()
  const [q, setQ] = useState('')
  useEffect(() => {
    void load()
  }, [load])

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return people
      .filter((p) => p.active && (!filter || filter(p)))
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.email.toLowerCase().includes(s))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [people, q, filter])

  const toggle = (id: string) => {
    if (single) return onChange(selected.includes(id) ? [] : [id])
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  }

  const applyTeam = (teamId: string) => {
    const team = teams.find((x) => x.id === teamId)
    if (!team) return
    const active = team.memberIds.filter((id) => people.some((p) => p.id === id && p.active))
    onChange(Array.from(new Set([...selected, ...active])))
    onTeam?.(teamId)
  }

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <Input aria-label={t('Search {label}', { label })} placeholder={t('Search by name or email')} value={q} onChange={(e) => setQ(e.target.value)} leading={<Search className="h-4 w-4" />} />
      {showTeams && !single && teams.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-subtle">{t('Add team:')}</span>
          {teams.map((tm) => (
            <button
              key={tm.id}
              type="button"
              onClick={() => applyTeam(tm.id)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg hover:border-brand hover:text-brand-strong"
            >
              <UsersRound className="h-3.5 w-3.5" aria-hidden />
              {tm.name} <span className="text-subtle">({tm.memberIds.length})</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between text-xs text-subtle">
        <span>{t('{count} selected', { count: selected.length })}</span>
        {!single && selected.length > 0 && (
          <button type="button" className="text-brand-strong hover:underline" onClick={() => onChange([])}>
            {t('Clear')}</button>
        )}
      </div>
      <ul role="group" aria-label={label} className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {list.length === 0 && <li className="p-4 text-center text-sm text-muted">{t('No people match.')}</li>}
        {list.map((p) => {
          const checked = selected.includes(p.id)
          const open = workload?.[p.id]
          return (
            <li key={p.id}>
              <label className={cn('flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-surface-2', checked && 'bg-brand-soft')}>
                <input type={single ? 'radio' : 'checkbox'} name={single ? `pp-${label}` : undefined} checked={checked} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[var(--brand)]" />
                <Avatar name={p.name} color={p.avatarColor} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg">{p.name}</span>
                  <span className="block truncate text-xs text-subtle">{contactOf(p)}</span>
                </span>
                <Badge tone={p.role === 'admin' ? 'brand' : p.role === 'manager' ? 'info' : 'neutral'}>{t(ROLE_LABEL[p.role])}</Badge>
                {open !== undefined && (
                  <span className={cn('w-16 text-right text-xs tabular-nums', open >= 8 ? 'text-danger' : open >= 5 ? 'text-warning' : 'text-muted')} title={t('Current open tasks')}>
                    {t('{count} open', { count: open })}
                  </span>
                )}
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Reassign or escalate one or more tasks. */
export function AssignModal({ open, onClose, taskIds, mode, onDone, subject }: { open: boolean; onClose: () => void; taskIds: string[]; mode: 'reassign' | 'escalate'; onDone?: () => void; subject?: string }) {
  const { t } = useT()
  const [ids, setIds] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (open) {
      setIds([])
      setNote('')
      setError(undefined)
    }
  }, [open])

  const escalate = mode === 'escalate'
  const submit = async () => {
    if (!ids.length) return setError(escalate ? t('Pick a manager or admin') : t('Pick at least one person'))
    setBusy(true)
    let ok = 0
    const failures: string[] = []
    for (const id of taskIds) {
      try {
        await taskApi.assign(id, { assigneeIds: ids, mode, note: note.trim() || undefined })
        ok++
      } catch (e) {
        failures.push(errorMessage(e))
      }
    }
    setBusy(false)
    useTaskStore.getState().bump()
    if (ok) toast({ kind: 'success', title: escalate ? t('{count, plural, one {Escalated # task} other {Escalated # tasks}}', { count: ok }) : t('{count, plural, one {Reassigned # task} other {Reassigned # tasks}}', { count: ok }) })
    if (failures.length) toast({ kind: 'error', title: t('{count} task(s) could not be updated', { count: failures.length }), body: failures[0] })
    onDone?.()
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={escalate ? t('{count, plural, one {Escalate task} other {Escalate tasks}}', { count: taskIds.length }) : t('{count, plural, one {Reassign task} other {Reassign tasks}}', { count: taskIds.length })}
      description={subject ?? t('{count, plural, one {# task selected} other {# tasks selected}}', { count: taskIds.length })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button variant={escalate ? 'danger' : 'primary'} loading={busy} onClick={submit}>
            {escalate ? t('Escalate') : t('Reassign')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {escalate && <p className="text-sm text-muted">{t('Escalated tasks are flagged and handed to a manager or admin, who is notified immediately.')}</p>}
        <PeoplePicker selected={ids} onChange={(v) => { setIds(v); setError(undefined) }} showTeams={!escalate} filter={escalate ? (p) => p.role === 'admin' || p.role === 'manager' : undefined} label={escalate ? t('Escalate to') : t('Assignees')} />
        {error && (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        )}
        <Textarea label={t('Note (optional)')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={escalate ? t('Why is this being escalated?') : t('Context for the new assignee')} className="min-h-16" />
      </div>
    </Modal>
  )
}
