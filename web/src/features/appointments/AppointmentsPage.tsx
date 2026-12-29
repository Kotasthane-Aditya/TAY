import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { CalendarCheck2, CalendarClock, Check, CheckCircle2, Clock, MapPin, Pencil, Phone, Plus, Search, Trash2, UserRound, XCircle } from 'lucide-react'
import type { Appointment, AppointmentStatus } from '@/types/models'
import { appointmentsApi, type ParsedAppointment, type UpsertAppointmentBody } from '@/api/services'
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton, StatCard, Tabs } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { QuickCaptureAppointment } from './QuickCaptureAppointment'
import { useAsync } from '@/hooks/useAsync'
import { fmtDate, fromLocalInput, toLocalInput } from '@/lib/format'
import { toast } from '@/store/uiStore'
import { useT } from '@/i18n'

type FilterTab = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled'

const STATUS_TONE: Record<AppointmentStatus, 'warning' | 'info' | 'success' | 'neutral'> = {
  pending: 'warning',
  confirmed: 'info',
  completed: 'success',
  cancelled: 'neutral',
}

const STATUS_LABEL: Record<AppointmentStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const DURATION_OPTIONS = [
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '45', label: '45 minutes' },
  { value: '60', label: '1 hour' },
  { value: '90', label: '1.5 hours' },
  { value: '120', label: '2 hours' },
]

function defaultTime() {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 2)
  return d.toISOString()
}

export default function AppointmentsPage() {
  const { t } = useT()
  const location = useLocation()
  const navigate = useNavigate()
  const [pendingCaptureText, setPendingCaptureText] = useState<string | undefined>()
  const [tab, setTab] = useState<FilterTab>('all')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [prefill, setPrefill] = useState<ParsedAppointment | null>(null)
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null)
  const [rescheduleLocal, setRescheduleLocal] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    const text = (location.state as { prefillText?: string } | null)?.prefillText?.trim()
    if (!text) return
    setPendingCaptureText(text)
    navigate(location.pathname, { replace: true, state: null })
  }, [location.pathname, location.state, navigate])

  const { data, error, loading, reload } = useAsync(() => appointmentsApi.list(), [])
  const items = data?.items ?? []

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((a) => {
      if (tab !== 'all' && a.status !== tab) return false
      if (!q) return true
      return (
        a.title.toLowerCase().includes(q) ||
        a.withPerson.toLowerCase().includes(q) ||
        (a.venue ?? '').toLowerCase().includes(q) ||
        (a.contactInfo ?? '').toLowerCase().includes(q)
      )
    })
  }, [items, tab, search])

  const counts = useMemo(
    () => ({
      all: items.length,
      pending: items.filter((a) => a.status === 'pending').length,
      confirmed: items.filter((a) => a.status === 'confirmed').length,
      completed: items.filter((a) => a.status === 'completed').length,
      cancelled: items.filter((a) => a.status === 'cancelled').length,
    }),
    [items],
  )

  async function patchAppointment(a: Appointment, patch: Partial<UpsertAppointmentBody>) {
    setBusyId(a.id)
    try {
      await appointmentsApi.update(a.id, patch)
      toast({ kind: 'success', title: t('Appointment updated') })
      reload()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not update appointment'), body: (e as Error).message })
    } finally {
      setBusyId(null)
    }
  }

  async function remove(a: Appointment) {
    setBusyId(a.id)
    try {
      await appointmentsApi.remove(a.id)
      toast({ kind: 'success', title: t('Appointment deleted') })
      reload()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not delete appointment'), body: (e as Error).message })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Appointments')}
        subtitle={t('Book 1-on-1 visits, client consultations, and personal appointments with time slots and venues.')}
        actions={
          <Button
            icon={<Plus className="h-4 w-4" aria-hidden />}
            onClick={() => {
              setEditing(null)
              setPrefill(null)
              setModalOpen(true)
            }}
          >
            {t('Book appointment')}
          </Button>
        }
      />

      <QuickCaptureAppointment
        initialText={pendingCaptureText}
        onInitialConsumed={() => setPendingCaptureText(undefined)}
        onFillForm={(p) => {
          setEditing(null)
          setPrefill(p)
          setModalOpen(true)
        }}
        onManual={() => {
          setEditing(null)
          setPrefill(null)
          setModalOpen(true)
        }}
      />

      <div className="grid grid-cols-3 gap-3">
        <StatCard label={t('Pending')} value={counts.pending} icon={<Clock className="h-5 w-5" />} tone="warning" />
        <StatCard label={t('Confirmed')} value={counts.confirmed} icon={<CalendarCheck2 className="h-5 w-5" />} tone="info" />
        <StatCard label={t('Completed')} value={counts.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs<FilterTab>
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: t('All'), count: counts.all },
            { value: 'pending', label: t('Pending'), count: counts.pending },
            { value: 'confirmed', label: t('Confirmed'), count: counts.confirmed },
            { value: 'completed', label: t('Completed'), count: counts.completed },
            { value: 'cancelled', label: t('Cancelled'), count: counts.cancelled },
          ]}
        />
        <div className="sm:w-64">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search appointments…')}
            leading={<Search className="h-4 w-4" />}
          />
        </div>
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck2 className="h-5 w-5" />}
          title={t('No appointments found')}
          body={t('Book an appointment with a doctor, client, or specialist and track confirmation status.')}
          action={
            <Button
              icon={<Plus className="h-4 w-4" aria-hidden />}
              onClick={() => {
                setEditing(null)
                setPrefill(null)
                setModalOpen(true)
              }}
            >
              {t('Book appointment')}
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => {
            const busy = busyId === a.id
            return (
              <Card key={a.id} className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-fg">{a.title}</h3>
                      <Badge tone={STATUS_TONE[a.status]}>{t(STATUS_LABEL[a.status])}</Badge>
                      <Badge tone="neutral">{a.durationMinutes} min</Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                        <UserRound className="h-3.5 w-3.5 text-brand" aria-hidden />
                        {a.withPerson}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                        {fmtDate(a.scheduledAt, true)}
                      </span>
                      {a.contactInfo && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" aria-hidden />
                          {a.contactInfo}
                        </span>
                      )}
                      {a.venue && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" aria-hidden />
                          {a.venue}
                        </span>
                      )}
                    </div>

                    {a.notes && <p className="text-sm text-muted">{a.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {a.status === 'pending' && (
                      <Button size="sm" variant="secondary" disabled={busy} icon={<Check className="h-3.5 w-3.5" />} onClick={() => void patchAppointment(a, { status: 'confirmed' })}>
                        {t('Confirm')}
                      </Button>
                    )}
                    {(a.status === 'pending' || a.status === 'confirmed') && (
                      <>
                        <Button
                          size="sm"
                          disabled={busy}
                          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          onClick={() => void patchAppointment(a, { status: 'completed' })}
                        >
                          {t('Complete')}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          icon={<CalendarClock className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setRescheduleTarget(a)
                            setRescheduleLocal(toLocalInput(a.scheduledAt))
                          }}
                        >
                          {t('Reschedule')}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={busy} icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => void patchAppointment(a, { status: 'cancelled' })}>
                          {t('Cancel')}
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      icon={<Pencil className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setEditing(a)
                        setPrefill(null)
                        setModalOpen(true)
                      }}
                    >
                      {t('Edit')}
                    </Button>
                    <Button size="sm" variant="ghost" className="text-danger hover:text-danger" disabled={busy} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => void remove(a)}>
                      {t('Delete')}
                    </Button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {modalOpen && (
        <AppointmentModal
          open={modalOpen}
          initial={editing}
          prefill={prefill}
          onClose={() => {
            setModalOpen(false)
            setPrefill(null)
          }}
          onSaved={() => {
            setModalOpen(false)
            setPrefill(null)
            reload()
          }}
        />
      )}

      <Modal
        open={!!rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        title={t('Reschedule appointment')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRescheduleTarget(null)}>
              {t('Cancel')}
            </Button>
            <Button
              onClick={() => {
                if (!rescheduleTarget) return
                const iso = fromLocalInput(rescheduleLocal)
                if (!iso) return
                const target = rescheduleTarget
                setRescheduleTarget(null)
                void patchAppointment(target, { scheduledAt: iso })
              }}
            >
              {t('Save')}
            </Button>
          </div>
        }
      >
        <Input type="datetime-local" label={t('New date & time')} value={rescheduleLocal} onChange={(e) => setRescheduleLocal(e.target.value)} />
      </Modal>
    </div>
  )
}

