// Manual entry / edit dialog for an Accounts entry. The type (expense or income) is fixed by the view it was opened from.
import { useEffect, useState } from 'react'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { CategoryIcon } from '@/components/expenses/CategoryIcon'
import { categoryOptions } from '@/components/expenses/categoryMeta'
import { expenseDraftIssues, parseAmountInput } from '@/components/expenses/expenseDraft'
import { Modal } from '@/components/ui/Modal'
import { Button, Input, Segmented, Select } from '@/components/ui/primitives'
import { CURRENCIES, currencySymbol, todayYmd } from '@/lib/money'
import { expenseCommands } from '@/store/expenseStore'
import { fetchTasks } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { defaultOwnership, ENTRY_COPY, entryType, OWNERSHIP_LABEL, OWNERSHIPS, ownershipOf } from '@/lib/accounts'
import { useAuthStore } from '@/store/authStore'
import type { EntryCategory, EntryType, Expense, Ownership, Task } from '@/types/models'
import { tx, useT } from '@/i18n'

// The stored value stays the English name (it is sent to the API); only the label shown is translated.
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Other']
const PAYMENT_LABELS: Record<string, string> = { Cash: tx('Cash'), UPI: tx('UPI'), Card: tx('Card'), 'Bank transfer': tx('Bank transfer'), Other: tx('Other') }
// Messages of the shared draft validator (components/expenses/expenseDraft.ts is English-only); translated when shown here.
const DRAFT_ISSUES = [tx('Enter an amount greater than 0'), tx('Add a short description'), tx('Pick a date'), tx('The date can’t be in the future')]
void DRAFT_ISSUES

interface FormState {
  amount: string
  currency: string
  category: EntryCategory
  description: string
  spentOn: string
  merchant: string
  paymentMethod: string
  taskId: string
  /** Whose money it is: defaults from the account type (business -> organizational, individual -> personal). */
  ownership: Ownership
}

function initial(e: Expense | undefined, currency: string, accountType: string | undefined, prefill?: Partial<FormState>): FormState {
  if (e) {
    return {
      amount: String(e.amount),
      currency: e.currency,
      category: e.category,
      description: e.description,
      spentOn: e.spentOn,
      merchant: e.merchant ?? '',
      paymentMethod: e.paymentMethod ?? '',
      taskId: e.taskId ?? '',
      ownership: ownershipOf(e, accountType),
    }
  }
  return { amount: '', currency, category: 'other', description: '', spentOn: todayYmd(), merchant: '', paymentMethod: '', taskId: '', ownership: defaultOwnership(accountType), ...prefill }
}

