// Editable expense suggestion (from voice/text intake or the quick-add bar). Nothing is saved until confirmed.
import { useId } from 'react'
import { Sparkles, Trash2 } from 'lucide-react'
import { expenseDraftIssues, expenseFieldId, type ExpenseDraft, type ExpenseField } from './expenseDraft'
import { Badge, ConfidencePill, Input, Select } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { currencySymbol, todayYmd } from '@/lib/money'
import type { ExpenseCategory } from '@/types/models'
import { CategoryIcon } from './CategoryIcon'
import { EXPENSE_CATEGORY_OPTIONS } from './categoryMeta'

interface Props {
  draft: ExpenseDraft
  index: number
  total: number
  onChange: (patch: Partial<ExpenseDraft>, field?: ExpenseField) => void
  /** Show the include toggle (review screen) or a remove button (quick add). */
  mode?: 'include' | 'remove'
  onRemove?: () => void
  /** Server-side field errors, keyed by field. */
  errors?: Partial<Record<ExpenseField, string>>
  disabled?: boolean
  /** Show client-side validation (after the first save attempt). */
  showErrors?: boolean
}

export function ExpenseDraftCard({ draft: d, index, total, onChange, mode = 'include', onRemove, errors, disabled, showErrors }: Props) {
  const uid = useId()
  const o = d.original
  const local = d.include && showErrors ? expenseDraftIssues(d) : {}
  const err = (f: ExpenseField) => errors?.[f] ?? local[f]
  const edited = (f: ExpenseField) => d.corrections.includes(f)
  const lowAmount = o.amount.confidence < 0.6 && !edited('amount')

  return (
    <article aria-labelledby={`${uid}-h`} className="rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 id={`${uid}-h`} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
          <CategoryIcon category={d.category} size={28} />
          <span className="truncate">
            Expense {total > 1 ? `${index + 1} of ${total}` : ''}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-normal text-brand-strong">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only sm:not-sr-only">AI suggested</span>
          </span>
        </h3>
        {mode === 'include' ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-fg">
            <input type="checkbox" checked={d.include} disabled={disabled} onChange={(e) => onChange({ include: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" aria-describedby={`${uid}-h`} />
            Include
          </label>
        ) : (
          onRemove && (
            <button type="button" onClick={onRemove} disabled={disabled} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand" aria-label={`Remove expense ${index + 1}`}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          )
        )}
      </header>
      <div className={cn('grid gap-3 p-4 sm:grid-cols-2', !d.include && 'opacity-50')} aria-disabled={!d.include || undefined}>
        {!d.include && <p className="text-xs text-subtle sm:col-span-2">Excluded — this expense won’t be saved.</p>}
        <p className="text-xs text-subtle sm:col-span-2">
          Heard: <q className="text-muted">{d.sourceText}</q>
        </p>
        <Input
          id={expenseFieldId(d.candidateId, 'amount')}
          label={
            <span className="inline-flex items-center gap-2">
              Amount {!edited('amount') && <ConfidencePill value={o.amount.confidence} />}
              {edited('amount') && <Badge tone="info">Edited</Badge>}
            </span>
          }
          required
          inputMode="decimal"
          value={d.amount}
          disabled={disabled || !d.include}
          leading={<span className="text-sm font-medium">{currencySymbol(d.currency)}</span>}
          onChange={(e) => onChange({ amount: e.target.value }, 'amount')}
          error={d.include ? err('amount') : undefined}
          hint={lowAmount ? 'Please check the amount' : d.currency !== 'INR' ? `Currency: ${d.currency}` : undefined}
          className={lowAmount ? 'border-warning' : undefined}
        />
        <div className="flex items-end gap-2">
          <Select
            id={expenseFieldId(d.candidateId, 'category')}
            label="Category"
            wrapperClassName="flex-1"
            value={d.category}
            disabled={disabled || !d.include}
            onChange={(e) => onChange({ category: e.target.value as ExpenseCategory }, 'category')}
            options={EXPENSE_CATEGORY_OPTIONS}
          />
          <CategoryIcon category={d.category} size={40} className="mb-0" />
        </div>
        <Input
          id={expenseFieldId(d.candidateId, 'description')}
          label="Description"
          required
          wrapperClassName="sm:col-span-2"
          value={d.description}
          maxLength={200}
          disabled={disabled || !d.include}
          onChange={(e) => onChange({ description: e.target.value }, 'description')}
          error={d.include ? err('description') : undefined}
        />
        <Input
          id={expenseFieldId(d.candidateId, 'spentOn')}
          type="date"
          label="Date"
          required
          max={todayYmd()}
          value={d.spentOn}
          disabled={disabled || !d.include}
          onChange={(e) => onChange({ spentOn: e.target.value }, 'spentOn')}
          error={d.include ? err('spentOn') : undefined}
        />
        <Input
          id={expenseFieldId(d.candidateId, 'merchant')}
          label="Merchant"
          value={d.merchant}
          maxLength={120}
          placeholder="Optional"
          disabled={disabled || !d.include}
          onChange={(e) => onChange({ merchant: e.target.value }, 'merchant')}
          error={errors?.merchant}
          hint={d.paymentMethod ? `Paid by ${d.paymentMethod}` : undefined}
        />
      </div>
    </article>
  )
}
