// Smart capture: income vs expense, personal vs organizational, tasks that only mention money, mixed utterances,
// 12 languages (heuristic provider), and the Gemini mapper's handling of the same fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HeuristicAiProvider, INCOME_CATEGORIES, EXPENSE_CATEGORIES } from '../src/ai/heuristic.js';
import { GeminiAiProvider, GEMINI_PROMPT_VERSIONS, RESPONSE_SCHEMAS } from '../src/ai/gemini.js';

const REF = '2026-12-04T04:30:00.000Z'; // Fri 4 Dec 2026, 10:00 IST
const h = new HeuristicAiProvider();
const run = (text, extra = {}) => h.extract({ text, language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, multi: true, currency: 'INR', ...extra });
const money = async (text, extra) => (await run(text, extra)).expenses;
const one = async (text, extra) => {
  const r = await run(text, extra);
  assert.equal(r.expenses.length, 1, `expected exactly one money entry for "${text}", got ${JSON.stringify(r.expenses.map((e) => e.sourceText))}`);
  assert.equal(r.candidates.length + r.celebrations.length, 0, `"${text}" must not also create a task or celebration`);
  return r.expenses[0];
};
const shape = (e) => [e.type, e.ownership, e.amount.value];

// [text, type, ownership, amount, (category)]
const SINGLE = [
  // English
  ['received 20000 from Sharma client', 'income', 'organizational', 20000, 'business'],
  ['Received ₹5,000 from the client for the invoice', 'income', 'organizational', 5000, 'business'],
  ['salary of 50,000 credited', 'income', 'personal', 50000, 'salary'],
  ['got paid 1200 for the freelance job', 'income', 'personal', 1200, 'freelance'],
  ['sold my old phone for 9k', 'income', 'personal', 9000],
  ['dividend of 340 credited to my account', 'income', 'personal', 340, 'investment'],
  ['Refund of 799 received from Amazon', 'income', 'personal', 799, 'refund'],
  ['received 2000 from Ravi', 'income', 'personal', 2000],
  ['spent 450 on a taxi to the client office', 'expense', 'organizational', 450, 'travel'],
  ['paid 1,200 for team lunch yesterday via UPI', 'expense', 'organizational', 1200, 'food'],
  ['bought groceries for 2300 for the family', 'expense', 'personal', 2300],
  ['I paid 18000 salaries to the staff', 'expense', 'organizational', 18000],
  ['paid 500 for personal gym membership', 'expense', 'personal', 500],
  ['company expense: printer cartridges 1800', 'expense', 'organizational', 1800, 'office'],
  // Hinglish (Latin letters)
  ['aaj chai pe 50 rupaye kharch hue', 'expense', 'personal', 50, 'food'],
  ['petrol me 300 kharcha', 'expense', 'personal', 300, 'fuel'],
  ['mujhe 5000 mile client se', 'income', 'organizational', 5000],
  ['client ne 2000 diye', 'income', 'organizational', 2000],
  ['salary 40000 aayi', 'income', 'personal', 40000, 'salary'],
  // Hindi
  ['मैंने टैक्सी पर ३५० रुपये खर्च किए', 'expense', 'personal', 350, 'travel'],
  ['मुझे क्लाइंट से ५००० रुपये मिले', 'income', 'organizational', 5000],
  ['पगार ४०००० रुपये जमा हुई', 'income', 'personal', 40000, 'salary'],
  ['आज ऑफिस के लिए प्रिंटर पर ५००० खर्च किए', 'expense', 'organizational', 5000],
  // Marathi
  ['मला पगार ३०००० रुपये मिळाला', 'income', 'personal', 30000, 'salary'],
  ['मी रिक्षाला १५० रुपये दिले', 'expense', 'personal', 150, 'travel'],
  ['क्लायंटकडून २०००० रुपये मिळाले', 'income', 'organizational', 20000],
  // Gujarati
  ['ગ્રાહક પાસેથી ₹5000 મળ્યા', 'income', 'organizational', 5000],
  ['મેં ટેક્સી પર 300 રૂપિયા ખર્ચ કર્યા', 'expense', 'personal', 300, 'travel'],
  ['પગાર 40000 રૂપિયા જમા થયો', 'income', 'personal', 40000, 'salary'],
  // Bengali (Bengali digits)
  ['ক্লায়েন্ট থেকে ৫০০০ টাকা পেয়েছি', 'income', 'organizational', 5000, 'business'],
  ['আমি ট্যাক্সিতে ২৫০ টাকা খরচ করেছি', 'expense', 'personal', 250, 'travel'],
  ['বেতন ৪০০০০ টাকা জমা হয়েছে', 'income', 'personal', 40000, 'salary'],
  // Tamil
  ['வாடிக்கையாளரிடமிருந்து 5000 ரூபாய் கிடைத்தது', 'income', 'organizational', 5000, 'business'],
  ['டாக்ஸிக்கு 250 ரூபாய் செலவு செய்தேன்', 'expense', 'personal', 250, 'travel'],
  ['சம்பளம் 40000 ரூபாய் வரவு', 'income', 'personal', 40000, 'salary'],
  // Telugu
  ['క్లయింట్ నుండి 5000 రూపాయలు వచ్చాయి', 'income', 'organizational', 5000, 'business'],
  ['టాక్సీ కోసం 250 రూపాయలు ఖర్చు చేశాను', 'expense', 'personal', 250, 'travel'],
  ['జీతం 40000 రూపాయలు జమ అయింది', 'income', 'personal', 40000, 'salary'],
  // Kannada
  ['ಗ್ರಾಹಕರಿಂದ 5000 ರೂಪಾಯಿ ಬಂದಿದೆ', 'income', 'organizational', 5000, 'business'],
  ['ಟ್ಯಾಕ್ಸಿಗೆ 250 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಿದೆ', 'expense', 'personal', 250, 'travel'],
  ['ಸಂಬಳ 40000 ರೂಪಾಯಿ ಜಮೆ ಆಗಿದೆ', 'income', 'personal', 40000, 'salary'],
  // Malayalam
  ['ക്ലയന്റിൽ നിന്ന് 5000 രൂപ കിട്ടി', 'income', 'organizational', 5000, 'business'],
  ['ടാക്സിക്ക് 250 രൂപ ചെലവാക്കി', 'expense', 'personal', 250, 'travel'],
  ['ശമ്പളം 40000 രൂപ ക്രെഡിറ്റ് ആയി', 'income', 'personal', 40000, 'salary'],
  // Punjabi (Gurmukhi)
  ['ਗਾਹਕ ਤੋਂ 5000 ਰੁਪਏ ਮਿਲੇ', 'income', 'organizational', 5000, 'business'],
  ['ਟੈਕਸੀ ਤੇ 250 ਰੁਪਏ ਖਰਚ ਕੀਤੇ', 'expense', 'personal', 250, 'travel'],
  ['ਤਨਖਾਹ 40000 ਰੁਪਏ ਜਮ੍ਹਾ ਹੋਈ', 'income', 'personal', 40000, 'salary'],
  // Urdu (Arabic-Indic digits)
  ['کلائنٹ سے ۵۰۰۰ روپے ملے', 'income', 'organizational', 5000, 'business'],
  ['ٹیکسی پر ۲۵۰ روپے خرچ کیے', 'expense', 'personal', 250, 'travel'],
  ['تنخواہ ۴۰۰۰۰ روپے جمع ہوئی', 'income', 'personal', 40000, 'salary'],
];

