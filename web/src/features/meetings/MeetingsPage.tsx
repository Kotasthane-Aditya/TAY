import { useMemo, useState } from 'react'
import { CalendarClock, CheckCircle2, ExternalLink, MapPin, Pencil, Play, Plus, Search, Trash2, Users, Video, XCircle } from 'lucide-react'
import type { Meeting, MeetingMode, MeetingStatus } from '@/types/models'
import { meetingsApi, type ParsedMeeting, type UpsertMeetingBody } from '@/api/services'
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Segmented, Skeleton, StatCard, Tabs, Textarea } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { AssigneePicker } from '@/components/intake/AssigneePicker'
import { QuickCaptureMeeting } from './QuickCaptureMeeting'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtDate, fromLocalInput, toLocalInput } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import { useT } from '@/i18n'

type FilterTab = 'all' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled'

const STATUS_TONE: Record<MeetingStatus, 'info' | 'warning' | 'success' | 'neutral'> = {
  scheduled: 'info',
  in_progress: 'warning',
  completed: 'success',
  cancelled: 'neutral',
}

const STATUS_LABEL: Record<MeetingStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

function defaultRange() {
  const start = new Date()
  start.setMinutes(0, 0, 0)
  start.setHours(start.getHours() + 1)
  const end = new Date(start.getTime() + 45 * 60000)
  return { startAt: start.toISOString(), endAt: end.toISOString() }
}

