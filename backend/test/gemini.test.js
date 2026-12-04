import test from 'node:test';
import assert from 'node:assert/strict';
import { GeminiAiProvider, RESPONSE_SCHEMAS, coerceInstant } from '../src/ai/gemini.js';
import { HeuristicAiProvider } from '../src/ai/heuristic.js';
import { createAiProvider } from '../src/ai/provider.js';
import { AiIntakeService } from '../src/ai/service.js';

const KEY = 'AIzaTEST-secret-key-0123456789';
const REF = '2026-10-07T06:30:00.000Z'; // Wed 7 Oct 2026, 12:00 IST
const CATEGORIES = [
  { id: 'cat_fin', name: 'Finance', prefix: 'FIN' },
  { id: 'cat_hr', name: 'Human Resources', prefix: 'HR' },
];
const TEXT = 'Send the budget report to finance by Friday, urgent. Also I spent 450 on a taxi yesterday.';
const input = (extra = {}) => ({ text: TEXT, language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, multi: true, categories: CATEGORIES, currency: 'INR', ...extra });

/** Gemini generateContent envelope around a JSON payload (or raw text). */
const envelope = (payload) => ({ candidates: [{ content: { role: 'model', parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] }, finishReason: 'STOP' }] });
const respond = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function fakeFetch(...responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    return typeof next === 'function' ? next(url, init) : next;
  };
  fn.calls = calls;
  return fn;
}

function captureLogger() {
  const lines = [];
  const rec = (level) => (...args) => lines.push({ level, args });
  return { lines, info: rec('info'), warn: rec('warn'), error: rec('error'), debug: rec('debug'), dump: () => JSON.stringify(lines) };
}

const GOOD_EXTRACT = {
  tasks: [
    {
      sourceText: 'Send the budget report to finance by Friday, urgent.',
      actionItem: { value: 'Send the budget report to Finance', confidence: 1.4 },
      description: null,
      deadline: { value: '2026-10-09T18:00:00', phrase: 'by Friday', confidence: 0.9, ambiguous: false, alternatives: [] },
      category: { categoryId: 'cat_fin', label: 'Finance', confidence: 0.92 },
      tags: { value: ['Report', 'budget', 'report'], confidence: 0.8 },
      priority: { value: 'high', confidence: 0.95 },
      followUp: { required: false, cue: null, note: null, dueAt: null, urgency: null, confidence: 0.7 },
    },
    {
      sourceText: 'Call the vendor next Tuesday',
      actionItem: { value: 'Call the vendor', confidence: 0.8 },
      deadline: {
        value: '2026-10-13T18:00:00+05:30', phrase: 'next Tuesday', confidence: 0.55, ambiguous: true,
        alternatives: [{ label: 'This coming (Tue 13 Oct)', value: '2026-10-13T18:00:00+05:30' }, { label: 'The week after (Tue 20 Oct)', value: '2026-10-20' }],
      },
      category: { categoryId: 'cat_unknown', label: 'Vendors', confidence: 0.8 },
      tags: { value: ['call'], confidence: 0.7 },
      priority: { value: 'URGENT-ISH', confidence: 0.9 },
      followUp: { required: true, cue: 'waiting on vendor', note: 'Chase vendor', dueAt: '2026-10-08T10:00:00', urgency: 'medium', confidence: -2 },
    },
    // Invalid: no action item → dropped.
    { sourceText: 'hmm', actionItem: { value: '', confidence: 0.2 } },
  ],
  expenses: [
    {
      sourceText: 'I spent 450 on a taxi yesterday', amount: 450, amountConfidence: 0.97, currency: 'inr', category: 'travel', categoryConfidence: 0.9,
      description: 'Taxi', descriptionConfidence: 0.8, spentOn: '2026-10-06', spentOnConfidence: 0.9, merchant: null, paymentMethod: 'UPI',
    },
    // Invalid amounts → dropped.
    { sourceText: 'x', amount: 0, category: 'food', description: 'Nothing' },
    { sourceText: 'y', amount: 'lots', category: 'food', description: 'Lots' },
    // Future date → today; unknown category → other.
    { sourceText: 'z', amount: '1,200.5', category: 'yachts', description: 'Snacks', spentOn: '2027-01-01' },
  ],
  discardedText: null,
};

