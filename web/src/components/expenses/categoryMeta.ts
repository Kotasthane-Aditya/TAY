import { Banknote, Briefcase, Car, Coins, Fuel, Gift, HeartPulse, Laptop, Lightbulb, type LucideIcon, Paperclip, Receipt, ShoppingBag, Store, TrendingUp, Undo2, UtensilsCrossed } from 'lucide-react'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type EntryCategory, type EntryType, type Expense, type ExpenseCategory, type IncomeCategory } from '../../types/models.ts'

export const EXPENSE_META: Record<ExpenseCategory, { label: string; icon: LucideIcon; color: string }> = {
  travel: { label: 'Travel', icon: Car, color: 'var(--exp-travel)' },
  food: { label: 'Food & meals', icon: UtensilsCrossed, color: 'var(--exp-food)' },
  fuel: { label: 'Fuel', icon: Fuel, color: 'var(--exp-fuel)' },
  office: { label: 'Office supplies', icon: Paperclip, color: 'var(--exp-office)' },
  utilities: { label: 'Utilities & bills', icon: Lightbulb, color: 'var(--exp-utilities)' },
  client: { label: 'Client & entertainment', icon: Briefcase, color: 'var(--exp-client)' },
  medical: { label: 'Medical', icon: HeartPulse, color: 'var(--exp-medical)' },
  shopping: { label: 'Shopping', icon: ShoppingBag, color: 'var(--exp-shopping)' },
  other: { label: 'Other', icon: Receipt, color: 'var(--exp-other)' },
}

export const INCOME_META: Record<IncomeCategory, { label: string; icon: LucideIcon; color: string }> = {
  salary: { label: 'Salary', icon: Banknote, color: 'var(--inc-salary)' },
  business: { label: 'Business', icon: Store, color: 'var(--inc-business)' },
  freelance: { label: 'Freelance', icon: Laptop, color: 'var(--inc-freelance)' },
  investment: { label: 'Investment', icon: TrendingUp, color: 'var(--inc-investment)' },
  refund: { label: 'Refund', icon: Undo2, color: 'var(--inc-refund)' },
  gift: { label: 'Gift', icon: Gift, color: 'var(--inc-gift)' },
  other: { label: 'Other', icon: Coins, color: 'var(--inc-other)' },
}

export const EXPENSE_CATEGORY_OPTIONS = EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_META[c].label }))
export const INCOME_CATEGORY_OPTIONS = INCOME_CATEGORIES.map((c) => ({ value: c, label: INCOME_META[c].label }))

type Meta = { label: string; icon: LucideIcon; color: string }

/** Label/icon/colour for a category of the given type. Unknown categories fall back to that type's "Other". */
export function categoryMeta(type: EntryType, category: EntryCategory | string): Meta {
  if (type === 'income') return INCOME_META[category as IncomeCategory] ?? INCOME_META.other
  return EXPENSE_META[category as ExpenseCategory] ?? EXPENSE_META.other
}

/** Category dropdown/filter options for one type only: expense and income lists never mix. */
export function categoryOptions(type: EntryType) {
  return type === 'income' ? INCOME_CATEGORY_OPTIONS : EXPENSE_CATEGORY_OPTIONS
}

export const SOURCE_LABEL: Record<Expense['source'], string> = { voice: 'Voice', text: 'Text', form: 'Form' }
