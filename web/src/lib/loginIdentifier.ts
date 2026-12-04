/**
 * The sign-in field accepts an email address or a phone number. Mirrors the backend's `classifyLogin`
 * (backend/src/routes/auth.js): an "@" means email, otherwise it must look like a phone number (7-15 digits,
 * with only the usual spaces, dashes, dots, brackets and "+").
 */
export type LoginIdentifier =
  | { kind: 'email'; email: string }
  | { kind: 'phone'; phone: string }
  | { kind: 'invalid'; reason: 'empty' | 'format' }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function classifyLoginIdentifier(raw: string): LoginIdentifier {
  const value = raw.trim()
  if (!value) return { kind: 'invalid', reason: 'empty' }
  if (value.includes('@')) return EMAIL_RE.test(value) ? { kind: 'email', email: value.toLowerCase() } : { kind: 'invalid', reason: 'format' }
  const digits = value.replace(/\D/g, '')
  if (!/^[\d\s+().-]+$/.test(value) || digits.length < 7 || digits.length > 15) return { kind: 'invalid', reason: 'format' }
  return { kind: 'phone', phone: value }
}

/** Last 10 digits, so "+91 98765 43210", "098765 43210" and "9876543210" are the same number. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, '').slice(-10)