test('successful extraction is mapped to the contract (tasks + expenses)', async () => {
  const fetch = fakeFetch(respond(200, envelope(GOOD_EXTRACT)));
  const p = new GeminiAiProvider({ apiKey: KEY, model: 'gemini-test', fetch });
  const res = await p.extract(input());

  // Request shape
  assert.equal(fetch.calls.length, 1);
  const { url, init, body } = fetch.calls[0];
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-goog-api-key'], KEY);
  assert.ok(!url.includes(KEY), 'key must not be in the URL');
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.generationConfig.temperature, 0.2);
  assert.deepEqual(body.generationConfig.responseSchema, RESPONSE_SCHEMAS.extract);
  assert.ok(body.systemInstruction.parts[0].text.includes('NEVER invent a deadline'));
  const prompt = body.contents[0].parts[0].text;
  assert.equal(body.contents[0].role, 'user');
  for (const s of ['Asia/Kolkata', '2026-10-07', 'cat_fin', 'travel, food, fuel', 'en-IN', REF, TEXT]) assert.ok(prompt.includes(s), `prompt lacks ${s}`);

  // Response mapping
  assert.equal(res.provider, 'gemini');
  assert.equal(res.modelVersion, 'gemini-test');
  assert.equal(res.candidates.length, 2);
  const [a, b] = res.candidates;
  assert.match(a.candidateId, /^cand_[0-9a-f]{12}$/);
  assert.notEqual(a.candidateId, b.candidateId);
  assert.equal(a.actionItem.value, 'Send the budget report to Finance');
  assert.equal(a.actionItem.confidence, 1); // clamped
  assert.equal(a.deadline.value, '2026-10-09T12:30:00.000Z'); // 18:00 IST (offset-less → user timezone)
  assert.equal(a.deadline.phrase, 'by Friday');
  assert.deepEqual(a.category, { categoryId: 'cat_fin', label: 'Finance', confidence: 0.92 });
  assert.deepEqual(a.tags.value, ['report', 'budget']);
  assert.equal(a.priority.value, 'high');
  assert.equal(a.followUp.required, false);

  assert.equal(b.deadline.ambiguous, true);
  assert.equal(b.deadline.alternatives.length, 2);
  assert.equal(b.deadline.alternatives[1].value, '2026-10-20T12:30:00.000Z'); // date-only → 18:00 local
  assert.equal(b.category.categoryId, undefined); // not an org category
  assert.equal(b.category.label, 'Vendors');
  assert.equal(b.priority.value, 'medium'); // invalid enum → default
  assert.equal(b.followUp.required, true);
  assert.equal(b.followUp.dueAt, '2026-10-08T04:30:00.000Z');
  assert.equal(b.followUp.confidence, 0);
  assert.ok(b.tags.value.includes('follow-up'));

  assert.equal(res.expenses.length, 2);
  const [e1, e2] = res.expenses;
  assert.match(e1.candidateId, /^exp_[0-9a-f]{12}$/);
  assert.deepEqual(e1.amount, { value: 450, confidence: 0.97 });
  assert.equal(e1.currency, 'INR');
  assert.equal(e1.category.value, 'travel');
  assert.equal(e1.spentOn.value, '2026-10-06');
  assert.equal(e1.paymentMethod, 'UPI');
  assert.equal(e1.merchant, undefined);
  assert.equal(e2.amount.value, 1200.5);
  assert.equal(e2.category.value, 'other');
  assert.equal(e2.spentOn.value, '2026-10-07'); // future → today
  assert.equal(e2.currency, 'INR'); // default currency
});

test('invalid JSON from Gemini falls back to the heuristic', async () => {
  const fetch = fakeFetch(respond(200, envelope('{"tasks": [ this is not json')));
  const p = new GeminiAiProvider({ apiKey: KEY, fetch });
  const res = await p.extract(input());
  assert.equal(res.provider, 'heuristic');
  assert.equal(res.fallbackReason, 'GEMINI_INVALID_JSON');
  assert.equal(res.modelVersion, new HeuristicAiProvider().modelVersion);
  assert.equal(res.candidates.length, 1);
  assert.equal(res.candidates[0].actionItem.value, 'Send the budget report to finance');
  assert.equal(res.expenses.length, 1);
  assert.equal(res.expenses[0].amount.value, 450);
  assert.equal(fetch.calls.length, 1, 'no retry for invalid output');
});

test('output that does not match the schema falls back', async () => {
  const p = new GeminiAiProvider({ apiKey: KEY, fetch: fakeFetch(respond(200, envelope({ something: 'else' }))) });
  const res = await p.extract(input());
  assert.equal(res.provider, 'heuristic');
  assert.equal(res.fallbackReason, 'GEMINI_SCHEMA');
});

