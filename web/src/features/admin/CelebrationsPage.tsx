import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Cake, Mail, PartyPopper, UserCog } from 'lucide-react'
import type { CelebrationItem } from '@/api/contracts'
import { peopleApi } from '@/api/services'
import { Avatar, Card, CardHeader, EmptyState, ErrorState, PageHeader, Segmented, Skeleton, Tabs } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { useAuthStore, usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { CelebrationRow, KindIcon, occasion, wishesHref, type CelebrationKind } from './components/celebrations'

type Window = '7' | '30' | '90'

export default function CelebrationsPage() {
  const org = useAuthStore((s) => s.organization)
  const canManage = usePermission('employee.manage')
  const people = useLookupStore((s) => s.people)
  const [win, setWin] = useState<Window>('30')
  const [tab, setTab] = useState<CelebrationKind>('birthday')
  const { data, error, loading, reload } = useAsync(() => peopleApi.celebrations(Number(win)), [win])

  useEffect(() => {
    void useLookupStore.getState().load()
  }, [])

  const emailOf = (id: string) => people.find((p) => p.id === id)?.email
  const todays = data ? [...data.birthdays.filter((b) => b.daysAway === 0).map((i) => ({ kind: 'birthday' as const, i })), ...data.anniversaries.filter((a) => a.daysAway === 0).map((i) => ({ kind: 'anniversary' as const, i }))] : []
  const missing = data ? data.missing.dateOfBirth + data.missing.joinedOn : 0

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Birthdays & anniversaries"
        subtitle="Celebrate your people — only the day and month are shown, never the year or age."
        actions={
          <Segmented
            label="Show upcoming"
            value={win}
            onChange={setWin}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
            ]}
          />
        }
      />

      {canManage && missing > 0 && data && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-info/30 bg-info-soft px-3 py-2.5 text-sm text-info">
          <span className="flex items-center gap-2">
            <UserCog className="h-4 w-4 shrink-0" aria-hidden />
            {[data.missing.dateOfBirth > 0 && `${data.missing.dateOfBirth} employee${data.missing.dateOfBirth === 1 ? ' has' : 's have'} no date of birth`, data.missing.joinedOn > 0 && `${data.missing.joinedOn} ${data.missing.joinedOn === 1 ? 'has' : 'have'} no joining date`].filter(Boolean).join(' and ')} — add them so nobody is missed.
          </span>
          <Link to="/admin/employees" className="font-medium underline">
            Update employees
          </Link>
        </div>
      )}

      {error && !data ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-40 lg:col-span-2" />
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className={cn('flex flex-col gap-5', loading && 'opacity-70')}>
          {/* Today */}
          <section aria-labelledby="cel-today">
            <h2 id="cel-today" className="mb-2 text-base font-semibold text-fg">
              Today
            </h2>
            {todays.length === 0 ? (
              <Card>
                <EmptyState icon={<Cake className="h-6 w-6" aria-hidden />} title="No celebrations today" body="Upcoming birthdays and work anniversaries are listed below." className="py-8" />
              </Card>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {todays.map(({ kind, i }) => (
                  <li key={`${kind}-${i.userId}`}>
                    <TodayCard kind={kind} item={i} orgName={org?.name} email={emailOf(i.userId)} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Mobile: tabs. Desktop: two columns. */}
          <div className="lg:hidden">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'birthday', label: 'Birthdays', count: data.birthdays.length },
                { value: 'anniversary', label: 'Work anniversaries', count: data.anniversaries.length },
              ]}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className={cn(tab !== 'birthday' && 'hidden lg:block')}>
              <KindColumn kind="birthday" items={data.birthdays} days={Number(win)} orgName={org?.name} emailOf={emailOf} />
            </div>
            <div className={cn(tab !== 'anniversary' && 'hidden lg:block')}>
              <KindColumn kind="anniversary" items={data.anniversaries} days={Number(win)} orgName={org?.name} emailOf={emailOf} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function TodayCard({ kind, item, orgName, email }: { kind: CelebrationKind; item: CelebrationItem; orgName?: string; email?: string }) {
  return (
    <Card className={cn('flex h-full items-center gap-4 p-4', kind === 'birthday' ? 'border-danger/30' : 'border-brand/30')}>
      <Avatar name={item.name} color={item.avatarColor} size={48} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-fg">{item.name}</p>
        {item.designationName && <p className="truncate text-xs text-subtle">{item.designationName}</p>}
        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-fg">
          <KindIcon kind={kind} />
          {occasion(kind, item, orgName)}
        </p>
      </div>
      <a
        href={wishesHref(kind, item, email, orgName)}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 text-sm font-medium text-brand-fg hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        aria-label={`Send wishes to ${item.name}`}
      >
        <Mail className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">Send wishes</span>
      </a>
    </Card>
  )
}

function KindColumn({ kind, items, days, orgName, emailOf }: { kind: CelebrationKind; items: CelebrationItem[]; days: number; orgName?: string; emailOf: (id: string) => string | undefined }) {
  const week = items.filter((i) => i.daysAway >= 1 && i.daysAway < 7)
  const later = items.filter((i) => i.daysAway >= 7)
  const title = kind === 'birthday' ? 'Birthdays' : 'Work anniversaries'
  const Icon = kind === 'birthday' ? Cake : PartyPopper
  const upcoming = week.length + later.length
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Icon className={cn('h-4 w-4', kind === 'birthday' ? 'text-danger' : 'text-brand')} aria-hidden />
            {title}
          </span>
        }
        subtitle={`Next ${days} days`}
      />
      {upcoming === 0 ? (
        <EmptyState title={`No upcoming ${kind === 'birthday' ? 'birthdays' : 'anniversaries'}`} body={`Nothing in the next ${days} days.`} className="py-8" />
      ) : (
        <>
          <Group label="This week" items={week} kind={kind} orgName={orgName} emailOf={emailOf} empty="Nothing else this week." />
          {days > 7 && <Group label={`Later in the next ${days} days`} items={later} kind={kind} orgName={orgName} emailOf={emailOf} empty="Nothing later in this period." />}
        </>
      )}
    </Card>
  )
}

function Group({ label, items, kind, orgName, emailOf, empty }: { label: string; items: CelebrationItem[]; kind: CelebrationKind; orgName?: string; emailOf: (id: string) => string | undefined; empty: string }) {
  return (
    <div className="border-b border-border last:border-0">
      <h3 className="bg-surface-2 px-4 py-1.5 text-xs font-medium tracking-wide text-subtle uppercase">{label}</h3>
      {items.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((i) => (
            <CelebrationRow key={i.userId} kind={kind} item={i} orgName={orgName} email={emailOf(i.userId)} />
          ))}
        </ul>
      )}
    </div>
  )
}