function AppointmentModal({
  open,
  initial,
  prefill,
  onClose,
  onSaved,
}: {
  open: boolean
  initial: Appointment | null
  prefill: ParsedAppointment | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useT()
  const def = useMemo(() => defaultTime(), [])
  const [title, setTitle] = useState(initial?.title ?? prefill?.title ?? '')
  const [withPerson, setWithPerson] = useState(initial?.withPerson ?? prefill?.withPerson ?? '')
  const [contactInfo] = useState(initial?.contactInfo ?? prefill?.contactInfo ?? '')
  const [venue] = useState(initial?.venue ?? prefill?.venue ?? '')
  const [scheduledLocal, setScheduledLocal] = useState(toLocalInput(initial?.scheduledAt ?? prefill?.scheduledAt ?? def))
  const [durationMinutes, setDurationMinutes] = useState(String(initial?.durationMinutes ?? prefill?.durationMinutes ?? 30))
  const [notes] = useState(initial?.notes ?? prefill?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string>()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return setErr(t('Appointment purpose is required'))
    if (!withPerson.trim()) return setErr(t('Person / provider name is required'))
    const scheduledAt = fromLocalInput(scheduledLocal)
    if (!scheduledAt) return setErr(t('Pick a valid date and time'))
    const body: UpsertAppointmentBody = {
      title: title.trim(),
      withPerson: withPerson.trim(),
      contactInfo: contactInfo.trim() || null,
      venue: venue.trim() || null,
      scheduledAt,
      durationMinutes: Number(durationMinutes) || 30,
      notes: notes.trim() || null,
    }
    setSaving(true)
    setErr(undefined)
    try {
      if (initial) await appointmentsApi.update(initial.id, body)
      else await appointmentsApi.create(body)
      toast({ kind: 'success', title: initial ? t('Appointment updated') : t('Appointment booked') })
      onSaved()
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? t('Edit appointment') : t('Book appointment')} size="lg">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <Input label={t('Purpose / Title')} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('e.g. Annual Dental Checkup')} />
        <Input label={t('With (Person / Provider)')} required value={withPerson} onChange={(e) => setWithPerson(e.target.value)} placeholder={t('e.g. Dr. Meera Kulkarni')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input type="datetime-local" label={t('Date & time')} required value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} />
          <Select label={t('Duration')} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} options={DURATION_OPTIONS} />
        </div>

        {err && <p className="text-sm text-danger">{err}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {initial ? t('Save changes') : t('Book appointment')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
