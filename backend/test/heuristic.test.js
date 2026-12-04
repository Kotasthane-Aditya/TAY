import test from 'node:test';
import assert from 'node:assert/strict';
import { HeuristicAiProvider } from '../src/ai/heuristic.js';

const provider = new HeuristicAiProvider();
const REF = '2026-10-07T06:30:00.000Z'; // Wed 7 Oct 2026, 12:00 IST
const CATEGORIES = [
  { id: 'cat_fin', name: 'Finance', prefix: 'FIN' },
  { id: 'cat_hr', name: 'Human Resources', prefix: 'HR' },
  { id: 'cat_sales', name: 'Client Work', prefix: 'SALES' },
];
const run = (text, extra = {}) =>
  provider.extract({ text, language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, multi: true, categories: CATEGORIES, ...extra });

test('splits continuous dictation into two candidates', async () => {
  const res = await run('Um, so I need to send the quarterly budget report to finance by Friday, it is urgent. Also follow up with the client about the proposal next Tuesday.');
  assert.equal(res.candidates.length, 2);
  const [first, second] = res.candidates;

  assert.equal(first.actionItem.value, 'Send the quarterly budget report to finance');
  assert.equal(first.priority.value, 'high');
  assert.equal(first.priority.confidence, 0.92);
  assert.equal(first.deadline.ambiguous, false);
  assert.equal(first.deadline.phrase, 'Friday');
  assert.equal(first.deadline.value, '2026-10-09T12:30:00.000Z'); // Friday 18:00 IST
  assert.equal(first.category.categoryId, 'cat_fin');
  assert.ok(first.tags.value.includes('budget') && first.tags.value.includes('report'));

  assert.equal(second.actionItem.value, 'Follow up with the client about the proposal');
  assert.equal(second.deadline.ambiguous, true);
  assert.equal(second.deadline.confidence, 0.55);
  assert.equal(second.deadline.alternatives.length, 2);
  assert.ok(new Date(second.deadline.alternatives[0].value) < new Date(second.deadline.alternatives[1].value));
  assert.equal(second.followUp.required, true);
  assert.equal(second.followUp.urgency, 'medium');
  assert.ok(new Date(second.followUp.dueAt) <= new Date(second.deadline.value), 'follow-up never after the deadline');
  assert.ok(second.tags.value.includes('follow-up'));
  assert.equal(res.promptVersion, 'extract-v5');
});

test('resolves "end of month" to the last day at 18:00 local', async () => {
  const res = await run('Call the bank about the GST refund by end of month', { multi: false });
  assert.equal(res.candidates.length, 1);
  const c = res.candidates[0];
  assert.equal(c.deadline.phrase, 'end of month');
  assert.equal(c.deadline.value, '2026-10-31T12:30:00.000Z'); // 31 Oct 18:00 IST
  assert.equal(c.deadline.confidence, 0.82);
  assert.equal(c.actionItem.value, 'Call the bank about the GST refund');
});

