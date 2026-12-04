import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { isToday, isYesterday } from 'date-fns'
import { AlarmClock, AlertOctagon, Bell, Cake, BellOff, CalendarClock, CheckCheck, Hourglass, Info, PencilLine, UserPlus, WifiOff, type LucideIcon } from 'lucide-react'
import { Button, Card, EmptyState, ErrorState, PageHeader, PageLoader, Segmented } from '@/components/ui/primitives'
import { notificationApi } from '@/api/services'
import { ApiError } from '@/api/http'
import type { AppNotification } from '@/types/models'
import { useAsync } from '@/hooks/useAsync'
import { toast } from '@/store/uiStore'
import { cn, fmtPattern, fmtRelative } from '@/lib/format'
import { useT, tx } from '@/i18n'

const TYPE_META: Record<AppNotification['type'], { icon: LucideIcon; tone: string; label: string }> = {
  task_assigned: { icon: UserPlus, tone: 'bg-brand-soft text-brand-strong', label: tx('Task assigned') },
  task_updated: { icon: PencilLine, tone: 'bg-info-soft text-info', label: tx('Task updated') },
  deadline_approaching: { icon: AlarmClock, tone: 'bg-warning-soft text-warning', label: tx('Deadline approaching') },
  follow_up_due: { icon: CalendarClock, tone: 'bg-info-soft text-info', label: tx('Follow-up due') },
  task_overdue: { icon: AlertOctagon, tone: 'bg-danger-soft text-danger', label: tx('Overdue') },
  extension: { icon: Hourglass, tone: 'bg-warning-soft text-warning', label: tx('Extension') },
  system: { icon: Info, tone: 'bg-surface-2 text-muted', label: tx('System') },
}

type Filter = 'all' | 'unread'

// Group ids (not labels): the label is translated where it is shown.
const GROUP_LABEL = { today: tx('Today'), yesterday: tx('Yesterday'), earlier: tx('Earlier') } as const
type Group = keyof typeof GROUP_LABEL
function groupOf(iso: string): Group {
  const d = new Date(iso)
  return isToday(d) ? 'today' : isYesterday(d) ? 'yesterday' : 'earlier'
}