for (const [text, type, ownership, amount, category] of SINGLE) {
  test(`${type}/${ownership}: ${text}`, async () => {
    const e = await one(text);
    assert.deepEqual(shape(e), [type, ownership, amount]);
    if (category) assert.equal(e.category.value, category);
    assert.equal(e.currency, 'INR');
    assert.ok(e.sourceText.length > 0 && e.description.value.length > 0);
    assert.ok(e.amount.confidence > 0 && e.amount.confidence <= 1);
    // the category must be valid for the type, or the Accounts page would reject the entry
    assert.ok((type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).includes(e.category.value));
  });
}

test('there are at least 50 distinct single-entry phrases across 12 languages', () => {
  assert.ok(SINGLE.length >= 50);
  assert.equal(new Set(SINGLE.map((s) => s[0])).size, SINGLE.length);
});

// Things still to do, or only expected, are tasks even when they carry an amount or a money word.
const STAYS_A_TASK = [
  'I will pay 5000 to the vendor by Friday',
  'Pay the electricity bill tomorrow',
  'remind me to collect the 20000 from Sharma next week',
  'Collect payment of 5000 tomorrow',
  'Transfer 10000 to Ravi on Monday',
  'need to receive salary',
  'Process refund for order 1234',
  'kal 500 dena hai',
  'कल बिजली का बिल ५०० रुपये भरना है',
  'उद्या वीज बिल ६०० रुपये भरायचे आहे',
];
for (const text of STAYS_A_TASK) {
  test(`stays a task: ${text}`, async () => {
    const r = await run(text);
    assert.equal(r.expenses.length, 0, JSON.stringify(r.expenses));
    assert.equal(r.candidates.length, 1);
  });
}

