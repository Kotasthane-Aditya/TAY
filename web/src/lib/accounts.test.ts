import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACCOUNT_VIEWS,
  availableViews,
  canSeeTeam,
  categoriesFor,
  csvEscape,
  csvFilename,
  csvHeader,
  csvRows,
  ENTRY_COPY,
  entryType,
  filterEntriesLocally,
  groupByDay,
  isCategoryOf,
  isIncomeUnavailable,
  keepCategories,
  onlyType,
  parseView,
  sumAmounts,
  toCsv,
  viewFor,
  viewInfo,
  withEntryType,
} from './accounts.ts'
import { EXPENSE_META, INCOME_META, categoryMeta, categoryOptions } from '../components/expenses/categoryMeta.ts'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type Expense } from '../types/models.ts'

const row = (o: Partial<Expense> & { id: string }): Expense => ({ userId: 'u1', amount: 100, currency: 'INR', category: 'other', description: 'x', spentOn: '2026-11-10', source: 'form', createdAt: '2026-11-10T09:00:00.000Z', ...o })

test('missing type is an expense; income is income; unknown values are expenses', () => {
  assert.equal(entryType({}), 'expense')
  assert.equal(entryType({ type: undefined }), 'expense')
  assert.equal(entryType({ type: null }), 'expense')
  assert.equal(entryType({ type: 'expense' }), 'expense')
  assert.equal(entryType({ type: 'income' }), 'income')
  assert.equal(entryType({ type: 'weird' }), 'expense')
})

test('onlyType keeps one type and treats missing as expense', () => {
  const list = [row({ id: 'a' }), row({ id: 'b', type: 'income' }), row({ id: 'c', type: 'expense' }), row({ id: 'd', type: 'income' })]
  assert.deepEqual(onlyType(list, 'expense').map((e) => e.id), ['a', 'c'])
  assert.deepEqual(onlyType(list, 'income').map((e) => e.id), ['b', 'd'])
  assert.equal(withEntryType(row({ id: 'z' }), 'income').type, 'income')
})

test('category lists are per type and exactly as specified', () => {
  assert.deepEqual([...categoriesFor('income')], ['salary', 'business', 'freelance', 'investment', 'refund', 'gift', 'other'])
  assert.deepEqual([...categoriesFor('expense')], [...EXPENSE_CATEGORIES])
  for (const c of INCOME_CATEGORIES) if (c !== 'other') assert.equal(isCategoryOf('expense', c), false, `${c} must not be an expense category`)
  for (const c of EXPENSE_CATEGORIES) if (c !== 'other') assert.equal(isCategoryOf('income', c), false, `${c} must not be an income category`)
  assert.equal(isCategoryOf('income', 'other'), true)
  assert.equal(isCategoryOf('expense', 'other'), true)
  assert.equal(isCategoryOf('income', undefined), false)
})

test('keepCategories drops categories of the other type', () => {
  assert.deepEqual(keepCategories('income', ['salary', 'travel', 'other']), ['salary', 'other'])
  assert.deepEqual(keepCategories('expense', ['salary', 'travel', 'other']), ['travel', 'other'])
})

test('category meta: every category has label/icon/colour; option lists never mix', () => {
  for (const c of EXPENSE_CATEGORIES) assert.ok(EXPENSE_META[c].label && EXPENSE_META[c].icon && EXPENSE_META[c].color.startsWith('var(--exp-'))
  for (const c of INCOME_CATEGORIES) assert.ok(INCOME_META[c].label && INCOME_META[c].icon && INCOME_META[c].color.startsWith('var(--inc-'))
  assert.deepEqual(categoryOptions('income').map((o) => o.value), [...INCOME_CATEGORIES])
  assert.deepEqual(categoryOptions('expense').map((o) => o.value), [...EXPENSE_CATEGORIES])
  assert.equal(categoryMeta('income', 'salary').label, 'Salary')
  // unknown category falls back to that type's "Other", not the other type's
  assert.equal(categoryMeta('income', 'travel').label, 'Other')
  assert.equal(categoryMeta('income', 'travel').color, 'var(--inc-other)')
  assert.equal(categoryMeta('expense', 'salary').color, 'var(--exp-other)')
  assert.equal(new Set(INCOME_CATEGORIES.map((c) => INCOME_META[c].color)).size, INCOME_CATEGORIES.length)
})

