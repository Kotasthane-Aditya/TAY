// Editable money suggestion model (an expense OR income) shared by the intake review and the expenses quick-add.
import type { ExpenseCandidate } from '@/api/contracts'
import { categoryFor, moneyDraftIssues, parseAmountInput as parseAmount, readOwnership, readType } from '@/lib/smartCapture'
import { todayYmd } from '@/lib/money'
import type { EntryCategory, EntryType, Ownership } from '@/types/models'

export type ExpenseField = 'amount' | 'category' | 'description' | 'spentOn' | 'merchant' | 'type' | 'ownership'

export interface ExpenseDraft {
  candidateId: string
  include: boolean
  sourceText: string
  /** Expense (money out) or income (money in). Missing on drafts saved before income existed: an expense. */
  type: EntryType
  /** Whose money it is. Defaults from what was said, else from the account type. */
  ownership: Ownership
  /** Kept as text so the user can type freely; parsed on save. */
  amount: string
  currency: string
  /** An expense category for expenses, an income category for income. */
  category: EntryCategory
  description: string
  spentOn: string
  merchant: string
  paymentMethod?: string
  /** Fields the user changed from the AI suggestion (sent as correction feedback). */
  corrections: ExpenseField[]
  original: ExpenseCandidate
}

/** `accountType` decides the ownership when the candidate doesn't say (business -> organizational, individual -> personal). */
export function toExpenseDraft(c: ExpenseCandidate, accountType?: string): ExpenseDraft {
  const type = readType(c.type)
  return {
    candidateId: c.candidateId,
    include: true,
    sourceText: c.sourceText,
    type,
    ownership: readOwnership(c.ownership, accountType),
    amount: String(c.amount.value),
    currency: c.currency,
    category: categoryFor(type, c.category.value) as EntryCategory,
    description: c.description.value,
    spentOn: c.spentOn.value,
    merchant: c.merchant ?? '',
    paymentMethod: c.paymentMethod,
    corrections: [],
    original: c,
  }
}

/** "1,250.50" → 1250.5; NaN when not a positive number. */
export const parseAmountInput = parseAmount

export function expenseDraftIssues(d: Pick<ExpenseDraft, 'amount' | 'description' | 'spentOn'>): Partial<Record<ExpenseField, string>> {
  return moneyDraftIssues(d, todayYmd())
}

export const expenseFieldId = (candidateId: string, field: ExpenseField) => `exp-${candidateId}-${field}`
