import { useEffect, useState } from 'react'
import { AlarmClock, AlertOctagon, BellRing, CalendarClock, Mail, MessageSquare, PenLine, Smartphone, UserPlus } from 'lucide-react'
import type { NotificationChannel, NotificationEvent, NotificationRule } from '@/types/models'
import { orgApi } from '@/api/services'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Select, Skeleton, Switch } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { toast } from '@/store/uiStore'
import { errorFields, errorMessage } from './shared'
import { useT, tx } from '@/i18n'

type EventMeta = { event: NotificationEvent; label: string; description: string; icon: React.ReactNode; lead?: boolean; escalation?: boolean }
const EVENTS: EventMeta[] = [
  { event: 'task_assigned', label: tx('Task assigned'), description: tx('When a task is assigned or reassigned to someone.'), icon: <UserPlus className="h-5 w-5" /> },
  { event: 'task_updated', label: tx('Task updated'), description: tx('When a task’s details, status or deadline change.'), icon: <PenLine className="h-5 w-5" /> },
  { event: 'deadline_approaching', label: tx('Deadline approaching'), description: tx('Reminds assignees before a task is due.'), icon: <CalendarClock className="h-5 w-5" />, lead: true },
  { event: 'follow_up_due', label: tx('Follow-up due'), description: tx('Reminds the owner before a scheduled follow-up.'), icon: <AlarmClock className="h-5 w-5" />, lead: true },
  { event: 'task_overdue', label: tx('Overdue & escalation'), description: tx('Alerts when a task passes its deadline, then escalates if still open.'), icon: <AlertOctagon className="h-5 w-5" />, escalation: true },
]

const CHANNELS: { value: NotificationChannel; label: string; icon: React.ReactNode }[] = [
  { value: 'push', label: tx('Push'), icon: <Smartphone className="h-4 w-4" /> },
  { value: 'email', label: tx('Email'), icon: <Mail className="h-4 w-4" /> },
  { value: 'sms', label: 'SMS', icon: <MessageSquare className="h-4 w-4" /> },
]
const LEADS = [
  { value: 15, label: tx('15 minutes before') },
  { value: 60, label: tx('1 hour before') },
  { value: 240, label: tx('4 hours before') },
  { value: 1440, label: tx('1 day before') },
  { value: 2880, label: tx('2 days before') },
]
const ESCALATE_HOURS = [4, 12, 24, 48, 72]

export default function NotificationRulesPage() {
  const { t } = useT()
  const { data, error, loading, reload, setData } = useAsync(() => orgApi.rules(), [])
  const order = (e: NotificationEvent) => EVENTS.findIndex((x) => x.event === e)
  const rules = [...(data ?? [])].sort((a, b) => order(a.event) - order(b.event))

  return (
    <div>
      <PageHeader title={t('Notification rules')} subtitle={t('Decide who gets notified, how, and when tasks escalate')} />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-52" />
          ))}
        </div>
      ) : rules.length === 0 ? (
        <Card>
          <EmptyState icon={<BellRing className="h-5 w-5" />} title={t('No notification rules configured')} />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rules.map((r) => (
            <RuleCard key={r.id} rule={r} onSaved={(saved) => setData((data ?? []).map((x) => (x.id === saved.id ? saved : x)))} />
          ))}
        </div>
      )}
    </div>
  )
}

