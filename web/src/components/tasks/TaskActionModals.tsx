import { useState } from 'react'
import { addDays, addHours, setHours, setMinutes, startOfDay } from 'date-fns'
import { Upload, X } from 'lucide-react'
import type { Task } from '@/types/models'
import type { UploadResponse } from '@/api/contracts'
import { ApiError } from '@/api/http'
import { uploadApi } from '@/api/services'
import { Modal } from '@/components/ui/Modal'
import { Button, Input, Segmented, Textarea } from '@/components/ui/primitives'
import { fmtBytes, fmtDate, fromLocalInput, toLocalInput } from '@/lib/format'
import { taskCommands } from '@/store/taskStore'
import { toast, useUiStore } from '@/store/uiStore'
import { useAuthStore } from '@/store/authStore'
import { connectivity } from '@/offline/connectivity'
import { t, useT, tx } from '@/i18n'

function reportResult(queued: boolean, ok: string) {
  toast(queued ? { kind: 'warning', title: t('Saved offline'), body: t('{message} — will sync when you reconnect.', { message: ok }) } : { kind: 'success', title: ok })
}

// ---------- Snooze / reschedule ----------

const PRESETS = [
  { label: tx('1 hour'), at: () => addHours(new Date(), 1) },
  { label: tx('3 hours'), at: () => addHours(new Date(), 3) },
  { label: tx('Tomorrow 9 AM'), at: () => setMinutes(setHours(addDays(startOfDay(new Date()), 1), 9), 0) },
  { label: tx('In 2 days'), at: () => setMinutes(setHours(addDays(startOfDay(new Date()), 2), 9), 0) },
  { label: tx('Next week'), at: () => setMinutes(setHours(addDays(startOfDay(new Date()), 7), 9), 0) },
]

export function SnoozeModal({ task, open, onClose, onDone }: { task: Task; open: boolean; onClose: () => void; onDone: (t: Task) => void }) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)!
  // Assignees of a manager-owned task may only snooze the reminder; deadline moves need approval.
  const canMoveDeadline = !task.orgId || task.createdBy === user.id || user.permissions.includes('task.assign')
  const [target, setTarget] = useState<'reminder' | 'deadline'>('reminder')
  const [until, setUntil] = useState(toLocalInput(PRESETS[2].at().toISOString()))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function submit() {
    const iso = fromLocalInput(until)
    if (!iso || new Date(iso) <= new Date()) return setError(t('Pick a time in the future'))
    setBusy(true)
    try {
      const res = await taskCommands.snooze(task, { target, until: iso, reason: reason.trim() || undefined })
      reportResult(res.queued, target === 'deadline' ? t('Deadline moved to {date}', { date: fmtDate(iso, true) }) : t('Reminder snoozed until {date}', { date: fmtDate(iso, true) }))
      onDone(res.data)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Snooze or reschedule')}
      description={task.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button onClick={submit} loading={busy}>
            {target === 'deadline' ? t('Reschedule') : t('Snooze')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {canMoveDeadline ? (
          <Segmented
            label={t('What to move')}
            value={target}
            onChange={setTarget}
            options={[
              { value: 'reminder', label: t('Reminder') },
              { value: 'deadline', label: t('Deadline') },
            ]}
          />
        ) : (
          <p className="rounded-lg bg-info-soft p-3 text-sm text-info">{t('The deadline is set by your manager. You can snooze the reminder here, or request an extension to move the deadline.')}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.label} type="button" onClick={() => setUntil(toLocalInput(p.at().toISOString()))} className="rounded-full border border-border px-3 py-1 text-sm text-muted hover:border-brand hover:text-fg">
              {t(p.label)}
            </button>
          ))}
        </div>
        <Input type="datetime-local" label={t('Until')} value={until} onChange={(e) => setUntil(e.target.value)} error={error} min={toLocalInput(new Date().toISOString())} />
        {target === 'deadline' && task.dueAt && <p className="text-xs text-subtle">{t('Current deadline: {date}. The change is recorded in the deadline history.', { date: fmtDate(task.dueAt, true) })}</p>}
        <Textarea label={t('Reason (optional)')} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('e.g. Waiting on inputs from finance')} className="min-h-16" />
      </div>
    </Modal>
  )
}

// ---------- Extension request ----------

