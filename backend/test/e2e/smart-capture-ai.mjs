// End-to-end: smart capture through /ai/extract and /ai/parse-expense (income, expense, ownership, mixed utterances).
// Run against a PRIVATE backend that uses the private test database, never a real one:
//   BASE=http://127.0.0.1:3104/api/v1 PW=Demo@1234 node test/e2e/smart-capture-ai.mjs
// Uses the seeded demo users: employee@acme.test (business account) and individual@demo.test (individual account).
// Nothing is saved to Accounts here: the AI only proposes entries (the AI intake run is the only row written).
const BASE = process.env.BASE ?? 'http://127.0.0.1:3104/api/v1';
const PW = process.env.PW ?? 'Demo@1234';
if (/:3000\b|\.sagehealthy|tay_local/.test(BASE)) throw new Error('refusing to run against a non-private backend');
let bad = 0;
const ok = (name, cond, extra = '') => { if (!cond) bad++; console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra); };
const call = async (path, body, token) => {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const login = async (email) => (await call('/auth/login', { email, password: PW })).j.accessToken;
const biz = await login('employee@acme.test');
const ind = await login('individual@demo.test');
ok('demo logins', !!biz && !!ind);

const shape = (e) => `${e.type}/${e.ownership}/${e.amount.value}`;
const extract = (text, token = biz, extra = {}) => call('/ai/extract', { text, source: 'text', timezone: 'Asia/Kolkata', ...extra }, token);

// 1. income, business account: organizational because the client is named
let r = await extract('received 20000 from Sharma client');
ok('income 200 + shape', r.s === 200 && r.j.expenses?.length === 1 && shape(r.j.expenses[0]) === 'income/organizational/20000' && r.j.candidates.length === 0, JSON.stringify(r.j).slice(0, 400));
const income = r.j.expenses?.[0];
console.log('income candidate:', JSON.stringify(income));
ok('income has a valid income category + id', ['salary', 'business', 'freelance', 'investment', 'refund', 'gift', 'other'].includes(income?.category?.value) && /^exp_/.test(income?.candidateId ?? ''));
ok('prompt version', /^extract-v5$|^gemini-extract-v4$/.test(r.j.promptVersion), r.j.promptVersion);

// 2. expense in the same sentence style, individual account: personal by default
r = await extract('spent 450 on a taxi yesterday', ind);
ok('expense, individual -> personal', r.s === 200 && r.j.expenses?.length === 1 && shape(r.j.expenses[0]) === 'expense/personal/450', JSON.stringify(r.j.expenses));
console.log('expense candidate:', JSON.stringify(r.j.expenses?.[0]));

// 3. nothing says whose money: the account type decides
r = await extract('spent 300 on stuff', biz);
ok('business default -> organizational', r.j.expenses?.[0]?.ownership === 'organizational', JSON.stringify(r.j.expenses));
r = await extract('spent 300 on stuff', ind);
ok('individual default -> personal', r.j.expenses?.[0]?.ownership === 'personal', JSON.stringify(r.j.expenses));
r = await extract('paid 500 for personal gym membership', biz);
ok('explicit "personal" beats the business account', r.j.expenses?.[0]?.ownership === 'personal', JSON.stringify(r.j.expenses));

// 4. future obligations are tasks
for (const text of ['I will pay 5000 to the vendor by Friday', 'Pay the electricity bill tomorrow', 'कल बिजली का बिल ५०० रुपये भरना है']) {
  r = await extract(text);
  ok(`task, not money: ${text}`, r.s === 200 && r.j.expenses.length === 0 && r.j.candidates.length === 1, JSON.stringify(r.j).slice(0, 300));
}

// 5. the mixed utterance
r = await extract('paid 450 for the cab, received 20000 from Sharma client, wish Priya on her birthday 14 Feb and submit the GST report by Friday');
ok('mixed: 2 money entries, 1 celebration, 1 task', r.s === 200 && r.j.expenses.length === 2 && r.j.celebrations.length === 1 && r.j.candidates.length === 1, JSON.stringify(r.j).slice(0, 600));
ok('mixed: expense then income', r.j.expenses.map(shape).join() === 'expense/organizational/450,income/organizational/20000', r.j.expenses.map(shape).join());
ok('mixed: birthday', r.j.celebrations[0]?.kind === 'birthday' && r.j.celebrations[0].name === 'Priya' && r.j.celebrations[0].month === 2 && r.j.celebrations[0].day === 14);
ok('mixed: task', /GST report/i.test(r.j.candidates[0]?.actionItem?.value ?? ''));

// 6. other languages
const langs = [
  ['hi', 'मुझे क्लाइंट से ५००० रुपये मिले', 'income/organizational/5000'],
  ['mr', 'मी रिक्षाला १५० रुपये दिले', 'expense/organizational/150'] /* business account: nothing says whose money, so organizational */,
  ['gu', 'પગાર 40000 રૂપિયા જમા થયો', 'income/personal/40000'],
  ['bn', 'ক্লায়েন্ট থেকে ৫০০০ টাকা পেয়েছি', 'income/organizational/5000'],
  ['ta', 'டாக்ஸிக்கு 250 ரூபாய் செலவு செய்தேன்', 'expense/organizational/250'],
  ['te', 'క్లయింట్ నుండి 5000 రూపాయలు వచ్చాయి', 'income/organizational/5000'],
  ['kn', 'ಸಂಬಳ 40000 ರೂಪಾಯಿ ಜಮೆ ಆಗಿದೆ', 'income/personal/40000'],
  ['ml', 'ടാക്സിക്ക് 250 രൂപ ചെലവാക്കി', 'expense/organizational/250'],
  ['pa', 'ਗਾਹਕ ਤੋਂ 5000 ਰੁਪਏ ਮਿਲੇ', 'income/organizational/5000'],
  ['ur', 'تنخواہ ۴۰۰۰۰ روپے جمع ہوئی', 'income/personal/40000'],
];
for (const [lang, text, want] of langs) {
  r = await extract(text, biz, { language: `${lang}-IN` });
  ok(`${lang}: ${text}`, r.s === 200 && r.j.expenses?.length === 1 && shape(r.j.expenses[0]) === want && r.j.candidates.length === 0, JSON.stringify(r.j.expenses?.map(shape)));
}

// 7. /ai/parse-expense understands income and ownership too
r = await call('/ai/parse-expense', { text: 'salary of 50,000 credited. Spent 450 on a taxi', source: 'text', timezone: 'Asia/Kolkata' }, biz);
ok('parse-expense: income + expense', r.s === 200 && r.j.expenses.map(shape).join() === 'income/personal/50000,expense/organizational/450', JSON.stringify(r.j));

// 8. validation and auth are unchanged
r = await call('/ai/extract', { text: 'x' }, biz);
ok('too short -> 422', r.s === 422);
r = await call('/ai/extract', { text: 'received 20000 from Sharma client' });
ok('needs auth -> 401', r.s === 401);

console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