test('views: fixed order, team views only with permission', () => {
  assert.deepEqual(ACCOUNT_VIEWS.map((v) => v.label), ['My expenses', 'My income', 'Team expenses', 'Team income'])
  assert.deepEqual(availableViews(true).map((v) => v.id), ['my-expenses', 'my-income', 'team-expenses', 'team-income'])
  assert.deepEqual(availableViews(false).map((v) => v.id), ['my-expenses', 'my-income'])
})

test('team rule: business account AND expense.view_all', () => {
  assert.equal(canSeeTeam('business', true), true)
  assert.equal(canSeeTeam('business', false), false) // employee without the permission
  assert.equal(canSeeTeam('individual', true), false) // individual accounts never
  assert.equal(canSeeTeam(undefined, true), false)
})

test('parseView: default, valid, invalid and forbidden team views', () => {
  assert.equal(parseView(null, true), 'my-expenses')
  assert.equal(parseView(undefined, false), 'my-expenses')
  assert.equal(parseView('', true), 'my-expenses')
  assert.equal(parseView('my-income', false), 'my-income')
  assert.equal(parseView('team-income', true), 'team-income')
  assert.equal(parseView('team-expenses', true), 'team-expenses')
  assert.equal(parseView('team-income', false), 'my-expenses')
  assert.equal(parseView('team-expenses', false), 'my-expenses')
  assert.equal(parseView('nonsense', true), 'my-expenses')
  assert.deepEqual([viewInfo('team-income').type, viewInfo('team-income').scope], ['income', 'team'])
  assert.equal(viewFor('income', 'mine'), 'my-income')
  assert.equal(viewFor('expense', 'team'), 'team-expenses')
})

test('wording per type', () => {
  assert.equal(ENTRY_COPY.expense.addLabel, 'Add expense')
  assert.equal(ENTRY_COPY.income.addLabel, 'Add income')
  assert.equal(ENTRY_COPY.income.emptyNone, 'No income recorded yet')
  assert.equal(ENTRY_COPY.income.totalLabel, 'Total income')
  assert.equal(ENTRY_COPY.expense.totalLabel, 'Total spent')
})

test('income unavailable: 404 and FEATURE_UNAVAILABLE only', () => {
  assert.equal(isIncomeUnavailable({ status: 404, code: 'NOT_FOUND' }), true)
  assert.equal(isIncomeUnavailable({ status: 404, code: 'INTERNAL' }), true)
  assert.equal(isIncomeUnavailable({ status: 503, code: 'FEATURE_UNAVAILABLE' }), true)
  assert.equal(isIncomeUnavailable({ status: 503, code: 'SERVICE_UNAVAILABLE' }), false)
  assert.equal(isIncomeUnavailable({ status: 0, code: 'NETWORK' }), false)
  assert.equal(isIncomeUnavailable({ status: 500, code: 'INTERNAL' }), false)
  assert.equal(isIncomeUnavailable(new Error('x')), false)
  assert.equal(isIncomeUnavailable(undefined), false)
})

test('offline filter: enforces type, treats cached rows without type as expenses', () => {
  const list = [
    row({ id: 'old', description: 'Taxi', category: 'travel' }), // cached before income existed
    row({ id: 'e2', type: 'expense', spentOn: '2026-11-12', description: 'Lunch', category: 'food' }),
    row({ id: 'i1', type: 'income', spentOn: '2026-11-11', description: 'Salary Nov', category: 'salary', merchant: 'Acme' }),
    row({ id: 'i2', type: 'income', spentOn: '2026-11-01', description: 'Refund', category: 'refund' }),
  ]
  assert.deepEqual(filterEntriesLocally(list, {}, 'expense').map((e) => e.id), ['e2', 'old'])
  assert.deepEqual(filterEntriesLocally(list, {}, 'income').map((e) => e.id), ['i1', 'i2'])
  assert.deepEqual(filterEntriesLocally(list, { from: '2026-11-05' }, 'income').map((e) => e.id), ['i1'])
  assert.deepEqual(filterEntriesLocally(list, { q: 'acme' }, 'income').map((e) => e.id), ['i1'])
  assert.deepEqual(filterEntriesLocally(list, { category: ['salary'] }, 'income').map((e) => e.id), ['i1'])
  // a category of the other type matches nothing instead of leaking rows
  assert.deepEqual(filterEntriesLocally(list, { category: ['travel'] }, 'income'), [])
  assert.deepEqual(filterEntriesLocally(list, { category: ['salary'] }, 'expense'), [])
})

