// Expenses rough book: offline-first create (queued + optimistic cache like tasks), online-only edit/delete.
import { create } from 'zustand'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { expenseApi } from '@/api/services'
import { uid } from '@/lib/id'
import { connectivity } from '@/offline/connectivity'
import { localDb } from '@/offline/db'
import { syncEngine } from '@/offline/syncEngine'
import type { Expense } from '@/types/models'
import { useAuthStore } from './authStore'

interface ExpenseState {
  /** Bumped after every mutation (and after sync) so views refetch. */
  revision: number
  bump(): void
}

export const useExpenseStore = create<ExpenseState>((set, get) => ({
  revision: 0,
  bump: () => set({ revision: get().revision + 1 }),
}))

const bump = () => useExpenseStore.getState().bump()

// Refetch when the outbox syncs a queued expense, so "Waiting to sync" entries flip to synced.
let lastPending = -1
syncEngine.subscribe(() => {
  void localDb.expenses
    .filter((e) => !!e.pendingSync)
    .count()
    .then((n) => {
      if (lastPending !== -1 && n < lastPending) bump()
      lastPending = n
    })
    .catch(() => {})
})

export type ExpenseInput = Omit<C.CreateExpenseRequest, 'clientId'>

function defaultCurrency() {
  return useAuthStore.getState().organization?.currency ?? 'INR'
}

/** Same filters as the server, for the offline cache and pending overlay. */
export function filterExpensesLocally(list: Expense[], q: C.ExpenseQuery): Expense[] {
  let out = list
  if (q.from) out = out.filter((e) => e.spentOn >= q.from!)
  if (q.to) out = out.filter((e) => e.spentOn <= q.to!)
  if (q.category?.length) out = out.filter((e) => q.category!.includes(e.category))
  if (q.q) {
    const s = q.q.toLowerCase()
    out = out.filter((e) => e.description.toLowerCase().includes(s) || e.merchant?.toLowerCase().includes(s))
  }
  return [...out].sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt))
}

/** Fetch expenses. 'mine' falls back to the IndexedDB cache when offline and always shows unsynced entries. */
export async function fetchExpenses(q: C.ExpenseQuery): Promise<{ items: Expense[]; fromCache: boolean }> {
  const userId = useAuthStore.getState().user?.id
  if (q.scope === 'team') return { items: await expenseApi.list(q), fromCache: false }
  const pending = filterExpensesLocally(await localDb.expenses.filter((e) => !!e.pendingSync && e.userId === userId).toArray(), q)
  try {
    const items = await expenseApi.list({ ...q, scope: 'mine' })
    await localDb.expenses.bulkPut(items)
    return { items: [...pending, ...items], fromCache: false }
  } catch (e) {
    if (!(e instanceof ApiError) || !e.retryable) throw e
    const all = await localDb.expenses.filter((x) => x.userId === userId).toArray()
    return { items: filterExpensesLocally(all, q), fromCache: true }
  }
}

export const expenseCommands = {
  /** Online: POST /expenses. Offline / transient failure: queue it and show it immediately as pendingSync. */
  async create(input: ExpenseInput): Promise<{ data: Expense; queued: boolean }> {
    const body: C.CreateExpenseRequest = { ...input, currency: input.currency ?? defaultCurrency(), clientId: uid('e') }
    if (connectivity.isOnline()) {
      try {
        const data = await expenseApi.create(body)
        await localDb.expenses.put(data)
        bump()
        return { data, queued: false }
      } catch (e) {
        if (!(e instanceof ApiError) || !e.retryable) throw e
      }
    }
    const user = useAuthStore.getState().user!
    await syncEngine.enqueue({ kind: 'expense.create', body }, `Expense: ${input.description} (${body.currency} ${input.amount})`)
    const data: Expense = {
      id: `local_${body.clientId}`,
      orgId: user.orgId,
      userId: user.id,
      userName: user.name,
      amount: body.amount,
      currency: body.currency!,
      category: body.category,
      description: body.description,
      spentOn: body.spentOn,
      merchant: body.merchant,
      paymentMethod: body.paymentMethod,
      source: body.source,
      taskId: body.taskId,
      createdAt: new Date().toISOString(),
      pendingSync: true,
    }
    await localDb.expenses.put(data)
    bump()
    return { data, queued: true }
  },

  async update(expense: Expense, patch: C.UpdateExpenseRequest) {
    const data = await expenseApi.update(expense.id, patch)
    await localDb.expenses.put(data)
    bump()
    return data
  },

  /** Deleting an unsynced entry just drops it from the outbox. */
  async remove(expense: Expense) {
    if (expense.pendingSync) {
      const clientId = expense.id.replace(/^local_/, '')
      const items = await localDb.outbox.toArray()
      const op = items.find((i) => i.op.kind === 'expense.create' && i.op.body.clientId === clientId)
      if (op?.seq !== undefined) await syncEngine.discard(op.seq)
    } else {
      await expenseApi.remove(expense.id)
    }
    await localDb.expenses.delete(expense.id)
    bump()
  },
}