export function ExtensionModal({ task, open, onClose, onDone }: { task: Task; open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useT()
  const base = task.dueAt && new Date(task.dueAt) > new Date() ? new Date(task.dueAt) : new Date()
  const [date, setDate] = useState(toLocalInput(addDays(base, 2).toISOString()))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  async function submit() {
    const iso = fromLocalInput(date)
    const errs: Record<string, string> = {}
    if (!iso || (task.dueAt && iso <= task.dueAt)) errs.requestedDueAt = t('Pick a date after the current deadline')
    if (reason.trim().length < 5) errs.reason = t('Give a short reason (at least 5 characters)')
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      const res = await taskCommands.requestExtension(task, { requestedDueAt: iso!, reason: reason.trim() })
      reportResult(res.queued, t('Extension request sent to your manager'))
      onDone()
      onClose()
    } catch (e) {
      const err = e as ApiError
      setErrors(err.fields ?? { reason: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Request more time')}
      description={t('Your request is routed to your manager or admin for approval.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button onClick={submit} loading={busy}>
            {t('Send request')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-surface-2 p-3 text-sm">
          <p className="text-muted">
            {t('Current deadline:')} <span className="font-medium text-fg">{fmtDate(task.dueAt, true)}</span>
          </p>
        </div>
        <Input type="datetime-local" label={t('New deadline requested')} required value={date} onChange={(e) => setDate(e.target.value)} error={errors.requestedDueAt} />
        <Textarea label={t('Reason')} required value={reason} onChange={(e) => setReason(e.target.value)} error={errors.reason} placeholder={t('Explain what is blocking you and what the extra time is for')} />
      </div>
    </Modal>
  )
}

// ---------- Mark complete with proof ----------

export function CompleteModal({ task, open, onClose, onDone }: { task: Task; open: boolean; onClose: () => void; onDone: (t: Task) => void }) {
  const { t } = useT()
  const [note, setNote] = useState('')
  const [files, setFiles] = useState<UploadResponse[]>([])
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const online = connectivity.isOnline()

  async function onFiles(list: FileList | null) {
    if (!list?.length) return
    setUploading(true)
    try {
      for (const f of Array.from(list)) {
        if (f.size > 20 * 1024 * 1024) {
          toast({ kind: 'error', title: t('{name} is larger than 20 MB', { name: f.name }) })
          continue
        }
        const up = await uploadApi.upload(f)
        setFiles((x) => [...x, up])
      }
    } catch (e) {
      toast({ kind: 'error', title: t('Upload failed'), body: (e as Error).message })
    } finally {
      setUploading(false)
    }
  }

  async function submit() {
    setBusy(true)
    try {
      const res = await taskCommands.complete(task, { note: note.trim() || undefined, proofAttachmentIds: files.map((f) => f.id) })
      reportResult(res.queued, t('Task marked complete'))
      onDone(res.data)
      onClose()
    } catch (e) {
      useUiStore.getState().toast({ kind: 'error', title: t('Could not complete task'), body: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Mark as complete')}
      description={task.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button variant="success" onClick={submit} loading={busy} disabled={uploading}>
            {t('Complete task')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Textarea label={t('Completion notes (optional)')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('What was done, links, references…')} />
        <div>
          <p className="mb-1.5 text-sm font-medium text-fg">{t('Proof / attachments (optional)')}</p>
          <label className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-border p-5 text-center text-sm text-muted hover:border-brand ${!online ? 'pointer-events-none opacity-50' : ''}`}>
            <Upload className="h-5 w-5" aria-hidden />
            <span>{uploading ? t('Uploading…') : online ? t('Click to upload images, PDFs or documents (max 20 MB)') : t('File uploads need a connection')}</span>
            <input type="file" multiple className="sr-only" onChange={(e) => onFiles(e.target.files)} disabled={!online} accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" />
          </label>
          {files.length > 0 && (
            <ul className="mt-2 space-y-1">
              {files.map((f) => (
                <li key={f.id} className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-1.5 text-sm">
                  <span className="truncate">{f.name}</span>
                  <span className="flex items-center gap-2 text-xs text-subtle">
                    {fmtBytes(f.size)}
                    <button onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label={t('Remove {name}', { name: f.name })}>
                      <X className="h-4 w-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