test('sum + group by day (newest first)', () => {
  assert.equal(sumAmounts([{ amount: 0.1 }, { amount: 0.2 }]), 0.3)
  const g = groupByDay([row({ id: 'a', spentOn: '2026-11-01' }), row({ id: 'b', spentOn: '2026-11-03' }), row({ id: 'c', spentOn: '2026-11-01' })])
  assert.deepEqual(g.map(([d, xs]) => [d, xs.map((x) => x.id)]), [['2026-11-03', ['b']], ['2026-11-01', ['a', 'c']]])
})

test('CSV: Type column, member column for team, escaping, filename', () => {
  const opts = { team: false, categoryLabel: (_t: string, c: string) => c.toUpperCase(), sourceLabel: (s: string) => s }
  const items = [row({ id: 'a', type: 'income', category: 'salary', description: 'Pay, "Nov"', merchant: 'Acme', paymentMethod: 'UPI', amount: 5000 }), row({ id: 'b', category: 'food', description: 'Lunch', pendingSync: true })]
  assert.deepEqual(csvHeader(false).slice(0, 3), ['Type', 'Date', 'Category'])
  assert.deepEqual(csvHeader(true).slice(0, 4), ['Type', 'Date', 'Member', 'Category'])
  const rows = csvRows(items, opts as never)
  assert.equal(rows[0][0], 'Income')
  assert.equal(rows[1][0], 'Expense') // missing type
  assert.equal(rows[0].length, csvHeader(false).length)
  assert.equal(csvRows(items, { ...opts, team: true } as never)[0].length, csvHeader(true).length)
  assert.equal(rows[1][rows[1].length - 1], 'No') // unsynced
  assert.equal(csvEscape('Pay, "Nov"'), '"Pay, ""Nov"""')
  assert.equal(csvEscape(undefined), '')
  assert.equal(toCsv([['a', 'b'], ['c,d', 1]]), 'a,b\r\n"c,d",1')
  assert.equal(csvFilename('my-income', '2026-11-01', '2026-11-23'), 'my-income-2026-11-01-to-2026-11-23.csv')
  assert.equal(csvFilename('team-expenses', '2026-11-01', '2026-11-23'), 'team-expenses-2026-11-01-to-2026-11-23.csv')
})

// ---------- Currencies: amounts of different currencies are never added together ----------

test('currencyTotals: workspace currency first, others separate, never summed together', async () => {
  const { currencyTotals, inCurrency, otherCurrencyTotals } = await import('./accounts.ts')
  const items = [
    { amount: 80.25, currency: 'INR' },
    { amount: 120.5, currency: 'INR' },
    { amount: 25, currency: 'USD' },
    { amount: 10, currency: 'EUR' },
    { amount: 0.1, currency: 'INR' },
    { amount: 0.2, currency: 'INR' },
  ]
  assert.deepEqual(currencyTotals(items, 'INR'), [
    { currency: 'INR', total: 201.05, count: 4 },
    { currency: 'EUR', total: 10, count: 1 },
    { currency: 'USD', total: 25, count: 1 },
  ])
  assert.deepEqual(otherCurrencyTotals(items, 'INR').map((r) => r.currency), ['EUR', 'USD'])
  assert.equal(inCurrency(items, 'INR').length, 4)
  // only foreign entries: the workspace currency is still listed first with 0 entries
  assert.deepEqual(currencyTotals([{ amount: 25, currency: 'USD' }], 'INR'), [
    { currency: 'INR', total: 0, count: 0 },
    { currency: 'USD', total: 25, count: 1 },
  ])
  assert.deepEqual(currencyTotals([], 'INR'), [{ currency: 'INR', total: 0, count: 0 }])
  assert.deepEqual(otherCurrencyTotals([], 'INR'), [])
})
