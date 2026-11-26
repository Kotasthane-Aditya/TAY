import { Link } from 'react-router'
import { ArrowRight, Cake } from 'lucide-react'
import { peopleApi } from '@/api/services'
import { Card, CardHeader, EmptyState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { useAuthStore } from '@/store/authStore'
import { CelebrationRow } from './celebrations'
import { useT } from '@/i18n'

/** Admin dashboard card: today's and this week's birthdays & work anniversaries (top 5). */
export function CelebrationsWidget({ className }: { className?: string }) {
  const { t } = useT()
  const org = useAuthStore((s) => s.organization)
  const { data, error } = useAsync(() => peopleApi.celebrations(7), [])
  if (error && !data) return null
  const items = data
    ? [...data.birthdays.map((i) => ({ kind: 'birthday' as const, i })), ...data.anniversaries.map((i) => ({ kind: 'anniversary' as const, i }))]
        .sort((a, b) => a.i.daysAway - b.i.daysAway || a.i.name.localeCompare(b.i.name))
        .slice(0, 5)
    : []
  return (
    <Card className={className}>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Cake className="h-4 w-4 text-danger" aria-hidden /> {t('Today & this week')}
          </span>
        }
        subtitle={t('Birthdays and work anniversaries')}
        action={
          <Link to="/admin/celebrations" className="inline-flex items-center gap-1 text-sm font-medium text-brand-strong hover:underline">
            {t('View all')} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        }
      />
      {!data ? (
        <div className="p-4">
          <Skeleton className="h-28" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title={t('Nothing to celebrate this week')} body={t('Add dates of birth and joining dates on the Employees page.')} className="py-8" />
      ) : (
        <ul className="divide-y divide-border">
          {items.map(({ kind, i }) => (
            <CelebrationRow key={`${kind}-${i.userId}`} kind={kind} item={i} orgName={org?.name} compact />
          ))}
        </ul>
      )}
    </Card>
  )
}