test('plain tasks and small talk are untouched', async () => {
  const r = await run('Send the budget report to finance by Friday');
  assert.equal(r.candidates.length, 1);
  assert.equal(r.expenses.length, 0);
  assert.equal((await run('thanks, that is it')).expenses.length, 0);
});

test('ownership: the user\'s explicit word wins, then the context words, then the account type', async () => {
  assert.equal((await one('paid 500 for personal gym membership', { accountType: 'business' })).ownership, 'personal');
  assert.equal((await one('company expense: printer cartridges 1800', { accountType: 'individual' })).ownership, 'organizational');
  assert.equal((await one('spent 450 on a taxi to the client office', { accountType: 'individual' })).ownership, 'organizational');
  assert.equal((await one('bought groceries for 2300 for the family', { accountType: 'business' })).ownership, 'personal');
  // nothing in the sentence decides it → the account type does
  assert.equal((await one('spent 300 on stuff', { accountType: 'business' })).ownership, 'organizational');
  assert.equal((await one('spent 300 on stuff', { accountType: 'individual' })).ownership, 'personal');
  assert.equal((await one('spent 300 on stuff')).ownership, 'personal');
  // own salary is personal even in a business account; paying staff salaries is the organization's
  assert.equal((await one('salary of 50,000 credited', { accountType: 'business' })).ownership, 'personal');
  assert.equal((await one('I paid 18000 salaries to the staff', { accountType: 'individual' })).ownership, 'organizational');
});

test('income entries carry an income category and a payer as merchant', async () => {
  const e = await one('Received 20000 from Sharma for the logo design');
  assert.equal(e.type, 'income');
  assert.ok(INCOME_CATEGORIES.includes(e.category.value));
  assert.equal(e.merchant, 'Sharma');
  assert.equal(e.spentOn.value, '2026-12-04');
  assert.ok(!/received/i.test(e.description.value), e.description.value);
});

test('the dates of money entries resolve to the past day said', async () => {
  const e = await one('received 5000 from Ravi yesterday');
  assert.equal(e.spentOn.value, '2026-12-03');
});

test('mixed utterance: expense + income + birthday + task from one sentence', async () => {
  const r = await run('paid 450 for the cab, received 20000 from Sharma client, wish Priya on her birthday 14 Feb and submit the GST report by Friday');
  assert.deepEqual(r.expenses.map(shape), [['expense', 'personal', 450], ['income', 'organizational', 20000]]);
  assert.equal(r.celebrations.length, 1);
  assert.deepEqual([r.celebrations[0].kind, r.celebrations[0].name, r.celebrations[0].month, r.celebrations[0].day], ['birthday', 'Priya', 2, 14]);
  assert.equal(r.candidates.length, 1);
  assert.match(r.candidates[0].actionItem.value, /GST report/i);
  assert.ok(r.candidates[0].deadline.value);
});

test('mixed utterances work with multi=false too (money and birthdays are never glued into one task)', async () => {
  const r = await run('Spent 300 on lunch and received 5000 from Ravi', { multi: false });
  assert.deepEqual(r.expenses.map(shape), [['expense', 'personal', 300], ['income', 'personal', 5000]]);
  assert.equal(r.candidates.length, 0);
});