function RuleCard({ rule, onSaved }: { rule: NotificationRule; onSaved: (r: NotificationRule) => void }) {
  const { t } = useT()
  const meta: EventMeta = EVENTS.find((e) => e.event === rule.event) ?? { event: rule.event, label: rule.event, description: '', icon: <BellRing className="h-5 w-5" /> }
  const [draft, setDraft] = useState<NotificationRule>(rule)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => setDraft(rule), [rule])

  const dirty =
    draft.enabled !== rule.enabled ||
    draft.leadMinutes !== rule.leadMinutes ||
    draft.escalateAfterHours !== rule.escalateAfterHours ||
    draft.escalateTo !== rule.escalateTo ||
    draft.channels.length !== rule.channels.length ||
    draft.channels.some((c) => !rule.channels.includes(c))

  const toggleChannel = (c: NotificationChannel) => {
    setErrors({})
    setDraft((d) => ({ ...d, channels: d.channels.includes(c) ? d.channels.filter((x) => x !== c) : [...d.channels, c] }))
  }

  async function save() {
    if (draft.enabled && !draft.channels.length) return setErrors({ channels: t('Pick at least one channel') })
    setBusy(true)
    try {
      const { id: _id, orgId: _org, ...body } = draft
      const saved = await orgApi.updateRule(rule.id, body)
      toast({ kind: 'success', title: t('Rule saved: {label}', { label: t(meta.label) }) })
      onSaved(saved)
    } catch (e) {
      setErrors(errorFields(e))
      toast({ kind: 'error', title: t('Could not save rule'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  const leadOptions = [
    ...(LEADS.some((l) => l.value === draft.leadMinutes) ? [] : [{ value: draft.leadMinutes, label: t('{count, plural, one {# minute before} other {# minutes before}}', { count: draft.leadMinutes }) }]),
    ...LEADS.map((l) => ({ value: l.value, label: t(l.label) })),
  ]

  return (
    <Card className={cn('flex flex-col', dirty && 'border-brand')}>
      <div className="flex items-start gap-3 p-5 pb-4">
        <span className={cn('rounded-xl p-2.5', draft.enabled ? 'bg-brand-soft text-brand-strong' : 'bg-surface-2 text-subtle')}>{meta.icon}</span>
        <div className="min-w-0 flex-1">
          <Switch label={t(meta.label)} description={meta.description ? t(meta.description) : ''} checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />
        </div>
      </div>
      <div className={cn('flex flex-1 flex-col gap-4 border-t border-border px-5 py-4', !draft.enabled && 'opacity-60')}>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-fg">{t('Channels')}</legend>
          <div className="flex flex-wrap gap-2">
            {CHANNELS.map((c) => {
              const on = draft.channels.includes(c.value)
              return (
                <label key={c.value} className={cn('inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors', on ? 'border-brand bg-brand-soft text-fg' : 'border-border text-muted hover:text-fg')}>
                  <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={on} disabled={!draft.enabled} onChange={() => toggleChannel(c.value)} />
                  {c.icon}
                  {t(c.label)}
                </label>
              )
            })}
          </div>
          {errors.channels && (
            <p className="mt-1.5 text-xs text-danger" role="alert">
              {errors.channels}
            </p>
          )}
        </fieldset>
        {meta.lead && (
          <Select
            label={t('Send')}
            value={String(draft.leadMinutes)}
            disabled={!draft.enabled}
            onChange={(e) => setDraft({ ...draft, leadMinutes: Number(e.target.value) })}
            options={leadOptions.map((l) => ({ value: String(l.value), label: l.label }))}
            wrapperClassName="sm:max-w-60"
          />
        )}
        {meta.escalation && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label={t('Escalate after')}
              value={String(draft.escalateAfterHours ?? 24)}
              disabled={!draft.enabled}
              onChange={(e) => setDraft({ ...draft, escalateAfterHours: Number(e.target.value) })}
              options={ESCALATE_HOURS.map((h) => ({ value: String(h), label: t('{count, plural, one {# hour overdue} other {# hours overdue}}', { count: h }) }))}
            />
            <Select
              label={t('Escalate to')}
              value={draft.escalateTo ?? 'manager'}
              disabled={!draft.enabled}
              onChange={(e) => setDraft({ ...draft, escalateTo: e.target.value as 'manager' | 'admin' })}
              options={[
                { value: 'manager', label: t('Assignee’s manager') },
                { value: 'admin', label: t('Organisation admins') },
              ]}
            />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
        {dirty ? <Badge tone="warning">{t('Unsaved changes')}</Badge> : <span className="text-xs text-subtle">{rule.enabled ? t('Active') : t('Off')}</span>}
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty || busy}
            onClick={() => {
              setDraft(rule)
              setErrors({})
            }}
          >
            {t('Reset')}</Button>
          <Button size="sm" disabled={!dirty} loading={busy} onClick={save}>
            {t('Save')}</Button>
        </div>
      </div>
    </Card>
  )
}
