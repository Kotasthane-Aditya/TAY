// Editable expense suggestion model shared by the intake review and the expenses quick-add.
import type { ExpenseCandidate } from '@/api/contracts'
import { todayYmd } from '@/lib/money'
import type { ExpenseCategory } from '@/types/models'

export type ExpenseField = 'amount' | 'category' | 'description' | 'spentOn' | 'merchant'

export interface ExpenseDraft {
  candidateId: string
  include: boolean
  sourceText: string
  /** Kept as text so the user can type freely; parsed on save. */
  amount: string
  currency: string
  category: ExpenseCategory
  description: string
  spentOn: string
  merchant: string
  paymentMethod?: string
  /** Fields the user changed from the AI suggestion (sent as correction feedback). */
  corrections: ExpenseField[]
  original: ExpenseCandidate
}

export function toExpenseDraft(c: ExpenseCandidate): ExpenseDraft {
  return {
    candidateId: c.candidateId,
    include: true,
    sourceText: c.sourceText,
    amount: String(c.amount.value),
    currency: c.currency,
    category: c.category.value,
    description: c.description.value,
    spentOn: c.spentOn.value,
    merchant: c.merchant ?? '',
    paymentMethod: c.paymentMethod,
    corrections: [],
    original: c,
  }
}

/** "1,250.50" → 1250.5; NaN when not a positive number. */
export function parseAmountInput(v: string) {
  const n = Number(v.replace(/[,\s]/g, ''))
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : NaN
}

export function expenseDraftIssues(d: Pick<ExpenseDraft, 'amount' | 'description' | 'spentOn'>): Partial<Record<ExpenseField, string>> {
  const e: Partial<Record<ExpenseField, string>> = {}
  if (isNaN(parseAmountInput(d.amount))) e.amount = 'Enter an amount greater than 0'
  if (!d.description.trim()) e.description = 'Add a short description'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.spentOn)) e.spentOn = 'Pick a date'
  else if (d.spentOn > todayYmd()) e.spentOn = 'The date can’t be in the future'
  return e
}

export const expenseFieldId = (candidateId: string, field: ExpenseField) => `exp-${candidateId}-${field}`