test('discards small talk', async () => {
  const res = await run('Book the venue for the offsite tomorrow. Thanks, that\'s it.');
  assert.equal(res.candidates.length, 1);
  assert.match(res.discardedText, /^Thanks, that's it/);
  const only = await run('Thanks, bye');
  assert.equal(only.candidates.length, 0);
  assert.equal(only.discardedText, 'Thanks, bye');
});

test('detects categories by name, prefix and keywords', async () => {
  const byName = await run('Update the finance tracker', { multi: false });
  assert.equal(byName.candidates[0].category.categoryId, 'cat_fin');
  assert.equal(byName.candidates[0].category.confidence, 0.9);

  const byPrefix = await run('Prepare the HR newsletter', { multi: false });
  assert.equal(byPrefix.candidates[0].category.categoryId, 'cat_hr');

  const byKeyword = await run('Schedule an interview with the new candidate', { multi: false });
  assert.equal(byKeyword.candidates[0].category.label, 'Human Resources');
  assert.equal(byKeyword.candidates[0].category.categoryId, 'cat_hr');
  assert.ok(byKeyword.candidates[0].category.confidence > 0.5 && byKeyword.candidates[0].category.confidence <= 0.85);

  const none = await run('Water the plants', { multi: false });
  assert.equal(none.candidates[0].category.confidence, 0);
  assert.equal(none.candidates[0].category.categoryId, undefined);
});

test('no deadline + follow-up cue → deadline 48h after the follow-up', async () => {
  const res = await run('Waiting on legal approval for the vendor contract', { multi: false });
  const c = res.candidates[0];
  assert.equal(c.followUp.required, true);
  assert.equal(c.followUp.urgency, 'high');
  assert.equal(c.followUp.dueAt, '2026-10-09T04:30:00.000Z'); // +2 days 10:00 IST
  assert.equal(c.deadline.confidence, 0.35);
  assert.equal(new Date(c.deadline.value) - new Date(c.followUp.dueAt), 48 * 36e5);
});

test('morning resolves to 09:00 and low-priority cues', async () => {
  const res = await run('Book car service tomorrow morning, no rush', { multi: false });
  const c = res.candidates[0];
  assert.equal(c.deadline.value, '2026-10-08T03:30:00.000Z'); // 09:00 IST
  assert.equal(c.priority.value, 'low');
  assert.equal(c.actionItem.value, 'Book car service');
});

test('follow-up cue does not leave a fragment as the title', async () => {
  const r = await new HeuristicAiProvider().extract({
    text: 'Remind me to schedule interviews tomorrow morning and then waiting on legal approval for the vendor contract.',
    timezone: 'Asia/Kolkata', referenceTime: '2026-10-08T05:00:00.000Z', multi: true, categories: [],
  });
  const second = r.candidates[1];
  assert.equal(second.actionItem.value, 'Get legal approval for the vendor contract');
  assert.equal(second.followUp.required, true);
});

// ---------------------------------------------------------------------------
// Expenses (rough book)
import { parseAmount } from '../src/ai/heuristic.js';

const expense = async (text, extra = {}) =>
  (await provider.parseExpense({ text, language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, currency: 'INR', ...extra })).expenses;

test('parseExpense: amounts and currencies', async () => {
  const cases = [
    ['I had an expense of 450 for a taxi', 450, 'INR'],
    ['₹450 auto to the station', 450, 'INR'],
    ['Paid Rs. 450 for the courier', 450, 'INR'],
    ['Rs450 tea and snacks', 450, 'INR'],
    ['INR 450 printing', 450, 'INR'],
    ['paid 1.5k for petrol', 1500, 'INR'],
    ['spent 2,500 on office supplies', 2500, 'INR'],
    ['₹1,20,000 laptop for the office', 120000, 'INR'],
    ['450 rupees for lunch', 450, 'INR'],
    ['$20 for parking', 20, 'USD'],
    ['spent 20 dollars on coffee', 20, 'USD'],
    ['paid 12.50 for a sandwich', 12.5, 'INR'],
    ['expense of 2 lakh for the new server', 200000, 'INR'],
  ];
  for (const [text, amount, currency] of cases) {
    const [e] = await expense(text);
    assert.ok(e, `no expense for "${text}"`);
    assert.equal(e.amount.value, amount, text);
    assert.equal(e.currency, currency, text);
    assert.ok(e.amount.confidence > 0 && e.amount.confidence <= 1);
    assert.match(e.candidateId, /^exp_[0-9a-f]{12}$/);
  }
});

test('parseExpense: default currency comes from the workspace', async () => {
  const [e] = await expense('spent 30 on lunch', { currency: 'EUR' });
  assert.equal(e.currency, 'EUR');
});

test('parseExpense: category, description, date, payment method, merchant', async () => {
  const [taxi] = await expense('spent 450 on taxi yesterday');
  assert.equal(taxi.category.value, 'travel');
  assert.equal(taxi.description.value, 'Taxi');
  assert.equal(taxi.spentOn.value, '2026-10-06');

  const [lunch] = await expense('Paid ₹1,200 for team lunch at Barbeque Nation via UPI');
  assert.equal(lunch.category.value, 'food');
  assert.equal(lunch.description.value, 'Team lunch at Barbeque Nation');
  assert.equal(lunch.merchant, 'Barbeque Nation');
  assert.equal(lunch.paymentMethod, 'UPI');
  assert.equal(lunch.spentOn.value, '2026-10-07');

  const [fuel] = await expense('paid 1.5k for petrol on Monday');
  assert.equal(fuel.category.value, 'fuel');
  assert.equal(fuel.spentOn.value, '2026-10-05'); // last Monday, never in the future

  const [client] = await expense('dinner with client 2500 cash');
  assert.equal(client.category.value, 'client');
  assert.equal(client.paymentMethod, 'Cash');

  const [taxiToClient] = await expense('I spent 450 on a taxi to the client');
  assert.equal(taxiToClient.category.value, 'travel');

  const [misc] = await expense('spent 99 on something');
  assert.equal(misc.category.value, 'other');
});

test('parseExpense: several expenses, none without an amount', async () => {
  const list = await expense('Spent 450 on a cab and paid 120 for chai. Then went home.');
  assert.deepEqual(list.map((e) => e.amount.value), [450, 120]);
  assert.deepEqual(list.map((e) => e.category.value), ['travel', 'food']);
  assert.deepEqual(await expense('meeting at 5pm tomorrow'), []);
  assert.equal(parseAmount('the meeting is on 12th at 5pm'), null);
});

test('extract: an expense sentence becomes an expense, not a task', async () => {
  const res = await run('I spent 450 on a taxi to the client office. Also send the invoice to Globex by Friday.');
  assert.equal(res.provider, 'heuristic');
  assert.equal(res.candidates.length, 1);
  assert.equal(res.candidates[0].actionItem.value, 'Send the invoice to Globex');
  assert.equal(res.expenses.length, 1);
  assert.equal(res.expenses[0].amount.value, 450);
  assert.equal(res.expenses[0].category.value, 'travel');
  // A task mentioning money but no spending stays a task.
  const task = await run('Raise the invoice for 45,000 to Globex by Friday');
  assert.equal(task.candidates.length, 1);
  assert.equal(task.expenses.length, 0);
});

test('polishTask: clean title, deadline, priority, category', async () => {
  const p = await provider.polishTask({ title: 'urgent!! send the quarterly budget report to finance by friday', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, categories: CATEGORIES });
  assert.equal(p.provider, 'heuristic');
  assert.equal(p.title, 'Send the quarterly budget report to finance');
  assert.equal(p.priority, 'high');
  assert.equal(p.categoryId, 'cat_fin');
  assert.equal(p.dueAt, '2026-10-09T12:30:00.000Z');
  assert.equal(p.dueAtPhrase, 'friday');
  assert.ok(p.tags.includes('budget'));
  const long = await provider.polishTask({ title: 'x '.repeat(10) + 'write a very long title that keeps going and going well beyond the eighty character limit of the form', timezone: 'Asia/Kolkata', referenceTime: REF });
  assert.ok(long.title.length <= 80);
});
