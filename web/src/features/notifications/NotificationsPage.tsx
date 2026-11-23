import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { format, isToday, isYesterday } from 'date-fns'
import { AlarmClock, AlertOctagon, Bell, Cake, BellOff, CalendarClock, CheckCheck, Hourglass, Info, PencilLine, UserPlus, WifiOff, type LucideIcon } from 'lucide-react'
import { Button, Card, EmptyState, ErrorState, PageHeader, PageLoader, Segmented } from '@/components/ui/primitives'
import { notificationApi } from '@/api/services'
import { ApiError } from '@/api/http'
import type { AppNotification } from '@/types/models'
import { useAsync } from '@/hooks/useAsync'
import { toast } from '@/store/uiStore'
import { cn, fmtRelative } from '@/lib/format'

const TYPE_META: Record<AppNotification['type'], { icon: LucideIcon; tone: string; label: string }> = {
  task_assigned: { icon: UserPlus, tone: 'bg-brand-soft text-brand-strong', label: 'Task assigned' },
  task_updated: { icon: PencilLine, tone: 'bg-info-soft text-info', label: 'Task updated' },
  deadline_approaching: { icon: AlarmClock, tone: 'bg-warning-soft text-warning', label: 'Deadline approaching' },
  follow_up_due: { icon: CalendarClock, tone: 'bg-info-soft text-info', label: 'Follow-up due' },
  task_overdue: { icon: AlertOctagon, tone: 'bg-danger-soft text-danger', label: 'Overdue' },
  extension: { icon: Hourglass, tone: 'bg-warning-soft text-warning', label: 'Extension' },
  system: { icon: Info, tone: 'bg-surface-2 text-muted', label: 'System' },
}

type Filter = 'all' | 'unread'

function groupOf(iso: string) {
  const d = new Date(iso)
  return isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : 'Earlier'
}

export default function NotificationsPage() {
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
    const out: { label: string; items: AppNotification[] }[] = []
    for (const n of visible) {
      const label = groupOf(n.at)
      let g = out.find((x) => x.label === label)
      if (!g) out.push((g = { label, items: [] }))
      g.items.push(n)
    }
    const order = ['Today', 'Yesterday', 'Earlier']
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
      toast({ kind: 'success', title: 'All caught up', body: 'Every notification is marked as read.' })
    } catch (e) {
      toast({ kind: 'error', title: 'Could not mark as read', body: (e as ApiError).message })
    } finally {
      setMarkingAll(false)
    }
  }

  const offline = (error as ApiError | undefined)?.code === 'OFFLINE'

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle={data ? (unread ? `${unread} unread` : 'You’re all caught up') : undefined}
        actions={
          <>
            <Segmented<Filter>
              label="Filter notifications"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'unread', label: `Unread${unread ? ` (${unread})` : ''}` },
              ]}
            />
            <Button variant="secondary" size="sm" onClick={() => void markAll()} loading={markingAll} disabled={!unread} icon={<CheckCheck className="h-4 w-4" aria-hidden />}>
              Mark all as read
            </Button>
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
                title="You’re offline"
                body="Notifications are delivered from the server. Reminders for tasks saved on this device still work; reconnect to see new notifications."
                action={
                  <Button variant="secondary" onClick={() => void reload()}>
                    Try again
                  </Button>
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
              title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
              body={filter === 'unread' ? 'You’ve read everything. Nice work.' : 'Assignments, approaching deadlines, follow-ups and extension decisions will appear here.'}
              action={
                filter === 'unread' && list.length ? (
                  <Button variant="ghost" onClick={() => setFilter('all')}>
                    Show all
                  </Button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.label} aria-labelledby={`ng-${g.label}`}>
                <h2 id={`ng-${g.label}`} className="mb-2 px-1 text-xs font-semibold tracking-wider text-subtle uppercase">
                  {g.label}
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
  const celebration = n.type === 'system' && n.link?.startsWith('/admin/celebrations')
  const meta = celebration ? { icon: Cake, tone: 'bg-danger-soft text-danger', label: 'Celebration' } : (TYPE_META[n.type] ?? { icon: Bell, tone: 'bg-surface-2 text-muted', label: 'Notification' })
  const Icon = meta.icon
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn('flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2 sm:px-5', !n.read && 'bg-brand-soft/40')}
      aria-label={`${n.read ? '' : 'Unread. '}${meta.label}: ${n.title}`}
    >
      <span className={cn('mt-0.5 shrink-0 rounded-lg p-2', meta.tone)} aria-hidden>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-3">
          <span className={cn('text-sm text-fg', !n.read && 'font-semibold')}>{n.title}</span>
          <time dateTime={n.at} title={format(new Date(n.at), 'd MMM yyyy, h:mm a')} className="shrink-0 text-xs text-subtle">
            {fmtRelative(n.at)}
          </time>
        </span>
        <span className="mt-0.5 block text-sm text-muted">{n.body}</span>
      </span>
      <span className="mt-2 w-2 shrink-0" aria-hidden>
        {!n.read && <span className="block h-2 w-2 rounded-full bg-brand" />}
      </span>
    </button>
  )
}
