// Shared bits for birthdays & work anniversaries (page + admin dashboard widget).
import { Cake, Mail, PartyPopper } from 'lucide-react'
import { parseISO } from 'date-fns'
import type { CelebrationItem } from '@/api/contracts'
import { Avatar, Badge } from '@/components/ui/primitives'
import { cn, fmtPattern } from '@/lib/format'
import { t, useT } from '@/i18n'

export type CelebrationKind = 'birthday' | 'anniversary'

export function whenLabel(daysAway: number) {
  if (daysAway === 0) return t('Today')
  if (daysAway === 1) return t('Tomorrow')
  return t('In {count} days', { count: daysAway })
}

/** "Sat, 18 Oct" — never the year (birth year must not be exposed). */
export const dayMonth = (ymd: string) => fmtPattern(parseISO(ymd), 'EEE, d MMM', { weekday: 'short', day: 'numeric', month: 'short' })

export function occasion(kind: CelebrationKind, item: CelebrationItem, orgName?: string) {
  if (kind === 'birthday') return t('Birthday')
  const years = item.years ?? 0
  return orgName ? t('{years, plural, one {# year} other {# years}} at {org}', { years, org: orgName }) : t('{years, plural, one {# year} other {# years}} at the company', { years })
}

export function wishesHref(kind: CelebrationKind, item: CelebrationItem, email?: string, orgName?: string) {
  const first = item.name.split(' ')[0]
  const subject = kind === 'birthday' ? t('Happy birthday, {name}!', { name: first }) : t('Happy work anniversary, {name}!', { name: first })
  const years = item.years ?? 0
  const body =
    kind === 'birthday'
      ? `${t('Hi {name},', { name: first })}\n\n${t('Wishing you a very happy birthday and a wonderful year ahead!')}\n\n`
      : `${t('Hi {name},', { name: first })}\n\n${orgName ? t('Congratulations on completing {years, plural, one {# year} other {# years}} at {org}! Thank you for everything you do.', { years, org: orgName }) : t('Congratulations on completing {years, plural, one {# year} other {# years}} at the company! Thank you for everything you do.', { years })}\n\n`
  return `mailto:${email ? encodeURIComponent(email) : ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function KindIcon({ kind, className }: { kind: CelebrationKind; className?: string }) {
  const Icon = kind === 'birthday' ? Cake : PartyPopper
  return <Icon className={cn('h-4 w-4', kind === 'birthday' ? 'text-danger' : 'text-brand', className)} aria-hidden />
}

/** Compact list row used in the lists and the dashboard widget. */
export function CelebrationRow({ kind, item, orgName, email, compact }: { kind: CelebrationKind; item: CelebrationItem; orgName?: string; email?: string; compact?: boolean }) {
  const { t } = useT()
  const label = occasion(kind, item, orgName)
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <Avatar name={item.name} color={item.avatarColor} size={compact ? 30 : 36} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{item.name}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 truncate text-xs text-subtle">
          <KindIcon kind={kind} className="h-3.5 w-3.5" />
          <span>{label}</span>
          {!compact && item.designationName && <span>· {item.designationName}</span>}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <Badge tone={item.daysAway === 0 ? 'success' : item.daysAway < 7 ? 'brand' : 'neutral'}>{whenLabel(item.daysAway)}</Badge>
        <span className="text-[11px] text-subtle">{dayMonth(item.date)}</span>
      </div>
      {!compact && (
        <a
          href={wishesHref(kind, item, email, orgName)}
          className="hidden rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand sm:inline-flex"
          aria-label={t('Send wishes to {name}', { name: item.name })}
        >
          <Mail className="h-4 w-4" aria-hidden />
        </a>
      )}
    </li>
  )
}
