// Accounts (expenses + income): offline-first create (queued + optimistic cache like tasks), online-only edit/delete.
// Income uses the same machinery but its own endpoint (`/income`), outbox kind and a `type` on every cached row.
import { create } from 'zustand'
import { t } from '@/i18n'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { entryApi } from '@/api/services'
import { defaultOwnership, entryType, filterEntriesLocally, INCOME_UNAVAILABLE_MESSAGE, isIncomeUnavailable, organizationalOnly } from '@/lib/accounts'
import { uid } from '@/lib/id'
import { connectivity } from '@/offline/connectivity'
import { localDb } from '@/offline/db'
import { syncEngine } from '@/offline/syncEngine'
import type { EntryType, Expense } from '@/types/models'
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

export type ExpenseInput = Omit<C.CreateExpenseRequest, 'clientId'> & {
  /** Defaults to 'expense'. */
  type?: EntryType
  /** Idempotency key. Defaults to a fresh one; the intake review passes a stable one per candidate so a retry can never save twice. */
  clientId?: string
}

function defaultCurrency() {
  return useAuthStore.getState().organization?.currency ?? 'INR'
}

/** Same filters as the server, for the offline cache and pending overlay (expenses only; see filterEntriesLocally). */
export function filterExpensesLocally(list: Expense[], q: C.ExpenseQuery): Expense[] {
  return filterEntriesLocally(list, q, 'expense', useAuthStore.getState().user?.accountType)
}

export interface EntriesResult {
  items: Expense[]
  fromCache: boolean
  /** Income only: the server has no `/income` yet (404) or the database isn't migrated (503 FEATURE_UNAVAILABLE). */
  unavailable?: boolean
}

/**
 * Fetch entries of one type. 'mine' falls back to the IndexedDB cache when offline and always shows unsynced entries.
 * Income never falls back to `/expenses`: when `/income` is unavailable the result is empty with `unavailable: true`.
 */
export async function fetchEntries(type: EntryType, q: C.ExpenseQuery): Promise<EntriesResult> {
  const userId = useAuthStore.getState().user?.id
  const accountType = useAuthStore.getState().user?.accountType
  const api = entryApi(type)
  const unavailableResult = (): EntriesResult => ({ items: [], fromCache: false, unavailable: true })
  if (q.scope === 'team') {
    try {
      // The team only ever sees the organization's money, even if a server were to send a colleague's personal entry.
      return { items: organizationalOnly(await api.list(q)), fromCache: false }
    } catch (e) {
      if (type === 'income' && isIncomeUnavailable(e)) return unavailableResult()
      throw e
    }
  }
  const pending = filterEntriesLocally(await localDb.expenses.filter((e) => !!e.pendingSync && e.userId === userId).toArray(), q, type, accountType)
  try {
    const items = await api.list({ ...q, scope: 'mine' })
    await localDb.expenses.bulkPut(items)
    return { items: [...pending, ...items], fromCache: false }
  } catch (e) {
    if (type === 'income' && isIncomeUnavailable(e)) return unavailableResult()
    if (!(e instanceof ApiError) || !e.retryable) throw e
    const all = await localDb.expenses.filter((x) => x.userId === userId).toArray()
    return { items: filterEntriesLocally(all, q, type, accountType), fromCache: true }
  }
}

export const fetchExpenses = (q: C.ExpenseQuery) => fetchEntries('expense', q)

export const expenseCommands = {
  /** Online: POST /expenses or /income. Offline / transient failure: queue it and show it immediately as pendingSync. */
  async create(input: ExpenseInput): Promise<{ data: Expense; queued: boolean }> {
    const { type = 'expense', clientId, ...fields } = input
    const body: C.CreateExpenseRequest = { ...fields, currency: fields.currency ?? defaultCurrency(), clientId: clientId ?? uid(type === 'income' ? 'i' : 'e') }
    if (connectivity.isOnline()) {
      try {
        const data = await entryApi(type).create(body)
        await localDb.expenses.put(data)
        bump()
        return { data, queued: false }
      } catch (e) {
        // A 503 is "retryable" for the outbox, but for income it means "not available here": never queue that.
        if (type === 'income' && isIncomeUnavailable(e)) throw new ApiError(404, 'NOT_FOUND', t(INCOME_UNAVAILABLE_MESSAGE))
        if (!(e instanceof ApiError) || !e.retryable) throw e
      }
    }
    const user = useAuthStore.getState().user!
    const vars = { description: fields.description, currency: body.currency, amount: fields.amount }
    await syncEngine.enqueue({ kind: type === 'income' ? 'income.create' : 'expense.create', body }, (type === 'income' ? t('Income: {description} ({currency} {amount})', vars) : t('Expense: {description} ({currency} {amount})', vars)))
    const data: Expense = {
      id: `local_${body.clientId}`,
      type,
      ownership: body.ownership ?? defaultOwnership(user.accountType),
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
    const data = await entryApi(entryType(expense)).update(expense.id, patch)
    await localDb.expenses.put(data)
    bump()
    return data
  },

  /** Deleting an unsynced entry just drops it from the outbox. */
  async remove(expense: Expense) {
    const type = entryType(expense)
    if (expense.pendingSync) {
      const clientId = expense.id.replace(/^local_/, '')
      const kind = type === 'income' ? 'income.create' : 'expense.create'
      const items = await localDb.outbox.toArray()
      const op = items.find((i) => i.op.kind === kind && i.op.body.clientId === clientId)
      if (op?.seq !== undefined) await syncEngine.discard(op.seq)
    } else {
      await entryApi(type).remove(expense.id)
    }
    await localDb.expenses.delete(expense.id)
    bump()
  },
}
