import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { differenceInCalendarDays } from 'date-fns'
import { ArrowRight, Check, Hourglass, Quote, X } from 'lucide-react'
import type { ExtensionStatus } from '@/types/models'
import { extensionApi, type ExtensionWithTask } from '@/api/services'
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton, Tabs, Textarea } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { PriorityBadge, StatusBadge } from '@/components/tasks/TaskBits'
import { useAsync } from '@/hooks/useAsync'
import { fmtDate, fmtRelative, fromLocalInput, toLocalInput } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { errorFields, errorMessage } from './shared'
import { useT } from '@/i18n'

export default function ExtensionApprovalsPage() {
  const { t } = useT()
  const [tab, setTab] = useState<ExtensionStatus>('pending')
  const { data, error, loading, reload } = useAsync(() => extensionApi.list({ status: ['pending', 'approved', 'rejected'] }), [])
  const { people, load } = useLookupStore()
  const [decide, setDecide] = useState<{ ext: ExtensionWithTask; decision: 'approved' | 'rejected' }>()

  useEffect(() => {
    void load()
  }, [load])

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0 }
    data?.forEach((e) => c[e.status]++)
    return c
  }, [data])
  const list = (data ?? []).filter((e) => e.status === tab)

  return (
    <div>
      <PageHeader title={t('Extension approvals')} subtitle={t('Review requests from employees for more time on their tasks')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'pending', label: t('Pending'), count: counts.pending },
          { value: 'approved', label: t('Approved'), count: counts.approved },
          { value: 'rejected', label: t('Rejected'), count: counts.rejected },
        ]}
      />
      <div className="mt-4">
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data && loading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-48" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <Card>
            <EmptyState icon={<Hourglass className="h-5 w-5" />} title={tab === 'pending' ? t('No pending requests') : (tab === 'approved' ? t('No approved requests') : t('No rejected requests'))} body={tab === 'pending' ? t('You are all caught up.') : undefined} />
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {list.map((e) => (
              <RequestCard
                key={e.id}
                ext={e}
                requesterColor={people.find((p) => p.id === e.requestedBy)?.avatarColor}
                deciderName={people.find((p) => p.id === e.decidedBy)?.name}
                onApprove={() => setDecide({ ext: e, decision: 'approved' })}
                onReject={() => setDecide({ ext: e, decision: 'rejected' })}
              />
            ))}
          </div>
        )}
      </div>
      <DecisionModal
        state={decide}
        onClose={() => setDecide(undefined)}
        onDone={() => {
          setDecide(undefined)
          void reload()
          useTaskStore.getState().bump()
        }}
      />
    </div>
  )
}

function plusDays(from?: string, to?: string) {
  if (!from || !to) return undefined
  return differenceInCalendarDays(new Date(to), new Date(from))
}