test('timeout falls back to the heuristic', async () => {
  const hang = (url, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
  const fetch = fakeFetch(hang);
  const p = new GeminiAiProvider({ apiKey: KEY, fetch, timeoutMs: 30 });
  const started = Date.now();
  const res = await p.extract(input());
  assert.ok(Date.now() - started < 2000);
  assert.equal(res.provider, 'heuristic');
  assert.equal(res.fallbackReason, 'GEMINI_TIMEOUT');
  assert.equal(fetch.calls.length, 1, 'timeouts are not retried');
});

test('429 is retried once, then succeeds', async () => {
  const fetch = fakeFetch(respond(429, { error: { code: 429, message: 'Resource exhausted' } }), respond(200, envelope(GOOD_EXTRACT)));
  const p = new GeminiAiProvider({ apiKey: KEY, fetch, retryDelayMs: 1 });
  const res = await p.extract(input());
  assert.equal(fetch.calls.length, 2);
  assert.equal(res.provider, 'gemini');
  assert.equal(res.candidates.length, 2);
});

test('repeated 5xx falls back after one retry; 4xx is not retried', async () => {
  const f500 = fakeFetch(respond(503, { error: { message: 'overloaded' } }));
  const r1 = await new GeminiAiProvider({ apiKey: KEY, fetch: f500, retryDelayMs: 1 }).extract(input());
  assert.equal(f500.calls.length, 2);
  assert.equal(r1.provider, 'heuristic');
  assert.equal(r1.fallbackReason, 'GEMINI_HTTP_503');

  const f400 = fakeFetch(respond(400, { error: { message: 'API key not valid' } }));
  const r2 = await new GeminiAiProvider({ apiKey: KEY, fetch: f400, retryDelayMs: 1 }).extract(input());
  assert.equal(f400.calls.length, 1);
  assert.equal(r2.fallbackReason, 'GEMINI_HTTP_400');

  const fNet = fakeFetch(() => Promise.reject(new TypeError('fetch failed')));
  const r3 = await new GeminiAiProvider({ apiKey: KEY, fetch: fNet }).extract(input());
  assert.equal(r3.fallbackReason, 'GEMINI_NETWORK');
});

test('the API key and the user text never appear in logs', async () => {
  const log = captureLogger();
  const scenarios = [
    fakeFetch(respond(200, envelope(GOOD_EXTRACT))),
    fakeFetch(respond(429, { error: { message: `quota for key ${KEY}` } }), respond(500, { error: { message: KEY } })),
    fakeFetch(respond(200, envelope('nope'))),
    fakeFetch(() => Promise.reject(new Error(`boom ${KEY}`))),
  ];
  for (const fetch of scenarios) {
    const p = new GeminiAiProvider({ apiKey: KEY, fetch, retryDelayMs: 1, logger: log });
    await p.extract(input());
    await p.parseExpense({ text: 'spent 450 on a taxi', timezone: 'Asia/Kolkata', referenceTime: REF });
    await p.polishTask({ title: 'send report by friday', timezone: 'Asia/Kolkata', referenceTime: REF, categories: CATEGORIES });
    // Serialising the provider itself must not reveal the key either.
    assert.ok(!JSON.stringify(p).includes(KEY));
  }
  const dump = log.dump();
  assert.ok(log.lines.length > 0, 'expected some log lines');
  assert.ok(!dump.includes(KEY), 'API key leaked into logs');
  assert.ok(!dump.includes('budget report'), 'user text leaked into logs');
  assert.ok(!dump.includes('taxi'), 'user text leaked into logs');
  assert.ok(log.lines.some((l) => l.level === 'info' && typeof l.args[0].latencyMs === 'number'), 'latency is logged');
});

test('polishTask maps title/priority/dueAt and keeps only org category ids', async () => {
  const payload = {
    title: 'Send the quarterly budget report to the finance team before the Friday leadership review meeting starts',
    description: 'Include Q3 numbers',
    categoryId: 'cat_fin',
    priority: 'high',
    tags: ['Report', 'budget'],
    dueAt: '2026-10-09T18:00:00+05:30',
    dueAtPhrase: 'by Friday',
    followUp: null,
  };
  const fetch = fakeFetch(respond(200, envelope(payload)), respond(200, envelope({ ...payload, categoryId: 'nope', dueAt: 'someday' })));
  const p = new GeminiAiProvider({ apiKey: KEY, fetch });
  const args = { title: 'urgent send budget report friday', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, categories: CATEGORIES };
  const r = await p.polishTask(args);
  assert.equal(r.provider, 'gemini');
  assert.ok(r.title.length <= 80 && r.title.startsWith('Send the quarterly budget report'));
  assert.equal(r.categoryId, 'cat_fin');
  assert.equal(r.dueAt, '2026-10-09T12:30:00.000Z');
  assert.deepEqual(r.tags, ['report', 'budget']);
  assert.deepEqual(fetch.calls[0].body.generationConfig.responseSchema, RESPONSE_SCHEMAS.polishTask);
  const r2 = await p.polishTask(args);
  assert.equal(r2.categoryId, undefined);
  assert.equal(r2.dueAt, undefined);
  assert.equal(r2.dueAtPhrase, undefined);
});

test('parseExpense maps Gemini output; falls back on error', async () => {
  const ok = fakeFetch(respond(200, envelope({ expenses: [{ sourceText: 'paid $20 for parking', amount: 20, currency: 'USD', category: 'travel', description: 'Parking', spentOn: '2026-10-07' }] })));
  const r = await new GeminiAiProvider({ apiKey: KEY, fetch: ok }).parseExpense({ text: 'paid $20 for parking', timezone: 'Asia/Kolkata', referenceTime: REF, currency: 'INR' });
  assert.equal(r.provider, 'gemini');
  assert.equal(r.expenses[0].currency, 'USD');
  assert.equal(r.expenses[0].amount.value, 20);
  const bad = fakeFetch(respond(500, 'oops'));
  const f = await new GeminiAiProvider({ apiKey: KEY, fetch: bad, retryDelayMs: 1 }).parseExpense({ text: 'paid $20 for parking', timezone: 'Asia/Kolkata', referenceTime: REF });
  assert.equal(f.provider, 'heuristic');
  assert.equal(f.expenses[0].amount.value, 20);
  assert.equal(f.expenses[0].currency, 'USD');
});

test('createAiProvider: gemini only with a key', () => {
  assert.equal(createAiProvider({ provider: 'gemini', geminiApiKey: KEY }).name, 'gemini');
  assert.equal(createAiProvider({ provider: 'gemini', geminiApiKey: KEY, geminiModel: 'gemini-x' }).describe().model, 'gemini-x');
  assert.equal(createAiProvider({ provider: 'gemini', geminiApiKey: '' }).name, 'heuristic');
  assert.equal(createAiProvider({ provider: 'heuristic', geminiApiKey: KEY }).name, 'heuristic');
  assert.equal(createAiProvider({ provider: 'gemini', geminiApiKey: KEY }).describe().model, 'gemini-3.6-flash');
});

test('coerceInstant treats offset-less times as the user timezone', () => {
  assert.equal(coerceInstant('2026-10-09T09:00', 'Asia/Kolkata'), '2026-10-09T03:30:00.000Z');
  assert.equal(coerceInstant('2026-10-09', 'Asia/Kolkata'), '2026-10-09T12:30:00.000Z');
  assert.equal(coerceInstant('2026-10-09T09:00:00Z', 'Asia/Kolkata'), '2026-10-09T09:00:00.000Z');
  assert.equal(coerceInstant('not a date', 'Asia/Kolkata'), undefined);
  assert.equal(coerceInstant(null, 'UTC'), undefined);
});

test('AiIntakeService records provider, model and fallback error code on the run row', async () => {
  const inserts = [];
  const db = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT BIN_TO_UUID(id) id, name, code FROM task_categories')) return [[{ id: 'cat_fin', name: 'Finance', code: 'FIN' }]];
      if (sql.includes('INSERT INTO ai_intake_runs')) inserts.push(params);
      return [{ affectedRows: 1 }];
    },
  };
  const cipher = { encrypt: (v) => `enc(${v.length})` };
  const auth = { userId: 'u1', orgRow: { currency: 'INR' }, requireOrg: () => 'org1' };
  const req = { text: TEXT, language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, source: 'voice', multi: true };

  const gem = new AiIntakeService({ db, cipher, provider: new GeminiAiProvider({ apiKey: KEY, model: 'gemini-test', fetch: fakeFetch(respond(200, envelope(GOOD_EXTRACT))) }) });
  const ok = await gem.extract(auth, req);
  assert.equal(ok.provider, 'gemini');
  assert.equal(ok.expenses.length, 2);
  // [id, org, user, input_type, text, result, confidence, provider, model, prompt, status, error]
  assert.deepEqual(inserts[0].slice(3, 4).concat(inserts[0].slice(7)), ['AUDIO', 'gemini', 'gemini-test', 'gemini-extract-v2', 'COMPLETED', null]);

  const bad = new AiIntakeService({ db, cipher, provider: new GeminiAiProvider({ apiKey: KEY, fetch: fakeFetch(respond(200, envelope('garbage'))) }) });
  const fb = await bad.extract(auth, req);
  assert.equal(fb.provider, 'heuristic');
  assert.equal(inserts[1][7], 'heuristic');
  assert.equal(inserts[1][8], new HeuristicAiProvider().modelVersion);
  assert.equal(inserts[1][10], 'COMPLETED');
  assert.equal(inserts[1][11], 'GEMINI_INVALID_JSON');

  const polish = await bad.polishTask(auth, { title: 'send the report to finance by friday', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF });
  assert.equal(polish.provider, 'heuristic');
  assert.equal(polish.categoryId, 'cat_fin');
  assert.ok(polish.extractionId);
  assert.equal(inserts[2][11], 'GEMINI_INVALID_JSON');
});
