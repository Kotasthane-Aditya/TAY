import { Briefcase, Car, Fuel, HeartPulse, Lightbulb, type LucideIcon, Paperclip, Receipt, ShoppingBag, UtensilsCrossed } from 'lucide-react'
import { EXPENSE_CATEGORIES, type Expense, type ExpenseCategory } from '@/types/models'
import { cn } from '@/lib/format'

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

export const EXPENSE_CATEGORY_OPTIONS = EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_META[c].label }))

export const SOURCE_LABEL: Record<Expense['source'], string> = { voice: 'Voice', text: 'Text', form: 'Form' }

/** Round tinted icon for a category. Decorative; pair it with the category label in text. */
export function CategoryIcon({ category, size = 36, className }: { category: ExpenseCategory; size?: number; className?: string }) {
  const meta = EXPENSE_META[category] ?? EXPENSE_META.other
  const Icon = meta.icon
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full', className)}
      style={{ width: size, height: size, color: meta.color, background: `color-mix(in oklab, ${meta.color} 14%, transparent)` }}
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} />
    </span>
  )
}
