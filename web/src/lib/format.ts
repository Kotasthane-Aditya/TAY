import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday } from 'date-fns'
import clsx, { type ClassValue } from 'clsx'

export const cn = (...v: ClassValue[]) => clsx(v)

export function fmtDate(iso?: string, withTime = false) {
  if (!iso) return '—'
  const d = new Date(iso)
  const time = withTime ? `, ${format(d, 'h:mm a')}` : ''
  if (isToday(d)) return `Today${time}`
  if (isTomorrow(d)) return `Tomorrow${time}`
  if (isYesterday(d)) return `Yesterday${time}`
  const diff = differenceInCalendarDays(d, new Date())
  if (diff > 0 && diff < 7) return `${format(d, 'EEEE')}${time}`
  return format(d, withTime ? 'd MMM yyyy, h:mm a' : 'd MMM yyyy')
}

export function fmtRelative(iso?: string) {
  if (!iso) return ''
  return formatDistanceToNowStrict(new Date(iso), { addSuffix: true })
}

/** ISO -> value for <input type="datetime-local"> in the user's local time. */
export function toLocalInput(iso?: string) {
  if (!iso) return ''
  return format(new Date(iso), "yyyy-MM-dd'T'HH:mm")
}
export function fromLocalInput(v: string) {
  return v ? new Date(v).toISOString() : undefined
}
export function toDateInput(iso?: string) {
  return iso ? format(new Date(iso), 'yyyy-MM-dd') : ''
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}

export function initials(name?: string) {
  return (name ?? '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

export function dueTone(iso?: string, status?: string): 'danger' | 'warning' | 'muted' {
  if (!iso || status === 'completed') return 'muted'
  const d = new Date(iso)
  if (d < new Date()) return 'danger'
  if (differenceInCalendarDays(d, new Date()) <= 1) return 'warning'
  return 'muted'
}

export const STATUS_LABEL = { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', overdue: 'Overdue' } as const
export const PRIORITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' } as const
