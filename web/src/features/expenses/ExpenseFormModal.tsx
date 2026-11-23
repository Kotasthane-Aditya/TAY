// Manual entry / edit dialog for an Accounts entry. The type (expense or income) is fixed by the view it was opened from.
import { useEffect, useState } from 'react'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { CategoryIcon } from '@/components/expenses/CategoryIcon'
import { categoryOptions } from '@/components/expenses/categoryMeta'
import { expenseDraftIssues, parseAmountInput } from '@/components/expenses/expenseDraft'
import { Modal } from '@/components/ui/Modal'
import { Button, Input, Select } from '@/components/ui/primitives'
import { CURRENCIES, currencySymbol, todayYmd } from '@/lib/money'
import { expenseCommands } from '@/store/expenseStore'
import { fetchTasks } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { ENTRY_COPY, entryType } from '@/lib/accounts'
import type { EntryCategory, EntryType, Expense, Task } from '@/types/models'

const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Other']

interface FormState {
  amount: string
  currency: string
  category: EntryCategory
  description: string
  spentOn: string
  merchant: string
  paymentMethod: string
  taskId: string
}

function initial(e: Expense | undefined, currency: string, prefill?: Partial<FormState>): FormState {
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
    }
  }
  return { amount: '', currency, category: 'other', description: '', spentOn: todayYmd(), merchant: '', paymentMethod: '', taskId: '', ...prefill }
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
  const type = expense ? entryType(expense) : typeProp
  const income = type === 'income'
  const copy = ENTRY_COPY[type]
  const [f, setF] = useState<FormState>(() => initial(expense, defaultCurrency, prefill))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [tasks, setTasks] = useState<Task[]>([])

  useEffect(() => {
    if (!open) return
    setF(initial(expense, defaultCurrency, prefill))
    setErrors({})
    // Linking to a task is optional; load open tasks lazily (cached when offline).
    if (income) setTasks([])
    else
      fetchTasks({ scope: 'mine', status: ['pending', 'in_progress', 'overdue'], sort: '-updatedAt' })
        .then((r) => setTasks(r.items.filter((t) => !t.id.startsWith('local_')).slice(0, 100)))
        .catch(() => setTasks([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense?.id, type])

  const upd = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((s) => ({ ...s, [k]: v }))
    if (errors[k]) setErrors(({ [k]: _omit, ...rest }) => rest)
  }

  async function save() {
    const local = expenseDraftIssues(f)
    if (income && local.description) local.description = 'Describe the income'
    setErrors(local as Record<string, string>)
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
        if (!income && f.taskId !== (expense.taskId ?? '')) patch.taskId = f.taskId || undefined
        if (Object.keys(patch).length) {
          await expenseCommands.update(expense, patch)
          toast({ kind: 'success', title: income ? 'Income updated' : 'Expense updated' })
        } else toast({ kind: 'info', title: 'No changes to save' })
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
          source: 'form',
        })
        toast(res.queued ? { kind: 'warning', title: 'Saved offline', body: `The ${copy.noun} entry will sync when you’re back online.` } : { kind: 'success', title: income ? 'Income added' : 'Expense added' })
      }
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields)
      toast({ kind: 'error', title: income ? (expense ? 'Couldn’t update the income' : 'Couldn’t add the income') : expense ? 'Couldn’t update the expense' : 'Couldn’t add the expense', body: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const taskOptions = tasks.map((t) => ({ value: t.id, label: t.number ? `${t.number} · ${t.title}` : t.title }))
  if (f.taskId && !taskOptions.some((o) => o.value === f.taskId)) taskOptions.unshift({ value: f.taskId, label: 'Linked task' })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={expense ? copy.editTitle : copy.addLabel}
      description={expense ? undefined : income ? 'Record money you received. Only you can edit your entries.' : 'Log something you spent. Only you can edit your entries.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {expense ? 'Save changes' : copy.addLabel}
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
          label="Amount"
          required
          inputMode="decimal"
          value={f.amount}
          onChange={(e) => upd('amount', e.target.value)}
          error={errors.amount}
          leading={<span className="text-sm font-medium">{currencySymbol(f.currency)}</span>}
          placeholder="0"
        />
        <Select label="Currency" value={f.currency} onChange={(e) => upd('currency', e.target.value)} error={errors.currency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        <div className="flex items-end gap-2 sm:col-span-2">
          <Select label="Category" wrapperClassName="flex-1" value={f.category} onChange={(e) => upd('category', e.target.value as EntryCategory)} error={errors.category} options={categoryOptions(type)} />
          <CategoryIcon type={type} category={f.category} size={40} />
        </div>
        <Input
          id="expense-form-description"
          label={income ? 'Income description' : 'Description'}
          required
          maxLength={200}
          wrapperClassName="sm:col-span-2"
          value={f.description}
          onChange={(e) => upd('description', e.target.value)}
          error={errors.description}
          placeholder={income ? 'e.g. October salary' : 'e.g. Cab to the client office'}
        />
        <Input id="expense-form-spentOn" type="date" label={income ? 'Received on' : 'Spent on'} required max={todayYmd()} value={f.spentOn} onChange={(e) => upd('spentOn', e.target.value)} error={errors.spentOn} />
        <Input label={income ? 'Source' : 'Merchant'} maxLength={120} value={f.merchant} onChange={(e) => upd('merchant', e.target.value)} error={errors.merchant} placeholder={income ? 'e.g. Acme Corp (optional)' : 'Optional'} />
        <Select label={income ? 'Received via' : 'Paid by'} value={f.paymentMethod} onChange={(e) => upd('paymentMethod', e.target.value)} placeholder="Not specified" options={PAYMENT_METHODS.map((p) => ({ value: p, label: p }))} />
        {!income && <Select label="Linked task" value={f.taskId} onChange={(e) => upd('taskId', e.target.value)} error={errors.taskId} placeholder="None" options={taskOptions} />}
      </form>
    </Modal>
  )
}