test('mixed: sentences, "and", commas and other languages', async () => {
  let r = await run('Received 20000 from client. Spent 500 on fuel. Submit invoice by Monday');
  assert.deepEqual(r.expenses.map(shape), [['income', 'organizational', 20000], ['expense', 'personal', 500]]);
  assert.equal(r.candidates.length, 1);

  r = await run('Call Ravi and wish Priya on her birthday 14 Feb');
  assert.equal(r.candidates.length, 1);
  assert.match(r.candidates[0].actionItem.value, /Call Ravi/i);
  assert.equal(r.celebrations.length, 1);

  r = await run('मुझे ५००० रुपये मिले और ३०० रुपये चाय पर खर्च किए');
  assert.deepEqual(r.expenses.map(shape), [['income', 'personal', 5000], ['expense', 'personal', 300]]);

  r = await run('मला २०००० मिळाले आणि रमेशचा वाढदिवस ५ मार्चला आहे');
  assert.equal(r.expenses.length, 1);
  assert.equal(r.expenses[0].type, 'income');
  assert.equal(r.celebrations.length, 1);
  assert.deepEqual([r.celebrations[0].name, r.celebrations[0].month, r.celebrations[0].day], ['रमेश', 3, 5]);
});

test('lists inside one entry are not torn apart', async () => {
  const r = await run('spent 300 on pens, pencils and paper for the office');
  assert.equal(r.expenses.length, 1);
  assert.equal(r.expenses[0].amount.value, 300);
  assert.equal(r.candidates.length, 0);
  assert.equal((await run('mom and dad\'s anniversary on 5 june')).celebrations.length, 1);
  assert.equal((await run('Lunch with client, 450 spent')).expenses.length, 1);
  const hi = await run('चाय, समोसा और बिस्किट पर 300 रुपये खर्च किए');
  assert.equal(hi.expenses.length, 1);
  assert.equal(hi.candidates.length, 0);
});

test('thousands separators are not clause boundaries', async () => {
  const r = await run('received 1,20,000 from the client, spent 1,500 on fuel');
  assert.deepEqual(r.expenses.map(shape), [['income', 'organizational', 120000], ['expense', 'personal', 1500]]);
});

test('parseExpense: income and expense, ownership, mixed, birthdays ignored', async () => {
  const r = await h.parseExpense({ text: 'Spent 450 on a taxi and received 20000 from the client. Wish Priya on her birthday 14 Feb', timezone: 'Asia/Kolkata', referenceTime: REF, accountType: 'business' });
  assert.equal(r.promptVersion, 'expense-v2');
  assert.deepEqual(r.expenses.map(shape), [['expense', 'organizational', 450], ['income', 'organizational', 20000]]);
  // a sentence with an amount and no income word is an expense, as before
  const plain = await h.parseExpense({ text: 'taxi 450', timezone: 'Asia/Kolkata', referenceTime: REF });
  assert.deepEqual(plain.expenses.map(shape), [['expense', 'personal', 450]]);
  const inc = await h.parseExpense({ text: 'salary of 50,000 credited', timezone: 'Asia/Kolkata', referenceTime: REF });
  assert.deepEqual(inc.expenses.map(shape), [['income', 'personal', 50000]]);
});

test('every money entry has a type, an ownership and valid categories (no entry breaks the Accounts page)', async () => {
  for (const [text] of SINGLE) {
    const [e] = await money(text);
    assert.ok(['expense', 'income'].includes(e.type) && ['personal', 'organizational'].includes(e.ownership), text);
  }
});

test('heuristic prompt version is bumped', async () => {
  assert.equal((await run('spent 100 on tea')).promptVersion, 'extract-v5');
});

// ---------------------------------------------------------------------------
// Gemini mapper

const KEY = 'AIzaTEST-secret-key-0123456789';
const envelope = (payload) => ({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(payload) }] }, finishReason: 'STOP' }] });
const okFetch = (payload) => {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(envelope(payload)), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
};
const gInput = (extra = {}) => ({ text: 'x', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, multi: true, categories: [], currency: 'INR', ...extra });

