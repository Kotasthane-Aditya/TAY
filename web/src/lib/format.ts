import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday } from 'date-fns'
import clsx, { type ClassValue } from 'clsx'
import { currentLanguage, currentLocale, languageOf, t } from '@/i18n'
import { translate } from '@/i18n/core'
import type { Vars } from '@/i18n/message'

export const cn = (...v: ClassValue[]) => clsx(v)

// Dates follow the interface language (month and weekday names, "Today", relative times). English keeps the exact original
// formatting; other languages use Intl with Latin digits so amounts, dates and exports read the same everywhere.
function dateLocale() {
  const base = currentLocale()
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([`${base}-u-nu-latn`]).length ? `${base}-u-nu-latn` : base
  } catch {
    return base
  }
}
const intl = (opts: Intl.DateTimeFormatOptions, d: Date) => new Intl.DateTimeFormat(dateLocale(), opts).format(d)
const isEnglish = () => currentLanguage() === 'en'

/**
 * A date with month / weekday names in the interface language. English keeps the date-fns `pattern` exactly as before; other
 * languages use Intl with `intlOpts` (Latin digits). e.g. fmtPattern(d, 'EEEE d MMMM', { weekday: 'long', day: 'numeric', month: 'long' })
 */
export function fmtPattern(d: Date, pattern: string, intlOpts: Intl.DateTimeFormatOptions) {
  return isEnglish() ? format(d, pattern) : intl(intlOpts, d)
}

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/**
 * Report period keys come from the server in English ("Wk 23 Nov" / "23 Nov" / "Nov 2026"): show them with month names in the
 * interface language. English is returned unchanged except in `tick` mode (axis ticks drop the "Wk " prefix). `compact` keeps
 * English as is but drops the week prefix in other languages (translated prefixes are too long for an axis); `full` says "Week of …".
 */
export function fmtPeriod(period: string, mode: 'full' | 'tick' | 'compact' = 'full'): string {
  const english = isEnglish()
  if (english) return mode === 'tick' ? period.replace(/^Wk\s+/, '') : period
  const day = /^(Wk\s+)?(\d{1,2}) ([A-Z][a-z]{2})$/.exec(period)
  if (day && EN_MONTHS.includes(day[3])) {
    const date = intl({ day: 'numeric', month: 'short' }, new Date(2024, EN_MONTHS.indexOf(day[3]), +day[2], 12))
    return day[1] && mode === 'full' ? t('Week of {date}', { date }) : date
  }
  const month = /^([A-Z][a-z]{2}) (\d{4})$/.exec(period)
  if (month && EN_MONTHS.includes(month[1])) return intl({ month: 'short', year: 'numeric' }, new Date(+month[2], EN_MONTHS.indexOf(month[1]), 1, 12))
  return period
}

/**
 * Text for a PDF. jsPDF's built-in fonts only contain Latin letters, so for languages written in another script the PDF keeps
 * the English text (it would print as boxes otherwise). CSV / Excel exports are Unicode: use plain `t` there.
 */
export function pdfT(key: string, vars?: Vars) {
  const lang = currentLanguage()
  const latin = lang === 'en' || lang === 'qps' || languageOf(lang).script === 'Latn'
  return latin ? t(key, vars) : translate(key, vars, 'en')
}

export function fmtDate(iso?: string, withTime = false) {
  if (!iso) return '—'
  const d = new Date(iso)
  const english = isEnglish()
  const time = withTime ? `, ${english ? format(d, 'h:mm a') : intl({ hour: 'numeric', minute: '2-digit' }, d)}` : ''
  if (isToday(d)) return `${t('Today')}${time}`
  if (isTomorrow(d)) return `${t('Tomorrow')}${time}`
  if (isYesterday(d)) return `${t('Yesterday')}${time}`
  const diff = differenceInCalendarDays(d, new Date())
  if (diff > 0 && diff < 7) return `${english ? format(d, 'EEEE') : intl({ weekday: 'long' }, d)}${time}`
  if (english) return format(d, withTime ? 'd MMM yyyy, h:mm a' : 'd MMM yyyy')
  return `${intl({ day: 'numeric', month: 'short', year: 'numeric' }, d)}${time}`
}

/** WhatsApp-style day heading: "Today", "Yesterday", "Tomorrow", a weekday within the last/next 6 days, else "3 Mar 2026". */
export function fmtDayHeading(d: Date, now: Date = new Date()) {
  const diff = differenceInCalendarDays(d, now)
  if (diff === 0) return t('Today')
  if (diff === 1) return t('Tomorrow')
  if (diff === -1) return t('Yesterday')
  if (Math.abs(diff) <= 6) return isEnglish() ? format(d, 'EEEE') : intl({ weekday: 'long' }, d)
  return isEnglish() ? format(d, 'd MMM yyyy') : intl({ day: 'numeric', month: 'short', year: 'numeric' }, d)
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]
export function fmtRelative(iso?: string) {
  if (!iso) return ''
  const date = new Date(iso)
  if (isEnglish()) return formatDistanceToNowStrict(date, { addSuffix: true })
  const seconds = (date.getTime() - Date.now()) / 1000
  const [unit, size] = RELATIVE_UNITS.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1]
  return new Intl.RelativeTimeFormat(dateLocale(), { numeric: 'auto' }).format(Math.round(seconds / size), unit)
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

// Getters translate at the moment a label is read, so every existing STATUS_LABEL[x] / PRIORITY_LABEL[x] use follows the language.
export const STATUS_LABEL = {
  get pending() { return t('Pending') },
  get in_progress() { return t('In progress') },
  get completed() { return t('Completed') },
  get overdue() { return t('Overdue') },
} as { readonly pending: string; readonly in_progress: string; readonly completed: string; readonly overdue: string }
export const PRIORITY_LABEL = {
  get high() { return t('High') },
  get medium() { return t('Medium') },
  get low() { return t('Low') },
} as { readonly high: string; readonly medium: string; readonly low: string }
