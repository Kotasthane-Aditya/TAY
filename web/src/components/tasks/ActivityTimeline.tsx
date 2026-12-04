import type { ComponentType } from 'react'
import {
  AlarmClock,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  CircleDot,
  Hourglass,
  MessageSquare,
  Paperclip,
  Pencil,
  PlusCircle,
  Repeat2,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  UserPlus,
  type LucideProps,
} from 'lucide-react'
import type { ActivityEntry, ActivityType } from '@/types/models'
import { cn, fmtDate, fmtRelative, STATUS_LABEL } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { useT } from '@/i18n'

const ICONS: Record<ActivityType, { icon: ComponentType<LucideProps>; tone: string }> = {
  created: { icon: PlusCircle, tone: 'bg-brand-soft text-brand-strong' },
  updated: { icon: Pencil, tone: 'bg-surface-2 text-muted' },
  status_changed: { icon: ArrowRightLeft, tone: 'bg-info-soft text-info' },
  deadline_changed: { icon: CalendarClock, tone: 'bg-warning-soft text-warning' },
  snoozed: { icon: AlarmClock, tone: 'bg-surface-2 text-muted' },
  assigned: { icon: UserPlus, tone: 'bg-brand-soft text-brand-strong' },
  extension_requested: { icon: Hourglass, tone: 'bg-warning-soft text-warning' },
  extension_approved: { icon: ThumbsUp, tone: 'bg-success-soft text-success' },
  extension_rejected: { icon: ThumbsDown, tone: 'bg-danger-soft text-danger' },
  completed: { icon: CheckCircle2, tone: 'bg-success-soft text-success' },
  carried_forward: { icon: Repeat2, tone: 'bg-warning-soft text-warning' },
  escalated: { icon: ShieldAlert, tone: 'bg-danger-soft text-danger' },
  follow_up: { icon: AlarmClock, tone: 'bg-info-soft text-info' },
  comment: { icon: MessageSquare, tone: 'bg-surface-2 text-fg' },
  attachment: { icon: Paperclip, tone: 'bg-surface-2 text-muted' },
}

/** Renders a meta value: ISO dates become friendly dates, status keys become labels. */
function metaValue(v?: string) {
  if (!v) return '—'
  if (v in STATUS_LABEL) return STATUS_LABEL[v as keyof typeof STATUS_LABEL]
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDate(v, true)
  return v
}

export function ActivityTimeline({ entries, empty, showMeta = true }: { entries: ActivityEntry[]; empty?: string; showMeta?: boolean }) {
  const { t } = useT()
  const person = useLookupStore((s) => s.person)
  if (!entries.length) return <p className="py-8 text-center text-sm text-subtle">{empty ?? t('No activity yet.')}</p>
  return (
    <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:start-4 before:w-px before:bg-border">
      {entries.map((a) => {
        const { icon: Icon, tone } = ICONS[a.type] ?? { icon: CircleDot, tone: 'bg-surface-2 text-muted' }
        const actor = person(a.actorId)?.name ?? (a.actorId === 'system' || !a.actorId ? t('System') : t('Someone'))
        const hasMeta = showMeta && a.meta && (a.meta.from || a.meta.to || a.meta.reason)
        return (
          <li key={a.id} className="relative flex gap-3">
            <span className={cn('relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-surface', tone)}>
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className="text-sm text-fg">
                <span className="font-medium">{actor}</span> <span className={a.type === 'comment' ? 'text-fg' : 'text-muted'}>{a.type === 'comment' ? t('commented') : t(a.message)}</span>
              </p>
              {a.type === 'comment' && <p className="mt-1 rounded-lg bg-surface-2 px-3 py-2 text-sm whitespace-pre-wrap text-fg">{a.message}</p>}
              {hasMeta && a.type !== 'comment' && (
                <div className="mt-1 space-y-0.5 text-xs text-muted">
                  {(a.meta!.from || a.meta!.to) && (
                    <p>
                      <span className="line-through decoration-subtle">{metaValue(a.meta!.from)}</span> → <span className="font-medium text-fg">{metaValue(a.meta!.to)}</span>
                    </p>
                  )}
                  {a.meta!.reason && <p className="italic">“{a.meta!.reason}”</p>}
                </div>
              )}
              <time dateTime={a.at} title={fmtDate(a.at, true)} className="mt-0.5 block text-xs text-subtle">
                {fmtRelative(a.at)}
              </time>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