test('gemini: schema and prompt carry type, ownership and the income categories', async () => {
  const props = RESPONSE_SCHEMAS.extract.properties.expenses.items.properties;
  assert.deepEqual(props.type.enum, ['expense', 'income']);
  assert.deepEqual(props.ownership.enum, ['personal', 'organizational']);
  for (const c of [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]) assert.ok(props.category.enum.includes(c), c);
  assert.deepEqual(RESPONSE_SCHEMAS.parseExpense.properties.expenses.items.properties.type.enum, ['expense', 'income']);
  assert.equal(GEMINI_PROMPT_VERSIONS.extract, 'gemini-extract-v4');
  assert.equal(GEMINI_PROMPT_VERSIONS.parseExpense, 'gemini-expense-v3');

  const fetch = okFetch({ tasks: [], expenses: [] });
  await new GeminiAiProvider({ apiKey: KEY, fetch }).extract(gInput({ accountType: 'business' }));
  const { body } = fetch.calls[0];
  const system = body.systemInstruction.parts[0].text;
  for (const s of ['type "income"', 'ownership "organizational"', 'I will pay 5000 to the vendor by Friday', 'one expense, one income, one celebration, one task']) assert.ok(system.includes(s), `system prompt lacks: ${s}`);
  const prompt = body.contents[0].parts[0].text;
  assert.ok(prompt.includes('Allowed income categories: salary, business, freelance, investment, refund, gift, other'));
  assert.ok(prompt.includes('Account type: business'));
});

test('gemini: maps income and ownership, repairs invalid ones, keeps categories valid for the type', async () => {
  const fetch = okFetch({
    tasks: [],
    expenses: [
      { sourceText: 'received 20000 from Sharma client', type: 'income', ownership: 'organizational', amount: 20000, amountConfidence: 0.95, category: 'business', categoryConfidence: 0.9, description: 'Sharma client', descriptionConfidence: 0.8, spentOn: '2026-12-04' },
      { sourceText: 'salary 50000', type: 'INCOME', ownership: 'Personal', amount: 50000, category: 'salary', description: 'Salary' },
      // income with an expense-only category → other
      { sourceText: 'got 100 from a taxi refund', type: 'income', ownership: 'personal', amount: 100, category: 'travel', description: 'Taxi refund' },
      // expense with an income-only category → other
      { sourceText: 'paid 300', type: 'expense', ownership: 'personal', amount: 300, category: 'salary', description: 'Something' },
      // missing / garbage type and ownership → expense, account type default
      { sourceText: 'paid 450 for the cab', amount: 450, category: 'travel', description: 'Cab' },
      { sourceText: 'paid 60', type: 'transfer', ownership: 'shared', amount: 60, category: 'food', description: 'Tea' },
    ],
  });
  const r = await new GeminiAiProvider({ apiKey: KEY, fetch }).extract(gInput({ accountType: 'business' }));
  assert.equal(r.provider, 'gemini');
  assert.deepEqual(r.expenses.map((e) => [e.type, e.ownership, e.amount.value, e.category.value]), [
    ['income', 'organizational', 20000, 'business'],
    ['income', 'personal', 50000, 'salary'],
    ['income', 'personal', 100, 'other'],
    ['expense', 'personal', 300, 'other'],
    ['expense', 'organizational', 450, 'travel'],
    ['expense', 'organizational', 60, 'food'],
  ]);
  const individual = await new GeminiAiProvider({ apiKey: KEY, fetch: okFetch({ tasks: [], expenses: [{ sourceText: 'paid 450 for the cab', amount: 450, category: 'travel', description: 'Cab' }] }) }).extract(gInput({ accountType: 'individual' }));
  assert.equal(individual.expenses[0].ownership, 'personal');
});

test('gemini: parseExpense maps income too, and falls back to the heuristic with the same shape', async () => {
  const fetch = okFetch({ expenses: [{ sourceText: 'received 5000 from Ravi', type: 'income', ownership: 'personal', amount: 5000, category: 'gift', description: 'Ravi' }] });
  const r = await new GeminiAiProvider({ apiKey: KEY, fetch }).parseExpense(gInput({ text: 'received 5000 from Ravi' }));
  assert.deepEqual([r.expenses[0].type, r.expenses[0].ownership, r.expenses[0].category.value], ['income', 'personal', 'gift']);
  assert.equal(r.promptVersion, 'gemini-expense-v3');

  const bad = async () => new Response('oops', { status: 500 });
  const f = await new GeminiAiProvider({ apiKey: KEY, fetch: bad, retryDelayMs: 1 }).extract(gInput({ text: 'received 20000 from Sharma client', accountType: 'business' }));
  assert.equal(f.provider, 'heuristic');
  assert.ok(f.fallbackReason);
  assert.deepEqual(f.expenses.map(shape), [['income', 'organizational', 20000]]);
});
