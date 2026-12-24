import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Cake, Mail, PartyPopper, UserCog } from 'lucide-react'
import type { CelebrationEntry, CelebrationItem } from '@/api/contracts'
import { celebrationsApi, peopleApi } from '@/api/services'
import { Avatar, Card, CardHeader, EmptyState, ErrorState, PageHeader, Segmented, Skeleton, Tabs } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { hasPermission, useAuthStore, usePermission } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { CelebrationRow, KindIcon, occasion, wishesHref, type CelebrationKind } from './components/celebrations'
import { useT } from '@/i18n'
import { MyDates } from '@/features/celebrations/MyDates'

type Window = '7' | '30' | '90'

/** Everyone: "My dates" (their own saved birthdays and anniversaries). Business admins and managers also see the team's. */
export default function CelebrationsPage() {
  const { t } = useT()
  const canTeam = useAuthStore((s) => s.user?.accountType === 'business' && hasPermission(s.user, ['employee.manage', 'task.view_all']))
  const [refreshTick, setRefreshTick] = useState(0)
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('Birthdays & anniversaries')}
        subtitle={canTeam ? t('Your own dates and your team’s birthdays and work anniversaries, in one place.') : t('Never miss a birthday or an anniversary: save the dates that matter to you and get a reminder on the day.')}
      />
      <MyDates onChanged={() => setRefreshTick((k) => k + 1)} />
      {canTeam && <TeamCelebrations refreshTick={refreshTick} />}
    </div>
  )
}

function toCelebrationItem(e: CelebrationEntry): CelebrationItem {
  return {
    userId: `personal-${e.id}`,
    name: e.name,
    avatarColor: e.kind === 'birthday' ? '#d97706' : '#4f46e5',
    designationName: e.note || undefined,
    date: e.date,
    daysAway: e.daysAway,
  }
}

function TeamCelebrations({ refreshTick }: { refreshTick: number }) {
  const { t } = useT()
  const org = useAuthStore((s) => s.organization)
  const canManage = usePermission('employee.manage')
  const people = useLookupStore((s) => s.people)
  const [win, setWin] = useState<Window>('30')
  const [tab, setTab] = useState<CelebrationKind>('birthday')
  const { data: rawData, error, loading, reload } = useAsync(
    async () => {
      const [team, mine] = await Promise.all([
        peopleApi.celebrations(Number(win)),
        celebrationsApi.list().catch(() => [] as CelebrationEntry[]),
      ])
      return { team, mine }
    },
    [win, refreshTick],
  )
  const winDays = Number(win)
  const data = rawData
    ? {
        ...rawData.team,
        birthdays: [
          ...rawData.team.birthdays,
          ...rawData.mine.filter((e) => e.kind === 'birthday' && e.daysAway <= winDays).map(toCelebrationItem),
        ].sort((a, b) => a.daysAway - b.daysAway),
        anniversaries: [
          ...rawData.team.anniversaries,
          ...rawData.mine.filter((e) => e.kind === 'anniversary' && e.daysAway <= winDays).map(toCelebrationItem),
        ].sort((a, b) => a.daysAway - b.daysAway),
      }
    : undefined

  useEffect(() => {
    void useLookupStore.getState().load()
  }, [])

  const emailOf = (id: string) => people.find((p) => p.id === id)?.email
  const todays = data ? [...data.birthdays.filter((b) => b.daysAway === 0).map((i) => ({ kind: 'birthday' as const, i })), ...data.anniversaries.filter((a) => a.daysAway === 0).map((i) => ({ kind: 'anniversary' as const, i }))] : []
  const missing = data ? data.missing.dateOfBirth + data.missing.joinedOn : 0

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-fg">{t('Your team')}</h2>
          <p className="text-sm text-muted">{t('Celebrate your people — only the day and month are shown, never the year or age.')}</p>
        </div>
        <Segmented
          label={t('Show upcoming')}
          value={win}
          onChange={setWin}
          options={[
            { value: '7', label: t('7 days') },
            { value: '30', label: t('30 days') },
            { value: '90', label: t('90 days') },
          ]}
        />
      </div>

      {canManage && missing > 0 && data && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-info/30 bg-info-soft px-3 py-2.5 text-sm text-info">
          <span className="flex items-center gap-2">
            <UserCog className="h-4 w-4 shrink-0" aria-hidden />
            {data.missing.dateOfBirth > 0 && data.missing.joinedOn > 0
              ? t('{dob, plural, one {# employee has} other {# employees have}} no date of birth and {joined, plural, one {# has} other {# have}} no joining date — add them so nobody is missed.', { dob: data.missing.dateOfBirth, joined: data.missing.joinedOn })
              : data.missing.dateOfBirth > 0
                ? t('{count, plural, one {# employee has no date of birth — add it so nobody is missed.} other {# employees have no date of birth — add them so nobody is missed.}}', { count: data.missing.dateOfBirth })
                : t('{count, plural, one {# employee has no joining date — add it so nobody is missed.} other {# employees have no joining date — add them so nobody is missed.}}', { count: data.missing.joinedOn })}
          </span>
          <Link to="/admin/employees" className="font-medium underline">
            {t('Update employees')}</Link>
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
              {t('Today')}</h2>
            {todays.length === 0 ? (
              <Card>
                <EmptyState icon={<Cake className="h-6 w-6" aria-hidden />} title={t('No celebrations today')} body={t('Upcoming birthdays and work anniversaries are listed below.')} className="py-8" />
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
                { value: 'birthday', label: t('Birthdays'), count: data.birthdays.length },
                { value: 'anniversary', label: t('Work anniversaries'), count: data.anniversaries.length },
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
  const { t } = useT()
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
        aria-label={t('Send wishes to {name}', { name: item.name })}
      >
        <Mail className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">{t('Send wishes')}</span>
      </a>
    </Card>
  )
}

function KindColumn({ kind, items, days, orgName, emailOf }: { kind: CelebrationKind; items: CelebrationItem[]; days: number; orgName?: string; emailOf: (id: string) => string | undefined }) {
  const { t } = useT()
  const week = items.filter((i) => i.daysAway >= 1 && i.daysAway < 7)
  const later = items.filter((i) => i.daysAway >= 7)
  const title = kind === 'birthday' ? t('Birthdays') : t('Work anniversaries')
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
        subtitle={t('Next {days} days', { days: days })}
      />
      {upcoming === 0 ? (
        <EmptyState title={kind === 'birthday' ? t('No upcoming birthdays') : t('No upcoming anniversaries')} body={t('Nothing in the next {days} days.', { days: days })} className="py-8" />
      ) : (
        <>
          <Group label={t('This week')} items={week} kind={kind} orgName={orgName} emailOf={emailOf} empty={t('Nothing else this week.')} />
          {days > 7 && <Group label={t('Later in the next {days} days', { days: days })} items={later} kind={kind} orgName={orgName} emailOf={emailOf} empty={t('Nothing later in this period.')} />}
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