export default function NotificationsPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const { data, error, loading, reload, setData } = useAsync(() => notificationApi.list(), [])
  const [filter, setFilter] = useState<Filter>('all')
  const [markingAll, setMarkingAll] = useState(false)

  // Keep the open feed fresh: refetch every minute while visible and when the tab regains focus.
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && void reload()
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [reload])

  const list = data ?? []
  const unread = list.filter((n) => !n.read).length

  const groups = useMemo(() => {
    const visible = (data ?? []).filter((n) => filter === 'all' || !n.read)
    const out: { label: Group; items: AppNotification[] }[] = []
    for (const n of visible) {
      const label = groupOf(n.at)
      let g = out.find((x) => x.label === label)
      if (!g) out.push((g = { label, items: [] }))
      g.items.push(n)
    }
    const order: Group[] = ['today', 'yesterday', 'earlier']
    return out.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label))
  }, [data, filter])

  const markLocal = (pred: (n: AppNotification) => boolean) => setData((data ?? []).map((n) => (pred(n) ? { ...n, read: true } : n)))

  const open = async (n: AppNotification) => {
    if (!n.read) {
      markLocal((x) => x.id === n.id)
      notificationApi.read(n.id).catch(() => {
        /* non-critical; the server will still show it unread next load */
      })
    }
    if (n.link) navigate(n.link)
  }

  const markAll = async () => {
    setMarkingAll(true)
    try {
      await notificationApi.readAll()
      markLocal(() => true)
      toast({ kind: 'success', title: t('All caught up'), body: t('Every notification is marked as read.') })
    } catch (e) {
      toast({ kind: 'error', title: t('Could not mark as read'), body: (e as ApiError).message })
    } finally {
      setMarkingAll(false)
    }
  }

  const offline = (error as ApiError | undefined)?.code === 'OFFLINE'

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={t('Notifications')}
        subtitle={data ? (unread ? t('{unread} unread', { unread: unread }) : t('You’re all caught up')) : undefined}
        actions={
          <>
            <Segmented<Filter>
              label={t('Filter notifications')}
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('All') },
                { value: 'unread', label: unread ? t('Unread ({count})', { count: unread }) : t('Unread') },
              ]}
            />
            <Button variant="secondary" size="sm" onClick={() => void markAll()} loading={markingAll} disabled={!unread} icon={<CheckCheck className="h-4 w-4" aria-hidden />}>
              {t('Mark all as read')}</Button>
          </>
        }
      />

      <div aria-live="polite">
        {loading && !data ? (
          <PageLoader />
        ) : error && !data ? (
          offline ? (
            <Card>
              <EmptyState
                icon={<WifiOff className="h-6 w-6" />}
                title={t('You’re offline')}
                body={t('Notifications are delivered from the server. Reminders for tasks saved on this device still work; reconnect to see new notifications.')}
                action={
                  <Button variant="secondary" onClick={() => void reload()}>
                    {t('Try again')}</Button>
                }
              />
            </Card>
          ) : (
            <ErrorState error={error} onRetry={() => void reload()} />
          )
        ) : !groups.length ? (
          <Card>
            <EmptyState
              icon={filter === 'unread' ? <CheckCheck className="h-6 w-6" /> : <BellOff className="h-6 w-6" />}
              title={filter === 'unread' ? t('No unread notifications') : t('No notifications yet')}
              body={filter === 'unread' ? t('You’ve read everything. Nice work.') : t('Assignments, approaching deadlines, follow-ups and extension decisions will appear here.')}
              action={
                filter === 'unread' && list.length ? (
                  <Button variant="ghost" onClick={() => setFilter('all')}>
                    {t('Show all')}</Button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.label} aria-labelledby={`ng-${g.label}`}>
                <h2 id={`ng-${g.label}`} className="mb-2 px-1 text-xs font-semibold tracking-wider text-subtle uppercase">
                  {t(GROUP_LABEL[g.label])}
                </h2>
                <Card className="divide-y divide-border overflow-hidden">
                  {g.items.map((n) => (
                    <NotificationRow key={n.id} n={n} onOpen={() => void open(n)} />
                  ))}
                </Card>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function NotificationRow({ n, onOpen }: { n: AppNotification; onOpen: () => void }) {
  const { t } = useT()
  const celebration = n.type === 'system' && (n.link?.startsWith('/admin/celebrations') || n.link?.startsWith('/app/celebrations'))
  const meta = celebration ? { icon: Cake, tone: 'bg-danger-soft text-danger', label: tx('Celebration') } : (TYPE_META[n.type] ?? { icon: Bell, tone: 'bg-surface-2 text-muted', label: tx('Notification') })
  const Icon = meta.icon
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn('flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2 sm:px-5', !n.read && 'bg-brand-soft/40')}
      aria-label={n.read ? t('{label}: {title}', { label: t(meta.label), title: t(n.title) }) : t('Unread. {label}: {title}', { label: t(meta.label), title: t(n.title) })}
    >
      <span className={cn('mt-0.5 shrink-0 rounded-lg p-2', meta.tone)} aria-hidden>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-3">
          <span className={cn('text-sm text-fg', !n.read && 'font-semibold')}>{t(n.title)}</span>
          <time dateTime={n.at} title={fmtPattern(new Date(n.at), 'd MMM yyyy, h:mm a', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} className="shrink-0 text-xs text-subtle">
            {fmtRelative(n.at)}
          </time>
        </span>
        <span className="mt-0.5 block text-sm text-muted">{t(n.body)}</span>
      </span>
      <span className="mt-2 w-2 shrink-0" aria-hidden>
        {!n.read && <span className="block h-2 w-2 rounded-full bg-brand" />}
      </span>
    </button>
  )
}
