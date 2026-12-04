import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { AlertTriangle, CheckCircle2, Cloud, CloudOff, FileAudio, GitMerge, Info, RefreshCw, RotateCcw, Server, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Switch } from '@/components/ui/primitives'
import { fmtDate, fmtRelative, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format'
import { isTaskKind, TASK_KIND_LABEL } from '@/lib/taskKind'
import { localDb, type IntakeDraft, type OutboxItem } from '@/offline/db'
import { syncEngine } from '@/offline/syncEngine'
import { useIntakeStore } from '@/store/intakeStore'
import { useSyncStore } from '@/store/syncStore'
import { toast } from '@/store/uiStore'
import { t, useT, tx } from '@/i18n'

const STATUS_TONE: Record<OutboxItem['status'], 'neutral' | 'info' | 'danger' | 'warning'> = {
  queued: 'neutral',
  syncing: 'info',
  failed: 'danger',
  conflict: 'warning',
}

const FIELD_LABEL: Record<string, string> = {
  title: tx('Title'),
  description: tx('Description'),
  categoryId: tx('Category'),
  tags: tx('Tags'),
  priority: tx('Priority'),
  status: tx('Status'),
  dueAt: tx('Due'),
  reminderAt: tx('Reminder'),
  assigneeIds: tx('Assignees'),
  kind: tx('Task kind'),
  changeReason: tx('Reason'),
  note: tx('Note'),
  target: tx('Snooze target'),
  until: tx('Until'),
}

const STATUS_TEXT: Record<OutboxItem['status'], string> = { queued: tx('queued'), syncing: tx('syncing'), failed: tx('failed'), conflict: tx('conflict') }

// Called while a component that uses useT() renders, so the global translator reads the current language.
function fmtValue(key: string, v: unknown): string {
  if (v === null) return t('(cleared)')
  if (v === undefined || v === '') return '—'
  if (Array.isArray(v)) return v.length ? v.join(', ') : t('(none)')
  if (typeof v === 'string' && (key.endsWith('At') || key === 'until')) return fmtDate(v, true)
  if (key === 'priority' && typeof v === 'string') return PRIORITY_LABEL[v as keyof typeof PRIORITY_LABEL] ?? v
  if (key === 'status' && typeof v === 'string') return STATUS_LABEL[v as keyof typeof STATUS_LABEL] ?? v
  if (key === 'kind' && typeof v === 'string' && isTaskKind(v)) return t(TASK_KIND_LABEL[v])
  return String(v)
}

/** "2 tasks & 1 expense" in the interface language (the intake store's reviewSummary is English-only). */
function reviewText(tasks: number, expenses: number, dates = 0) {
  const parts = [
    tasks > 0 || (!expenses && !dates) ? t('{count, plural, one {# task} other {# tasks}}', { count: tasks }) : '',
    expenses > 0 ? t('{count, plural, one {# expense} other {# expenses}}', { count: expenses }) : '',
    dates > 0 ? t('{count, plural, one {# date} other {# dates}}', { count: dates }) : '',
  ].filter(Boolean)
  if (parts.length === 3) return t('{a}, {b} & {c}', { a: parts[0], b: parts[1], c: parts[2] })
  if (parts.length === 2) return t('{a} & {b}', { a: parts[0], b: parts[1] })
  return parts[0]
}

function opFields(item: OutboxItem): [string, unknown][] {
  if (!('body' in item.op)) return []
  return Object.entries(item.op.body as unknown as Record<string, unknown>).filter(([k]) => k !== 'version' && k !== 'clientId' && k !== 'proofAttachmentIds' && k !== 'extraction')
}

export default function SyncCenterPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const online = useSyncStore((s) => s.online)
  const simulatedOffline = useSyncStore((s) => s.simulatedOffline)
  const setSimulatedOffline = useSyncStore((s) => s.setSimulatedOffline)
  const flushing = useSyncStore((s) => s.flushing)
  const items = useSyncStore((s) => s.items)
  const drafts = useSyncStore((s) => s.drafts)
  const lastSyncAt = useSyncStore((s) => s.lastSyncAt)
  const syncNow = useSyncStore((s) => s.syncNow)

  const [confirm, setConfirm] = useState<{ kind: 'outbox'; seq: number; label: string } | { kind: 'draft'; id: string } | null>(null)
  const [busySeq, setBusySeq] = useState<number>()

  const queue = useMemo(() => items.filter((i) => i.status !== 'conflict'), [items])
  const conflicts = useMemo(() => items.filter((i) => i.status === 'conflict'), [items])
  const awaiting = useMemo(() => drafts.filter((d) => d.status === 'awaiting_extraction'), [drafts])
  const ready = useMemo(() => drafts.filter((d) => d.status === 'ready_for_review'), [drafts])
  const failedDrafts = useMemo(() => drafts.filter((d) => d.status === 'failed'), [drafts])

  const runSync = async () => {
    try {
      await syncNow()
    } catch (e) {
      toast({ kind: 'error', title: t('Sync failed'), body: (e as Error).message })
    }
  }

  const resolve = async (seq: number, side: 'mine' | 'server') => {
    setBusySeq(seq)
    try {
      if (side === 'mine') await syncEngine.keepMine(seq)
      else await syncEngine.useServer(seq)
      await useSyncStore.getState().refresh()
      toast({ kind: 'success', title: side === 'mine' ? t('Your change was re-applied') : t('Server version kept') })
    } catch (e) {
      toast({ kind: 'error', title: t('Couldn’t resolve conflict'), body: (e as Error).message })
    } finally {
      setBusySeq(undefined)
    }
  }

  const doConfirm = async () => {
    const c = confirm
    setConfirm(null)
    if (!c) return
    if (c.kind === 'outbox') await syncEngine.discard(c.seq)
    else await localDb.drafts.delete(c.id)
    await useSyncStore.getState().refresh()
  }

  const review = (d: IntakeDraft) => {
    useIntakeStore.getState().loadDraft(d)
    navigate('/app/capture/review')
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <PageHeader title={t('Sync Center')} subtitle={t('Changes made offline wait here until they reach the server.')} />

      {/* Status */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3" role="status" aria-live="polite">
            <span className={online ? 'rounded-xl bg-success-soft p-2.5 text-success' : 'rounded-xl bg-warning-soft p-2.5 text-warning'}>
              {online ? <Cloud className="h-5 w-5" aria-hidden /> : <CloudOff className="h-5 w-5" aria-hidden />}
            </span>
            <div>
              <p className="font-semibold text-fg">
                {online ? t('Online') : t('Offline')}
                {flushing && <span className="ml-2 text-sm font-normal text-muted">{t('Syncing…')}</span>}
              </p>
              <p className="text-xs text-subtle">{lastSyncAt ? t('Last synced {relative}', { relative: fmtRelative(lastSyncAt) }) : t('Not synced this session')}</p>
            </div>
          </div>
          <Button onClick={() => void runSync()} disabled={!online} loading={flushing} icon={<RefreshCw className="h-4 w-4" aria-hidden />}>
            {t('Sync now')}</Button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: t('Queued'), value: queue.length },
            { label: t('Conflicts'), value: conflicts.length },
            { label: t('Awaiting AI'), value: awaiting.length },
            { label: t('To review'), value: ready.length },
          ].map((s) => (
            <div key={s.label} className="rounded-lg bg-surface-2 px-3 py-2">
              <dt className="text-xs text-subtle">{s.label}</dt>
              <dd className="text-lg font-semibold text-fg tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 border-t border-border pt-4">
          <Switch checked={simulatedOffline} onChange={setSimulatedOffline} label={t('Simulate offline (testing)')} description={t('Queue changes locally as if the network were down.')} />
        </div>
      </Card>

      {/* Conflicts */}
      {conflicts.length > 0 && (
        <Card>
          <CardHeader title={t('Conflicts ({length})', { length: conflicts.length })} subtitle={t('The task changed on the server after you edited it offline. Choose which version wins.')} />
          <ul className="divide-y divide-border">
            {conflicts.map((item) => {
              const server = item.serverCopy
              return (
                <li key={item.seq} className="flex flex-col gap-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-warning" aria-hidden />
                    <span className="font-medium text-fg">{t(item.label)}</span>
                    <span className="text-xs text-subtle">{fmtRelative(item.createdAt)}</span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <section className="rounded-lg border border-brand/40 bg-brand-soft p-3" aria-label={t('Your change')}>
                      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
                        <UserRound className="h-4 w-4" aria-hidden />
                        {t('Your change')}
                      </h3>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                        {opFields(item).map(([k, v]) => (
                          <div key={k} className="contents">
                            <dt className="text-subtle">{FIELD_LABEL[k] ? t(FIELD_LABEL[k]) : k}</dt>
                            <dd className="min-w-0 break-words text-fg">{fmtValue(k, v)}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                    <section className="rounded-lg border border-border bg-surface-2 p-3" aria-label={t('Current on server')}>
                      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-fg">
                        <Server className="h-4 w-4" aria-hidden />
                        {t('Current on server')}
                      </h3>
                      {server ? (
                        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                          {(
                            [
                              ['title', server.title],
                              ['status', server.status],
                              ['dueAt', server.dueAt],
                              ['priority', server.priority],
                              ['version', server.version],
                              ['updatedAt', server.updatedAt],
                            ] as [string, unknown][]
                          ).map(([k, v]) => (
                            <div key={k} className="contents">
                              <dt className="text-subtle">{k === 'version' ? t('Version') : k === 'updatedAt' ? t('Updated') : (FIELD_LABEL[k] ? t(FIELD_LABEL[k]) : k)}</dt>
                              <dd className="min-w-0 break-words text-fg">{fmtValue(k, v)}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="text-sm text-subtle">{t('Server copy unavailable.')}</p>
                      )}
                    </section>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button size="sm" variant="secondary" onClick={() => void resolve(item.seq!, 'server')} disabled={busySeq === item.seq} icon={<Server className="h-4 w-4" aria-hidden />}>
                      {t('Use server version')}</Button>
                    <Button size="sm" onClick={() => void resolve(item.seq!, 'mine')} loading={busySeq === item.seq} disabled={!online} icon={<GitMerge className="h-4 w-4" aria-hidden />}>
                      {t('Keep my change')}</Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      {/* Outbox */}
      <Card>
        <CardHeader title={t('Outbox')} subtitle={t('Processed in order, oldest first.')} />
        {queue.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="h-6 w-6" aria-hidden />} title={t('Everything is synced')} body={t('Changes you make offline will appear here until they reach the server.')} />
        ) : (
          <ul className="divide-y divide-border">
            {queue.map((item) => (
              <li key={item.seq} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-fg">{t(item.label)}</span>
                    <Badge tone={STATUS_TONE[item.status]}>{t(STATUS_TEXT[item.status])}</Badge>
                  </div>
                  <p className="text-xs text-subtle">
                    {fmtRelative(item.createdAt)} · {t('{count, plural, one {# attempt} other {# attempts}}', { count: item.attempts })}
                  </p>
                  {item.lastError && <p className="mt-0.5 text-xs text-danger">{t(item.lastError)}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void runSync()} disabled={!online || flushing || item.status === 'syncing'} icon={<RotateCcw className="h-4 w-4" aria-hidden />}>
                    {t('Retry')}</Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger hover:text-danger"
                    disabled={item.status === 'syncing'}
                    onClick={() => setConfirm({ kind: 'outbox', seq: item.seq!, label: item.label })}
                    icon={<Trash2 className="h-4 w-4" aria-hidden />}
                  >
                    {t('Discard')}</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Drafts */}
      <Card>
        <CardHeader title={t('Voice & text captures')} subtitle={t('AI output is never saved without your review.')} />
        {drafts.length === 0 ? (
          <EmptyState icon={<FileAudio className="h-6 w-6" aria-hidden />} title={t('No pending captures')} body={t('Captures made offline are extracted when you reconnect, then wait here for review.')} />
        ) : (
          <ul className="divide-y divide-border">
            {[...ready, ...awaiting, ...failedDrafts].map((d) => (
              <li key={d.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <p className="truncate text-sm text-fg">“{d.transcript}”</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-subtle">
                    <span>
                      {d.source === 'voice' ? t('Voice') : t('Text')} · {fmtRelative(d.createdAt)}
                    </span>
                    {d.status === 'awaiting_extraction' && <Badge tone="neutral">{t('Will process when online')}</Badge>}
                    {d.status === 'ready_for_review' && <Badge tone="brand">{t('{summary} ready for review', { summary: reviewText(d.extraction?.candidates.length ?? 0, d.extraction?.expenses?.length ?? 0, d.extraction?.celebrations?.length ?? 0) })}</Badge>}
                    {d.status === 'failed' && <Badge tone="danger">{t('Failed')}</Badge>}
                  </p>
                  {d.status === 'failed' && d.error && <p className="mt-0.5 text-xs text-danger">{t(d.error)}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  {d.status === 'ready_for_review' && (
                    <Button size="sm" onClick={() => review(d)}>
                      {t('Review')}</Button>
                  )}
                  {d.status === 'failed' && (
                    <Button size="sm" variant="ghost" className="text-danger hover:text-danger" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirm({ kind: 'draft', id: d.id })}>
                      {t('Delete')}</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Policy */}
      <Card className="p-4 sm:p-5">
        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
          <ShieldCheck className="h-4 w-4 text-info" aria-hidden />
          {t('How conflicts are handled')}
        </h2>
        <ul className="flex flex-col gap-1.5 text-sm text-muted">
          <li className="flex gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
            {t('New tasks carry a client id, so retrying a create never makes a duplicate.')}
          </li>
          <li className="flex gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
            {t('Edits include the version you started from; the server rejects them if the task has changed since.')}
          </li>
          <li className="flex gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
            {t('Conflicts are never overwritten silently — you choose which version wins.')}
          </li>
        </ul>
      </Card>

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => void doConfirm()}
        title={confirm?.kind === 'draft' ? t('Delete this capture?') : t('Discard this change?')}
        body={confirm?.kind === 'outbox' ? t('“{label}” will be removed from the queue and never sent to the server.', { label: confirm.label }) : t('The captured transcript will be deleted from this device.')}
        confirmLabel={confirm?.kind === 'draft' ? t('Delete') : t('Discard')}
        danger
      />
    </div>
  )
}
