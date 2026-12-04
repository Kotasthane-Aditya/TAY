import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import type { Task } from '@/types/models'
import { ApiError } from '@/api/http'
import { taskApi } from '@/api/services'
import { Modal } from '@/components/ui/Modal'
import { Avatar, Button, Input, Segmented, Select, Textarea } from '@/components/ui/primitives'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { useT } from '@/i18n'
import { contactOf } from '@/lib/loginIdentifier'

type Mode = 'reassign' | 'escalate'

/** Reassign or escalate a task to other people / a team (requires task.assign). */
export function AssignModal({ task, open, onClose, onDone, initialMode = 'reassign' }: { task: Task; open: boolean; onClose: () => void; onDone?: (task: Task) => void; initialMode?: Mode }) {
  const { t } = useT()
  const people = useLookupStore((s) => s.people)
  const teams = useLookupStore((s) => s.teams)
  const [mode, setMode] = useState<Mode>(initialMode)
  const [ids, setIds] = useState<string[]>(task.assigneeIds)
  const [teamId, setTeamId] = useState(task.teamId ?? '')
  const [note, setNote] = useState('')
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!open) return
    setMode(initialMode)
    setIds(task.assigneeIds)
    setTeamId(task.teamId ?? '')
    setNote('')
    setFilter('')
    setError(undefined)
  }, [open, task, initialMode])

  const visible = useMemo(() => {
    const s = filter.trim().toLowerCase()
    return people.filter((p) => (p.active || ids.includes(p.id)) && (!s || p.name.toLowerCase().includes(s) || p.email.toLowerCase().includes(s)))
  }, [people, filter, ids])

  const toggle = (id: string) => setIds((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))

  function pickTeam(id: string) {
    setTeamId(id)
    const team = teams.find((tm) => tm.id === id)
    if (team) setIds((x) => Array.from(new Set([...x, ...team.memberIds])))
  }

  async function submit() {
    if (!ids.length) return setError(t('Pick at least one person'))
    if (mode === 'escalate' && note.trim().length < 3) return setError(t('Add a note explaining the escalation'))
    setBusy(true)
    setError(undefined)
    try {
      const updated = await taskApi.assign(task.id, { assigneeIds: ids, teamId: teamId || undefined, mode, note: note.trim() || undefined })
      useTaskStore.getState().bump()
      toast({ kind: 'success', title: mode === 'escalate' ? t('Task escalated') : t('Task reassigned') })
      onDone?.(updated)
      onClose()
    } catch (e) {
      const err = e as ApiError
      setError(err.fields?.assigneeIds ?? err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'escalate' ? t('Escalate task') : t('Reassign task')}
      description={task.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button variant={mode === 'escalate' ? 'danger' : 'primary'} onClick={submit} loading={busy}>
            {mode === 'escalate' ? t('Escalate') : t('Reassign')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Segmented<Mode>
          label={t('Action')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'reassign', label: t('Reassign') },
            { value: 'escalate', label: t('Escalate') },
          ]}
        />
        {mode === 'escalate' && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning">{t('Escalation flags the task and notifies the people you pick (usually a manager or senior colleague).')}</p>}
        {teams.length > 0 && <Select label={t('Team (optional)')} value={teamId} onChange={(e) => pickTeam(e.target.value)} placeholder={t('No team')} options={teams.map((tm) => ({ value: tm.id, label: `${tm.name} (${tm.memberIds.length})` }))} hint={t('Picking a team adds its members.')} />}
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-fg">
            {t('People')} <span className="font-normal text-subtle">{t('({count} selected)', { count: ids.length })}</span>
          </legend>
          <Input aria-label={t('Filter people')} placeholder={t('Search people…')} value={filter} onChange={(e) => setFilter(e.target.value)} leading={<Search className="h-4 w-4" />} />
          <ul className="mt-2 max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {visible.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
                  <input type="checkbox" checked={ids.includes(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[var(--brand)]" />
                  <Avatar name={p.name} color={p.avatarColor} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-fg">{p.name}</span>
                    <span className="block truncate text-xs text-subtle">
                      {[contactOf(p), p.role].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </label>
              </li>
            ))}
            {!visible.length && <li className="px-3 py-4 text-center text-sm text-subtle">{t('No one matches.')}</li>}
          </ul>
        </fieldset>
        <Textarea label={mode === 'escalate' ? t('Reason for escalation') : t('Note (optional)')} required={mode === 'escalate'} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16" />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
