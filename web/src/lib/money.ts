// Currency helpers for the expenses rough book. Amounts are formatted with the Indian grouping
// convention (en-IN: 1,00,000) since that is the product's primary market.
import { format, parseISO } from 'date-fns'

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY'] as const

const NAMES: Record<string, string> = {
  INR: 'Indian rupee',
  USD: 'US dollar',
  EUR: 'Euro',
  GBP: 'British pound',
  AED: 'UAE dirham',
  SGD: 'Singapore dollar',
  AUD: 'Australian dollar',
  CAD: 'Canadian dollar',
  JPY: 'Japanese yen',
}

export function currencyLabel(code: string) {
  return `${code} — ${NAMES[code] ?? code} (${currencySymbol(code)})`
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

/** "14 Oct" style label for a YYYY-MM-DD date. */
export function fmtYmd(ymd: string, pattern = 'd MMM yyyy') {
  try {
    return format(parseISO(ymd), pattern)
  } catch {
    return ymd
  }
}