function RequestCard({ ext, requesterColor, deciderName, onApprove, onReject }: { ext: ExtensionWithTask; requesterColor?: string; deciderName?: string; onApprove: () => void; onReject: () => void }) {
  const { t } = useT()
  const days = plusDays(ext.currentDueAt, ext.requestedDueAt)
  return (
    <Card className="flex flex-col">
      <div className="flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <Link to={`/app/tasks/${ext.task.id}`} className="min-w-0 hover:underline">
            {ext.task.number && <span className="block text-xs font-semibold tracking-wide text-subtle">{ext.task.number}</span>}
            <span className="font-medium text-fg">{ext.task.title}</span>
          </Link>
          <div className="flex gap-1.5">
            <PriorityBadge priority={ext.task.priority} />
            <StatusBadge status={ext.task.status} />
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Avatar name={ext.requesterName} color={requesterColor} size={28} />
          <span className="font-medium text-fg">{ext.requesterName}</span>
          <span className="text-xs text-subtle">{t('requested {when}', { when: fmtRelative(ext.createdAt) })}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
          <span className="text-muted">{ext.currentDueAt ? fmtDate(ext.currentDueAt, true) : t('No deadline')}</span>
          <ArrowRight className="h-4 w-4 text-subtle" aria-label={t('Requested new due date')} />
          <span className="font-medium text-fg">{fmtDate(ext.requestedDueAt, true)}</span>
          {days !== undefined && days > 0 && <Badge tone="warning">{t('{count, plural, one {+# day} other {+# days}}', { count: days })}</Badge>}
        </div>
        <blockquote className="flex gap-2 border-s-2 border-border-strong ps-3 text-sm text-muted italic">
          <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden />
          {ext.reason}
        </blockquote>
        {ext.status !== 'pending' && (
          <div className={ext.status === 'approved' ? 'rounded-lg bg-success-soft p-3 text-sm' : 'rounded-lg bg-danger-soft p-3 text-sm'}>
            <p className={ext.status === 'approved' ? 'font-medium text-success' : 'font-medium text-danger'}>
              {ext.status === 'approved'
                ? t('Approved by {name} · {date}', { name: deciderName ?? t('an approver'), date: fmtDate(ext.decidedAt, true) })
                : t('Rejected by {name} · {date}', { name: deciderName ?? t('an approver'), date: fmtDate(ext.decidedAt, true) })}
            </p>
            {ext.decisionNote && <p className="mt-1 text-fg">{ext.decisionNote}</p>}
          </div>
        )}
      </div>
      {ext.status === 'pending' && (
        <div className="mt-auto flex justify-end gap-2 border-t border-border px-5 py-3">
          <Button size="sm" variant="outline" icon={<X className="h-4 w-4" />} onClick={onReject}>
            {t('Reject')}</Button>
          <Button size="sm" variant="success" icon={<Check className="h-4 w-4" />} onClick={onApprove}>
            {t('Approve')}</Button>
        </div>
      )}
    </Card>
  )
}

function DecisionModal({ state, onClose, onDone }: { state?: { ext: ExtensionWithTask; decision: 'approved' | 'rejected' }; onClose: () => void; onDone: () => void }) {
  const { t } = useT()
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (state) {
      setDate(toLocalInput(state.ext.requestedDueAt))
      setNote('')
      setErrors({})
    }
  }, [state])

  if (!state) return null
  const approve = state.decision === 'approved'

  async function submit() {
    if (!state) return
    const e: Record<string, string> = {}
    if (!approve && !note.trim()) e.note = t('Explain why the request is rejected')
    if (approve && !date) e.approvedDueAt = t('Pick a deadline')
    if (approve && date && state.ext.currentDueAt && new Date(date) <= new Date(state.ext.currentDueAt)) e.approvedDueAt = t('Must be after the current deadline')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await extensionApi.decide(state.ext.id, { decision: state.decision, note: note.trim() || undefined, approvedDueAt: approve ? fromLocalInput(date) : undefined })
      toast({ kind: 'success', title: approve ? t('Extension approved') : t('Extension rejected'), body: t('{name} has been notified.', { name: state.ext.requesterName }) })
      onDone()
    } catch (err) {
      setErrors(errorFields(err))
      toast({ kind: 'error', title: t('Could not save decision'), body: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={approve ? t('Approve extension') : t('Reject extension')}
      description={state.ext.task.number ? t('{number} · {title}', { number: state.ext.task.number, title: state.ext.task.title }) : state.ext.task.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button variant={approve ? 'success' : 'danger'} loading={busy} onClick={submit}>
            {approve ? t('Approve') : t('Reject')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {approve ? (
          <Input
            label={t('New deadline')}
            type="datetime-local"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            error={errors.approvedDueAt}
            hint={t('Requested: {date}. You can approve a different date.', { date: fmtDate(state.ext.requestedDueAt, true) })}
          />
        ) : (
          <p className="text-sm text-muted">{t('The current deadline stays in place. The requester sees your note.')}</p>
        )}
        <Textarea label={approve ? t('Note (optional)') : t('Reason for rejection')} required={!approve} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} />
      </div>
    </Modal>
  )
}
