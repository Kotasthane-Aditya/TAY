// Shared bits for birthdays & work anniversaries (page + admin dashboard widget).
import { Cake, Mail, PartyPopper } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import type { CelebrationItem } from '@/api/contracts'
import { Avatar, Badge } from '@/components/ui/primitives'
import { cn } from '@/lib/format'

export type CelebrationKind = 'birthday' | 'anniversary'

export function whenLabel(daysAway: number) {
  if (daysAway === 0) return 'Today'
  if (daysAway === 1) return 'Tomorrow'
  return `In ${daysAway} days`
}

/** "Sat, 18 Oct" — never the year (birth year must not be exposed). */
export const dayMonth = (ymd: string) => format(parseISO(ymd), 'EEE, d MMM')

export function occasion(kind: CelebrationKind, item: CelebrationItem, orgName?: string) {
  if (kind === 'birthday') return 'Birthday'
  const y = item.years ?? 0
  return `${y} year${y === 1 ? '' : 's'} at ${orgName ?? 'the company'}`
}

export function wishesHref(kind: CelebrationKind, item: CelebrationItem, email?: string, orgName?: string) {
  const first = item.name.split(' ')[0]
  const subject = kind === 'birthday' ? `Happy birthday, ${first}!` : `Happy work anniversary, ${first}!`
  const body =
    kind === 'birthday'
      ? `Hi ${first},\n\nWishing you a very happy birthday and a wonderful year ahead!\n\n`
      : `Hi ${first},\n\nCongratulations on completing ${item.years} year${item.years === 1 ? '' : 's'} at ${orgName ?? 'the company'}! Thank you for everything you do.\n\n`
  return `mailto:${email ? encodeURIComponent(email) : ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function KindIcon({ kind, className }: { kind: CelebrationKind; className?: string }) {
  const Icon = kind === 'birthday' ? Cake : PartyPopper
  return <Icon className={cn('h-4 w-4', kind === 'birthday' ? 'text-danger' : 'text-brand', className)} aria-hidden />
}

/** Compact list row used in the lists and the dashboard widget. */
export function CelebrationRow({ kind, item, orgName, email, compact }: { kind: CelebrationKind; item: CelebrationItem; orgName?: string; email?: string; compact?: boolean }) {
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
          aria-label={`Send wishes to ${item.name}`}
        >
          <Mail className="h-4 w-4" aria-hidden />
        </a>
      )}
    </li>
  )
}