export function ExpenseFormModal({
  open,
  type: typeProp = 'expense',
  expense,
  defaultCurrency,
  prefill,
  onClose,
}: {
  open: boolean
  /** Type for a new entry (edit mode uses the entry's own type). */
  type?: EntryType
  /** Present = edit mode. */
  expense?: Expense
  defaultCurrency: string
  prefill?: Partial<FormState>
  onClose: () => void
}) {
  const { t } = useT()
  const type = expense ? entryType(expense) : typeProp
  const income = type === 'income'
  const copy = ENTRY_COPY[type]
  const accountType = useAuthStore((s) => s.user?.accountType)
  const [f, setF] = useState<FormState>(() => initial(expense, defaultCurrency, accountType, prefill))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [tasks, setTasks] = useState<Task[]>([])

  useEffect(() => {
    if (!open) return
    setF(initial(expense, defaultCurrency, accountType, prefill))
    setErrors({})
    // Linking to a task is optional; load open tasks lazily (cached when offline).
    if (income) setTasks([])
    else
      fetchTasks({ scope: 'mine', status: ['pending', 'in_progress', 'overdue'], sort: '-updatedAt' })
        .then((r) => setTasks(r.items.filter((task) => !task.id.startsWith('local_')).slice(0, 100)))
        .catch(() => setTasks([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense?.id, type])

  const upd = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((s) => ({ ...s, [k]: v }))
    if (errors[k]) setErrors(({ [k]: _omit, ...rest }) => rest)
  }

  async function save() {
    const local = expenseDraftIssues(f)
    if (income && local.description) local.description = t('Describe the income')
    setErrors(Object.fromEntries(Object.entries(local).map(([k, v]) => [k, t(v)])))
    if (Object.keys(local).length) {
      document.getElementById(`expense-form-${Object.keys(local)[0]}`)?.focus()
      return
    }
    const amount = parseAmountInput(f.amount)
    setBusy(true)
    try {
      if (expense) {
        const patch: C.UpdateExpenseRequest = {}
        if (amount !== expense.amount) patch.amount = amount
        if (f.currency !== expense.currency) patch.currency = f.currency
        if (f.category !== expense.category) patch.category = f.category
        if (f.description.trim() !== expense.description) patch.description = f.description.trim()
        if (f.spentOn !== expense.spentOn) patch.spentOn = f.spentOn
        if (f.merchant.trim() !== (expense.merchant ?? '')) patch.merchant = f.merchant.trim()
        if (f.paymentMethod !== (expense.paymentMethod ?? '')) patch.paymentMethod = f.paymentMethod
        if (f.ownership !== ownershipOf(expense, accountType)) patch.ownership = f.ownership
        if (!income && f.taskId !== (expense.taskId ?? '')) patch.taskId = f.taskId || undefined
        if (Object.keys(patch).length) {
          await expenseCommands.update(expense, patch)
          toast({ kind: 'success', title: income ? t('Income updated') : t('Expense updated') })
        } else toast({ kind: 'info', title: t('No changes to save') })
      } else {
        const res = await expenseCommands.create({
          type,
          amount,
          currency: f.currency,
          category: f.category,
          description: f.description.trim(),
          spentOn: f.spentOn,
          merchant: f.merchant.trim() || undefined,
          paymentMethod: f.paymentMethod || undefined,
          taskId: income ? undefined : f.taskId || undefined,
          ownership: f.ownership,
          source: 'form',
        })
        toast(res.queued ? { kind: 'warning', title: t('Saved offline'), body: income ? t('The income entry will sync when you’re back online.') : t('The expense entry will sync when you’re back online.') } : { kind: 'success', title: income ? t('Income added') : t('Expense added') })
      }
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields)
      toast({ kind: 'error', title: income ? (expense ? t('Couldn’t update the income') : t('Couldn’t add the income')) : expense ? t('Couldn’t update the expense') : t('Couldn’t add the expense'), body: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const taskOptions = tasks.map((task) => ({ value: task.id, label: task.number ? `${task.number} · ${task.title}` : task.title }))
  if (f.taskId && !taskOptions.some((o) => o.value === f.taskId)) taskOptions.unshift({ value: f.taskId, label: t('Linked task') })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={expense ? t(copy.editTitle) : t(copy.addLabel)}
      description={expense ? undefined : income ? t('Record money you received. Only you can edit your entries.') : t('Log something you spent. Only you can edit your entries.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('Cancel')}</Button>
          <Button loading={busy} onClick={() => void save()}>
            {expense ? t('Save changes') : t(copy.addLabel)}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Input
          id="expense-form-amount"
          label={t('Amount')}
          required
          inputMode="decimal"
          value={f.amount}
          onChange={(e) => upd('amount', e.target.value)}
          error={errors.amount}
          leading={<span className="text-sm font-medium">{currencySymbol(f.currency)}</span>}
          placeholder="0"
        />
        <Select label={t('Currency')} value={f.currency} onChange={(e) => upd('currency', e.target.value)} error={errors.currency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        <div className="flex items-end gap-2 sm:col-span-2">
          <Select label={t('Category')} wrapperClassName="flex-1" value={f.category} onChange={(e) => upd('category', e.target.value as EntryCategory)} error={errors.category} options={categoryOptions(type).map((o) => ({ ...o, label: t(o.label) }))} />
          <CategoryIcon type={type} category={f.category} size={40} />
        </div>
        <Input
          id="expense-form-description"
          label={income ? t('Income description') : t('Description')}
          required
          maxLength={200}
          wrapperClassName="sm:col-span-2"
          value={f.description}
          onChange={(e) => upd('description', e.target.value)}
          error={errors.description}
          placeholder={income ? t('e.g. October salary') : t('e.g. Cab to the client office')}
        />
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm font-medium text-fg">{t('Whose is it?')}</span>
          <div>
            <Segmented<Ownership> label={t('Personal or organizational')} value={f.ownership} onChange={(v) => upd('ownership', v)} options={OWNERSHIPS.map((o) => ({ value: o, label: t(OWNERSHIP_LABEL[o]) }))} />
          </div>
        </div>
        <Input id="expense-form-spentOn" type="date" label={income ? t('Received on') : t('Spent on')} required max={todayYmd()} value={f.spentOn} onChange={(e) => upd('spentOn', e.target.value)} error={errors.spentOn} />
        <Input label={income ? t('Source') : t('Merchant')} maxLength={120} value={f.merchant} onChange={(e) => upd('merchant', e.target.value)} error={errors.merchant} placeholder={income ? t('e.g. Acme Corp (optional)') : t('Optional')} />
        <Select label={income ? t('Received via') : t('Paid by')} value={f.paymentMethod} onChange={(e) => upd('paymentMethod', e.target.value)} placeholder={t('Not specified')} options={PAYMENT_METHODS.map((p) => ({ value: p, label: t(PAYMENT_LABELS[p]) }))} />
        {!income && <Select label={t('Linked task')} value={f.taskId} onChange={(e) => upd('taskId', e.target.value)} error={errors.taskId} placeholder={t('None')} options={taskOptions} />}
      </form>
    </Modal>
  )
}
