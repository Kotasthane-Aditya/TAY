// Currency helpers for the expenses rough book. Amounts are formatted with the Indian grouping
// convention (en-IN: 1,00,000) since that is the product's primary market.
import { format, parseISO } from 'date-fns'
import { t, tx } from '@/i18n'
import { fmtPattern } from '@/lib/format'

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY'] as const

const NAMES: Record<string, string> = {
  INR: tx('Indian rupee'),
  USD: tx('US dollar'),
  EUR: tx('Euro'),
  GBP: tx('British pound'),
  AED: tx('UAE dirham'),
  SGD: tx('Singapore dollar'),
  AUD: tx('Australian dollar'),
  CAD: tx('Canadian dollar'),
  JPY: tx('Japanese yen'),
}

export function currencyLabel(code: string) {
  return `${code} — ${NAMES[code] ? t(NAMES[code]) : code} (${currencySymbol(code)})`
}

const fmtCache = new Map<string, Intl.NumberFormat>()
function formatter(currency: string, compact = false) {
  const key = `${currency}|${compact}`
  let f = fmtCache.get(key)
  if (!f) {
    try {
      f = new Intl.NumberFormat('en-IN', compact ? { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 } : { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 })
    } catch {
      f = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
    }
    fmtCache.set(key, f)
  }
  return f
}

/** ₹1,250 / $20.50 */
export function fmtMoney(amount: number, currency = 'INR') {
  return formatter(currency).format(amount || 0)
}

/** Short form for chart axes: ₹1.2K */
export function fmtMoneyCompact(amount: number, currency = 'INR') {
  return formatter(currency, true).format(amount || 0)
}

export function currencySymbol(currency = 'INR') {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency
  } catch {
    return currency
  }
}

/** Today as YYYY-MM-DD in local time. */
export function todayYmd(d = new Date()) {
  return format(d, 'yyyy-MM-dd')
}

// Intl equivalents of the date-fns patterns used with fmtYmd (other languages get their own month / weekday names).
const YMD_INTL: Record<string, Intl.DateTimeFormatOptions> = {
  'd MMM yyyy': { day: 'numeric', month: 'short', year: 'numeric' },
  'd MMM': { day: 'numeric', month: 'short' },
  'EEE, d MMM yyyy': { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  'MMM yyyy': { month: 'short', year: 'numeric' },
}

/** "14 Oct" style label for a YYYY-MM-DD date, in the interface language (English output is unchanged). */
export function fmtYmd(ymd: string, pattern = 'd MMM yyyy') {
  try {
    const d = parseISO(ymd)
    return YMD_INTL[pattern] ? fmtPattern(d, pattern, YMD_INTL[pattern]) : format(d, pattern)
  } catch {
    return ymd
  }
}