export default function MeetingsPage() {
  const { t } = useT()
  const [tab, setTab] = useState<FilterTab>('all')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Meeting | null>(null)
  const [prefill, setPrefill] = useState<ParsedMeeting | null>(null)
  const [notesTarget, setNotesTarget] = useState<Meeting | null>(null)
  const [notesText, setNotesText] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const { data, error, loading, reload } = useAsync(() => meetingsApi.list(), [])
  const items = data?.items ?? []

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((m) => {
      if (tab !== 'all' && m.status !== tab) return false
      if (!q) return true
      return (
        m.title.toLowerCase().includes(q) ||
        m.agenda.toLowerCase().includes(q) ||
        (m.location ?? '').toLowerCase().includes(q) ||
        m.participants.some((p) => p.toLowerCase().includes(q))
      )
    })
  }, [items, tab, search])

  const counts = useMemo(
    () => ({
      all: items.length,
      scheduled: items.filter((m) => m.status === 'scheduled').length,
      in_progress: items.filter((m) => m.status === 'in_progress').length,
      completed: items.filter((m) => m.status === 'completed').length,
      cancelled: items.filter((m) => m.status === 'cancelled').length,
    }),
    [items],
  )

  async function changeStatus(m: Meeting, status: MeetingStatus, notes?: string) {
    setBusyId(m.id)
    try {
      await meetingsApi.update(m.id, { status, ...(notes !== undefined ? { notes } : {}) })
      toast({ kind: 'success', title: t('Meeting updated') })
      reload()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not update meeting'), body: (e as Error).message })
    } finally {
      setBusyId(null)
    }
  }

  async function remove(m: Meeting) {
    setBusyId(m.id)
    try {
      await meetingsApi.remove(m.id)
      toast({ kind: 'success', title: t('Meeting deleted') })
      reload()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not delete meeting'), body: (e as Error).message })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Meetings')}
        subtitle={t('Plan team discussions, share agendas, track participants, and record meeting minutes.')}
        actions={
          <Button
            icon={<Plus className="h-4 w-4" aria-hidden />}
            onClick={() => {
              setEditing(null)
              setPrefill(null)
              setModalOpen(true)
            }}
          >
            {t('Schedule meeting')}
          </Button>
        }
      />

      <QuickCaptureMeeting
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
        <StatCard label={t('Scheduled')} value={counts.scheduled} icon={<CalendarClock className="h-5 w-5" />} tone="info" />
        <StatCard label={t('In progress')} value={counts.in_progress} icon={<Video className="h-5 w-5" />} tone="warning" />
        <StatCard label={t('Completed')} value={counts.completed} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs<FilterTab>
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: t('All'), count: counts.all },
            { value: 'scheduled', label: t('Scheduled'), count: counts.scheduled },
            { value: 'in_progress', label: t('In progress'), count: counts.in_progress },
            { value: 'completed', label: t('Completed'), count: counts.completed },
            { value: 'cancelled', label: t('Cancelled'), count: counts.cancelled },
          ]}
        />
        <div className="sm:w-64">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search meetings…')}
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
          icon={<Video className="h-5 w-5" />}
          title={t('No meetings found')}
          body={t('Schedule a meeting with an agenda, participants, and online link or room.')}
          action={
            <Button
              icon={<Plus className="h-4 w-4" aria-hidden />}
              onClick={() => {
                setEditing(null)
                setModalOpen(true)
              }}
            >
              {t('Schedule meeting')}
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((m) => {
            const busy = busyId === m.id
            return (
              <Card key={m.id} className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-fg">{m.title}</h3>
                      <Badge tone={STATUS_TONE[m.status]}>{t(STATUS_LABEL[m.status])}</Badge>
                      <Badge tone="neutral">{m.mode === 'online' ? t('Online') : t('In-person')}</Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                        {fmtDate(m.startAt, true)} – {new Date(m.endAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </span>
                      {m.mode === 'online' && m.meetingLink && (
                        <a
                          href={m.meetingLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          {t('Join meeting')}
                        </a>
                      )}
                      {m.mode === 'in_person' && m.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" aria-hidden />
                          {m.location}
                        </span>
                      )}
                    </div>

                    {m.agenda && <p className="text-sm text-muted">{m.agenda}</p>}

                    {m.participants.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Users className="h-3.5 w-3.5 text-subtle" aria-hidden />
                        {m.participants.map((p, idx) => (
                          <span key={`${p}-${idx}`} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs text-fg">
                            {p}
                          </span>
                        ))}
                      </div>
                    )}

                    {m.notes && (
                      <div className="rounded-lg bg-surface-2 p-2.5 text-xs text-muted">
                        <span className="font-semibold text-fg">{t('Minutes:')} </span>
                        {m.notes}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {m.status === 'scheduled' && (
                      <Button size="sm" variant="secondary" disabled={busy} icon={<Play className="h-3.5 w-3.5" />} onClick={() => void changeStatus(m, 'in_progress')}>
                        {t('Start')}
                      </Button>
                    )}
                    {(m.status === 'scheduled' || m.status === 'in_progress') && (
                      <Button
                        size="sm"
                        disabled={busy}
                        icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setNotesTarget(m)
                          setNotesText(m.notes || '')
                        }}
                      >
                        {t('Complete')}
                      </Button>
                    )}
                    {(m.status === 'scheduled' || m.status === 'in_progress') && (
                      <Button size="sm" variant="ghost" disabled={busy} icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => void changeStatus(m, 'cancelled')}>
                        {t('Cancel')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      icon={<Pencil className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setEditing(m)
                        setModalOpen(true)
                      }}
                    >
                      {t('Edit')}
                    </Button>
                    <Button size="sm" variant="ghost" className="text-danger hover:text-danger" disabled={busy} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => void remove(m)}>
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
        <MeetingModal
          key={editing?.id ?? prefill?.startAt ?? 'new'}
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
        open={!!notesTarget}
        onClose={() => setNotesTarget(null)}
        title={t('Complete meeting & record minutes')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setNotesTarget(null)}>
              {t('Cancel')}
            </Button>
            <Button
              onClick={() => {
                if (!notesTarget) return
                const target = notesTarget
                setNotesTarget(null)
                void changeStatus(target, 'completed', notesText.trim())
              }}
            >
              {t('Mark completed')}
            </Button>
          </div>
        }
      >
        <Textarea
          label={t('Meeting minutes / notes')}
          rows={4}
          value={notesText}
          onChange={(e) => setNotesText(e.target.value)}
          placeholder={t('Key decisions, action owners, and summary…')}
        />
      </Modal>
    </div>
  )
}

function MeetingModal({
  open,
  initial,
  prefill,
  onClose,
  onSaved,
}: {
  open: boolean
  initial: Meeting | null
  prefill: ParsedMeeting | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useT()
  const def = useMemo(() => defaultRange(), [])
  const people = useLookupStore((s) => s.people)
  const teams = useLookupStore((s) => s.teams)
  const seedParticipants = initial?.participants ?? prefill?.participants ?? []
  const [title, setTitle] = useState(initial?.title ?? prefill?.title ?? '')
  const [agenda, setAgenda] = useState(initial?.agenda ?? prefill?.agenda ?? '')
  const [mode, setMode] = useState<MeetingMode>(initial?.mode ?? prefill?.mode ?? 'online')
  const [location, setLocation] = useState(initial?.location ?? prefill?.location ?? '')
  const [participantIds, setParticipantIds] = useState<string[]>(() =>
    seedParticipants
      .map((n) => people.find((p) => p.name.toLowerCase() === n.toLowerCase())?.id ?? `ext:${n}`)
      .filter(Boolean),
  )
  const [participantsRaw, setParticipantsRaw] = useState(seedParticipants.join(', '))
  const [startLocal, setStartLocal] = useState(toLocalInput(initial?.startAt ?? prefill?.startAt ?? def.startAt))
  const [endLocal, setEndLocal] = useState(toLocalInput(initial?.endAt ?? prefill?.endAt ?? def.endAt))
  const [notes, setNotes] = useState(initial?.notes ?? prefill?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string>()

  const pickerPeople = useMemo(() => {
    const ext = participantIds
      .filter((id) => id.startsWith('ext:'))
      .map((id) => ({ id, name: id.slice(4), active: true }))
    return [...people, ...ext]
  }, [people, participantIds])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return setErr(t('Meeting title is required'))
    const startAt = fromLocalInput(startLocal)
    const endAt = fromLocalInput(endLocal)
    if (!startAt || !endAt || new Date(endAt) <= new Date(startAt)) {
      return setErr(t('End time must be after start time'))
    }
    const participants =
      people.length > 0
        ? participantIds.map((id) => (id.startsWith('ext:') ? id.slice(4) : people.find((p) => p.id === id)?.name)).filter((x): x is string => !!x)
        : participantsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
    const body: UpsertMeetingBody = {
      title: title.trim(),
      agenda: agenda.trim() || null,
      mode,
      location: mode === 'in_person' ? location.trim() || null : null,
      participants,
      startAt,
      endAt,
      notes: notes.trim() || null,
    }
    setSaving(true)
    setErr(undefined)
    try {
      if (initial) await meetingsApi.update(initial.id, body)
      else await meetingsApi.create(body)
      toast({ kind: 'success', title: initial ? t('Meeting updated') : t('Meeting scheduled') })
      onSaved()
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? t('Edit meeting') : t('Schedule meeting')} size="lg">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <Input label={t('Meeting title')} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('e.g. Q4 Product Roadmap Sync')} />
        <Textarea label={t('Agenda')} rows={2} value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder={t('Topics to discuss and goals…')} />

        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-fg">{t('Meeting format')}</span>
          <Segmented<MeetingMode>
            label={t('Meeting format')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'online', label: t('Online') },
              { value: 'in_person', label: t('In-person') },
            ]}
          />
        </div>

        {mode === 'in_person' && (
          <Input label={t('Location / Room')} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t('e.g. Conference Room 2B')} />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input type="datetime-local" label={t('Start time')} required value={startLocal} onChange={(e) => setStartLocal(e.target.value)} />
          <Input type="datetime-local" label={t('End time')} required value={endLocal} onChange={(e) => setEndLocal(e.target.value)} />
        </div>

        {people.length > 0 ? (
          <AssigneePicker
            label={t('Participants')}
            people={pickerPeople}
            teams={teams}
            value={participantIds}
            onChange={setParticipantIds}
          />
        ) : (
          <Input
            label={t('Participants')}
            value={participantsRaw}
            onChange={(e) => setParticipantsRaw(e.target.value)}
            placeholder={t('Comma-separated names, e.g. Rahul Verma, Anita Desai')}
          />
        )}

        {initial && <Textarea label={t('Minutes / notes')} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}

        {err && <p className={cn('text-sm text-danger')}>{err}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {initial ? t('Save changes') : t('Schedule meeting')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
