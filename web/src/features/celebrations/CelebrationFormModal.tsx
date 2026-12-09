// "Add manually" / "Edit": one birthday or anniversary typed in by hand.
import { useEffect, useState } from 'react'
import type { CelebrationEntry } from '@/api/contracts'
import { ApiError } from '@/api/http'
import { celebrationsApi } from '@/api/services'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/primitives'
import { emptyValues, toPatch, toRequest, validateValues, valuesFromEntry, type CelebrationField, type CelebrationValues } from '@/lib/celebrations'
import { toast } from '@/store/uiStore'
import { useT } from '@/i18n'
import { CelebrationFields } from './CelebrationFields'

export function CelebrationFormModal({ open, entry, prefill, onClose, onSaved }: { open: boolean; entry?: CelebrationEntry; prefill?: Partial<CelebrationValues>; onClose: () => void; onSaved: () => void }) {
  const { t } = useT()
  const [values, setValues] = useState<CelebrationValues>(emptyValues())
  const [errors, setErrors] = useState<Partial<Record<CelebrationField, string>>>({})
  const [formError, setFormError] = useState<string>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setValues(entry ? valuesFromEntry(entry) : { ...emptyValues(), ...prefill })
    setErrors({})
    setFormError(undefined)
  }, [open, entry, prefill])

  const save = async () => {
    const issues = validateValues(values)
    if (Object.keys(issues).length) return setErrors(issues)
    setBusy(true)
    setFormError(undefined)
    try {
      if (entry) {
        const patch = toPatch(values, entry)
        if (Object.keys(patch).length) await celebrationsApi.update(entry.id, patch)
        toast({ kind: 'success', title: t('Saved') })
      } else {
        await celebrationsApi.create(toRequest(values, 'manual'))
        toast({ kind: 'success', title: values.kind === 'birthday' ? t('Birthday added') : t('Anniversary added') })
      }
      onSaved()
      onClose()
    } catch (e) {
      const fields = e instanceof ApiError ? (e.fields as Partial<Record<CelebrationField, string>> | undefined) : undefined
      if (fields && Object.keys(fields).length) setErrors(Object.fromEntries(Object.entries(fields).map(([k, msg]) => [k, String(msg)])) as Partial<Record<CelebrationField, string>>)
      else setFormError(e instanceof ApiError && e.code === 'OFFLINE' ? t('You’re offline. Try again when you’re connected.') : (e as Error).message || t('Couldn’t save'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={entry ? t('Edit date') : t('Add birthday or anniversary')}
      description={t('Saved only for you. You get a reminder on the day.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            {entry ? t('Save changes') : values.kind === 'birthday' ? t('Add birthday') : t('Add anniversary')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        noValidate
      >
        {formError && (
          <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {formError}
          </p>
        )}
        <CelebrationFields
          idPrefix="cel-form"
          values={values}
          errors={errors}
          disabled={busy}
          onChange={(patch, field) => {
            setValues((v) => ({ ...v, ...patch }))
            if (errors[field]) setErrors(({ [field]: _omit, ...rest }) => rest)
          }}
        />
        <button type="submit" className="sr-only" tabIndex={-1}>
          {t('Save')}
        </button>
      </form>
    </Modal>
  )
}
