import { Banknote, Briefcase, Car, Coins, Fuel, Gift, HeartPulse, Laptop, Lightbulb, type LucideIcon, Paperclip, Receipt, ShoppingBag, Store, TrendingUp, Undo2, UtensilsCrossed } from 'lucide-react'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type EntryCategory, type EntryType, type Expense, type ExpenseCategory, type IncomeCategory } from '../../types/models.ts'

/** Translation marker. This file is loaded by the plain-Node test runner (no `@/` alias): labels stay English keys and the place that shows one calls `t(label)`. */
const tx = (s: string) => s

export const EXPENSE_META: Record<ExpenseCategory, { label: string; icon: LucideIcon; color: string }> = {
  travel: { label: tx('Travel'), icon: Car, color: 'var(--exp-travel)' },
  food: { label: tx('Food & meals'), icon: UtensilsCrossed, color: 'var(--exp-food)' },
  fuel: { label: tx('Fuel'), icon: Fuel, color: 'var(--exp-fuel)' },
  office: { label: tx('Office supplies'), icon: Paperclip, color: 'var(--exp-office)' },
  utilities: { label: tx('Utilities & bills'), icon: Lightbulb, color: 'var(--exp-utilities)' },
  client: { label: tx('Client & entertainment'), icon: Briefcase, color: 'var(--exp-client)' },
  medical: { label: tx('Medical'), icon: HeartPulse, color: 'var(--exp-medical)' },
  shopping: { label: tx('Shopping'), icon: ShoppingBag, color: 'var(--exp-shopping)' },
  other: { label: tx('Other'), icon: Receipt, color: 'var(--exp-other)' },
}

export const INCOME_META: Record<IncomeCategory, { label: string; icon: LucideIcon; color: string }> = {
  salary: { label: tx('Salary'), icon: Banknote, color: 'var(--inc-salary)' },
  business: { label: tx('Business'), icon: Store, color: 'var(--inc-business)' },
  freelance: { label: tx('Freelance'), icon: Laptop, color: 'var(--inc-freelance)' },
  investment: { label: tx('Investment'), icon: TrendingUp, color: 'var(--inc-investment)' },
  refund: { label: tx('Refund'), icon: Undo2, color: 'var(--inc-refund)' },
  gift: { label: tx('Gift'), icon: Gift, color: 'var(--inc-gift)' },
  other: { label: tx('Other'), icon: Coins, color: 'var(--inc-other)' },
}

export const EXPENSE_CATEGORY_OPTIONS = EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_META[c].label }))
export const INCOME_CATEGORY_OPTIONS = INCOME_CATEGORIES.map((c) => ({ value: c, label: INCOME_META[c].label }))

type Meta = { label: string; icon: LucideIcon; color: string }

/** Label (English key: show it with `t(meta.label)`) / icon / colour for a category of the given type. Unknown categories fall back to that type's "Other". */
export function categoryMeta(type: EntryType, category: EntryCategory | string): Meta {
  if (type === 'income') return INCOME_META[category as IncomeCategory] ?? INCOME_META.other
  return EXPENSE_META[category as ExpenseCategory] ?? EXPENSE_META.other
}

/** Category dropdown/filter options for one type only: expense and income lists never mix. */
export function categoryOptions(type: EntryType) {
  return type === 'income' ? INCOME_CATEGORY_OPTIONS : EXPENSE_CATEGORY_OPTIONS
}

export const SOURCE_LABEL: Record<Expense['source'], string> = { voice: tx('Voice'), text: tx('Text'), form: tx('Form') }
