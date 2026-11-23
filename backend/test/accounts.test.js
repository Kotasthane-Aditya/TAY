import assert from 'node:assert/strict';
import test from 'node:test';
import { INCOME_CATEGORIES, mapExpense, schemasFor } from '../src/routes/expenses.js';
import { EXPENSE_CATEGORIES } from '../src/ai/heuristic.js';

const row = (over = {}) => ({
  id: 'e1', org_id: 'o1', user_id: 'u1', user_name: 'A', amount: '10.50', currency: 'INR', category: 'food', description: 'x', spent_on: '2026-11-01',
  payment_method: null, merchant: null, source: 'form', task_id: null, created_at: new Date('2026-11-01T00:00:00Z'), updated_at: null, account_type: 'BUSINESS', entry_type: 'expense', ...over,
});
const body = (over = {}) => ({ clientId: 'c1', amount: 100, category: 'food', description: 'lunch', spentOn: '2026-11-01', ...over });

test('mapExpense: type defaults to expense and income keeps its own categories', () => {
  assert.equal(mapExpense(row()).type, 'expense');
  assert.equal(mapExpense(row({ entry_type: undefined })).type, 'expense', 'rows from a database without the column are expenses');
  const inc = mapExpense(row({ entry_type: 'income', category: 'salary' }));
  assert.equal(inc.type, 'income');
  assert.equal(inc.category, 'salary');
  assert.equal(mapExpense(row({ entry_type: 'income', category: 'food' })).category, 'other', 'an expense category on an income row falls back to other');
  assert.equal(mapExpense(row({ category: 'salary' })).category, 'other', 'an income category on an expense row falls back to other');
  assert.equal(inc.amount, 10.5);
});

test('income and expense categories are separate lists that both end with other', () => {
  assert.ok(INCOME_CATEGORIES.includes('salary') && INCOME_CATEGORIES.includes('other'));
  assert.ok(!INCOME_CATEGORIES.includes('food') && !EXPENSE_CATEGORIES.includes('salary'));
});

test('create schema validates the category against the entry type', () => {
  const exp = schemasFor('expense').create;
  const inc = schemasFor('income').create;
  assert.ok(exp.safeParse(body()).success);
  assert.ok(!exp.safeParse(body({ category: 'salary' })).success);
  assert.ok(inc.safeParse(body({ category: 'salary' })).success);
  const bad = inc.safeParse(body({ category: 'food' }));
  assert.ok(!bad.success);
  assert.equal(bad.error.issues[0].message, 'Pick a category');
});

test('create schema: amount and description rules apply to income, with income wording', () => {
  const inc = schemasFor('income').create;
  assert.ok(!inc.safeParse(body({ category: 'salary', amount: 0 })).success);
  assert.ok(!inc.safeParse(body({ category: 'salary', amount: 1.234 })).success);
  const noDesc = inc.safeParse(body({ category: 'salary', description: '  ' }));
  assert.equal(noDesc.error.issues[0].message, 'Describe the income');
  assert.equal(schemasFor('expense').create.safeParse(body({ description: '' })).error.issues[0].message, 'Describe the expense');
});

test('update schema: a partial update checks the category against the entry type', () => {
  assert.ok(schemasFor('income').update.safeParse({ category: 'gift' }).success);
  assert.ok(!schemasFor('income').update.safeParse({ category: 'travel' }).success);
  assert.ok(schemasFor('expense').update.safeParse({ amount: 5 }).success);
});
