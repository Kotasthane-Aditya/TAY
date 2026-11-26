import { useEffect, useState } from 'react'
import { addDays, setHours, setMinutes, startOfDay } from 'date-fns'
import type { Priority } from '@/types/models'
import { taskApi } from '@/api/services'
import { Modal } from '@/components/ui/Modal'
import { Button, Input, Select, Textarea } from '@/components/ui/primitives'
import { fmtDate, fromLocalInput, toLocalInput } from '@/lib/format'
import { useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { t, useT } from '@/i18n'

const tomorrow9 = () => setMinutes(setHours(addDays(startOfDay(new Date()), 1), 9), 0).toISOString()

/** Reschedule an existing follow-up (dueAt only). */
export function RescheduleFollowUpModal({ open, onClose, taskId, currentDueAt, note, onDone }: { open: boolean; onClose: () => void; taskId: string; currentDueAt?: string; note?: string; onDone?: () => void }) {
  const { t } = useT()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (open) {
      setValue(toLocalInput(currentDueAt && new Date(currentDueAt) > new Date() ? currentDueAt : tomorrow9()))
      setError(undefined)
    }
  }, [open, currentDueAt])

  async function submit() {
    const iso = fromLocalInput(value)
    if (!iso || new Date(iso) <= new Date()) return setError(t('Pick a time in the future'))
    setBusy(true)
    try {
      await taskApi.updateFollowUp(taskId, { dueAt: iso })
      useTaskStore.getState().bump()
      toast({ kind: 'success', title: t('Follow-up moved to {date}', { date: fmtDate(iso, true) }) })
      onDone?.()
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
      title={t('Reschedule follow-up')}
      description={note}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button onClick={submit} loading={busy}>
            {t('Reschedule')}</Button>
        </>
      }
    >
      <Input type="datetime-local" label={t('New follow-up time')} value={value} onChange={(e) => setValue(e.target.value)} error={error} min={toLocalInput(new Date().toISOString())} />
      {currentDueAt && <p className="mt-2 text-xs text-subtle">{t('Currently due {date}', { date: fmtDate(currentDueAt, true) })}</p>}
    </Modal>
  )
}

/** Create or edit a follow-up (note, due, urgency) via PUT /tasks/:id/follow-up. */
export function EditFollowUpModal({ open, onClose, taskId, initial, onDone }: { open: boolean; onClose: () => void; taskId: string; initial?: { note: string; dueAt: string; urgency: Priority }; onDone?: () => void }) {
  const { t } = useT()
  const [note, setNote] = useState('')
  const [due, setDue] = useState('')
  const [urgency, setUrgency] = useState<Priority>('medium')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!open) return
    setNote(initial?.note ?? '')
    setDue(toLocalInput(initial?.dueAt ?? tomorrow9()))
    setUrgency(initial?.urgency ?? 'medium')
    setErrors({})
  }, [open, initial])

  async function submit() {
    const iso = fromLocalInput(due)
    const errs: Record<string, string> = {}
    if (!note.trim()) errs.note = t('Describe the follow-up')
    if (!iso) errs.dueAt = t('Pick a date')
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      await taskApi.setFollowUp(taskId, { note: note.trim(), dueAt: iso!, urgency })
      useTaskStore.getState().bump()
      toast({ kind: 'success', title: initial ? t('Follow-up updated') : t('Follow-up added') })
      onDone?.()
      onClose()
    } catch (e) {
      const err = e as Error & { fields?: Record<string, string> }
      setErrors(err.fields ?? { note: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? t('Edit follow-up') : t('Add follow-up')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button onClick={submit} loading={busy}>
            {t('Save')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Textarea label={t('What to follow up on')} required value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} className="min-h-16" placeholder={t('e.g. Check whether finance approved the budget')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input type="datetime-local" label={t('When')} required value={due} onChange={(e) => setDue(e.target.value)} error={errors.dueAt} />
          <Select
            label={t('Urgency')}
            value={urgency}
            onChange={(e) => setUrgency(e.target.value as Priority)}
            options={[
              { value: 'high', label: t('High') },
              { value: 'medium', label: t('Medium') },
              { value: 'low', label: t('Low') },
            ]}
          />
        </div>
      </div>
    </Modal>
  )
}

export async function markFollowUpDone(taskId: string, onDone?: () => void) {
  try {
    await taskApi.updateFollowUp(taskId, { status: 'done' })
    useTaskStore.getState().bump()
    toast({ kind: 'success', title: t('Follow-up marked done') })
    onDone?.()
  } catch (e) {
    toast({ kind: 'error', title: t('Could not update follow-up'), body: (e as Error).message })
  }
}
