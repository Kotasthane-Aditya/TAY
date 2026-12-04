// Birthdays & anniversaries from typed or spoken text ("remind me on 31 dec to give birthday wish to aditya"):
// heuristic parser (no API key), AiIntakeService.parseCelebration and the Gemini mapper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GeminiAiProvider, RESPONSE_SCHEMAS } from '../src/ai/gemini.js';
import { HeuristicAiProvider } from '../src/ai/heuristic.js';
import { AiIntakeService, averageConfidence } from '../src/ai/service.js';
import { asciiDigits, celebrationFrom, findDate } from '../src/ai/celebration.js';

const REF = '2026-10-07T06:30:00.000Z'; // Wed 7 Oct 2026, 12:00 IST
const base = { timezone: 'Asia/Kolkata', referenceTime: REF, language: 'en-IN' };
const h = new HeuristicAiProvider();
const ex = (text, extra = {}) => h.extract({ ...base, text, multi: true, ...extra });
const cel = async (text) => (await h.parseCelebration({ ...base, text })).celebrations;
/** [kind, name, month, day] of the single celebration in `text`, via extract (and parseCelebration must agree). */
async function one(text) {
  const r = await ex(text);
  assert.equal(r.celebrations.length, 1, `expected one celebration in: ${text} -> ${JSON.stringify(r.celebrations)}`);
  assert.equal(r.candidates.length, 0, `no task expected for: ${text}`);
  const c = r.celebrations[0];
  const viaParse = (await cel(text))[0];
  assert.deepEqual([viaParse.kind, viaParse.name, viaParse.month, viaParse.day], [c.kind, c.name, c.month, c.day]);
  return [c.kind, c.name, c.month, c.day];
}

test('the headline example: "remind me on 31 dec to give birthday wish to aditya"', async () => {
  const r = await ex('remind me on 31 dec to give birthday wish to aditya');
  assert.equal(r.candidates.length, 0);
  assert.equal(r.expenses.length, 0);
  assert.equal(r.celebrations.length, 1);
  const c = r.celebrations[0];
  assert.match(c.candidateId, /^cel_[0-9a-f]{12}$/);
  assert.equal(c.sourceText, 'remind me on 31 dec to give birthday wish to aditya');
  assert.deepEqual([c.kind, c.name, c.month, c.day], ['birthday', 'Aditya', 12, 31]);
  assert.equal(c.year, undefined);
  assert.equal(c.note, undefined);
  assert.deepEqual(Object.keys(c.confidence), ['kind', 'name', 'date']);
  for (const v of Object.values(c.confidence)) assert.ok(v > 0 && v <= 1);
  assert.equal(r.promptVersion, 'extract-v4');
});

test('English: command, statement and possessive forms', async () => {
  assert.deepEqual(await one('wish Rahul happy birthday on 5th March'), ['birthday', 'Rahul', 3, 5]);
  assert.deepEqual(await one("Rahul's birthday is on March 5th"), ['birthday', 'Rahul', 3, 5]);
  assert.deepEqual(await one("my mom's birthday on 12 May"), ['birthday', 'Mom', 5, 12]);
  assert.deepEqual(await one('add birthday of Neha on 31/12'), ['birthday', 'Neha', 12, 31]);
  assert.deepEqual(await one('remind me on 31st of December to wish Priya happy birthday'), ['birthday', 'Priya', 12, 31]);
  assert.deepEqual(await one("don't forget Amit's b'day on 9 aug"), ['birthday', 'Amit', 8, 9]);
  assert.deepEqual(await one('send a birthday wish to Kavya on Jan 15'), ['birthday', 'Kavya', 1, 15]);
  assert.deepEqual(await one('Aditya Sharma birthday 3 sept'), ['birthday', 'Aditya Sharma', 9, 3]);
});

test('anniversaries: wedding, work, generic', async () => {
  assert.deepEqual(await one("Priya's wedding anniversary is 14 Feb"), ['anniversary', 'Priya', 2, 14]);
  assert.deepEqual(await one("mom and dad's anniversary on 5 june"), ['anniversary', 'Mom and Dad', 6, 5]);
  const [w] = await cel("Anita's work anniversary is on 1 April");
  assert.deepEqual([w.kind, w.name, w.month, w.day, w.note], ['anniversary', 'Anita', 4, 1, 'work anniversary']);
  const [m] = await cel('remind me about Suresh and Meena wedding anniversary on 20 nov');
  assert.deepEqual([m.kind, m.name, m.month, m.day, m.note], ['anniversary', 'Suresh and Meena', 11, 20, 'wedding anniversary']);
});

test('date forms: numeric, ordinals, month first, relative days, years', async () => {
  assert.deepEqual(await one('Neha birthday 31-12'), ['birthday', 'Neha', 12, 31]);
  assert.deepEqual(await one('Neha birthday 5/3'), ['birthday', 'Neha', 3, 5]); // day first, as in India
  assert.deepEqual(await one('Neha birthday 12/31'), ['birthday', 'Neha', 12, 31]); // cannot be day-first: swapped
  assert.deepEqual(await one('birthday of Sam tomorrow'), ['birthday', 'Sam', 10, 8]);
  assert.deepEqual(await one('birthday of Sam today'), ['birthday', 'Sam', 10, 7]);
  const [born] = await cel('aditya birthday 31-12-1990');
  assert.equal(born.year, 1990);
  const [future] = await cel('aditya birthday 31 dec 2026');
  assert.equal(future.year, undefined); // the next occurrence, not a birth year
  const [hint] = await cel('Rohit birthday 3 march born in 1985');
  assert.deepEqual([hint.name, hint.year], ['Rohit', 1985]);
  assert.equal(findDate('on 31 feb', 2026), null); // not a real day
  assert.deepEqual((findDate('29 feb', 2026) ?? {}).day, 29); // leap day is a valid yearly date
});

test('Hinglish and Hindi', async () => {
  assert.deepEqual(await one('aditya ka birthday 31 dec ko yaad dilana'), ['birthday', 'Aditya', 12, 31]);
  assert.deepEqual(await one('mere dost rohit ka janamdin 5 march ko hai'), ['birthday', 'Rohit', 3, 5]);
  assert.deepEqual(await one('रमेश का जन्मदिन 5 मार्च को है'), ['birthday', 'रमेश', 3, 5]);
  assert.deepEqual(await one('मुझे 31 दिसंबर को आदित्य को जन्मदिन की बधाई देनी है याद दिलाना'), ['birthday', 'आदित्य', 12, 31]);
  assert.deepEqual(await one('शादी की सालगिरह रमेश और सीमा 14 फरवरी'), ['anniversary', 'रमेश और सीमा', 2, 14]);
});

test('Marathi', async () => {
  assert.deepEqual(await one('आदित्य का वाढदिवस ३१ डिसेंबरला'), ['birthday', 'आदित्य', 12, 31]);
  assert.deepEqual(await one('आदित्यचा वाढदिवस ३१ डिसेंबरला आहे'), ['birthday', 'आदित्य', 12, 31]);
  assert.deepEqual(await one('मला ३१ डिसेंबरला आदित्यला वाढदिवसाच्या शुभेच्छा द्यायच्या आहेत'), ['birthday', 'आदित्य', 12, 31]);
  assert.deepEqual(await one('रमेश आणि सीमाचा लग्नाचा वाढदिवस १४ फेब्रुवारी'), ['anniversary', 'रमेश आणि सीमा', 2, 14]); // "wedding birthday" is an anniversary
});

test('Gujarati, Bengali, Tamil, Telugu', async () => {
  assert.deepEqual(await one('આદિત્યનો જન્મદિવસ ૩૧ ડિસેમ્બરે છે'), ['birthday', 'આદિત્ય', 12, 31]);
  assert.deepEqual(await one('આદિત્યને ૩૧ ડિસેમ્બરે જન્મદિવસની શુભેચ્છા આપવાનું યાદ અપાવો'), ['birthday', 'આદિત્ય', 12, 31]);
  assert.deepEqual(await one('আদিত্যের জন্মদিন ৩১ ডিসেম্বর'), ['birthday', 'আদিত্য', 12, 31]);
  assert.deepEqual(await one('ডিসেম্বর ৩১ তারিখে আদিত্যের জন্মদিনের শুভেচ্ছা জানাতে মনে করিয়ে দাও'), ['birthday', 'আদিত্য', 12, 31]);
  assert.deepEqual(await one('ஆதித்யாவின் பிறந்தநாள் டிசம்பர் 31'), ['birthday', 'ஆதித்யா', 12, 31]);
  assert.deepEqual(await one('31 டிசம்பர் ஆதித்யா பிறந்தநாள் வாழ்த்து சொல்ல நினைவூட்டு'), ['birthday', 'ஆதித்யா', 12, 31]);
  assert.deepEqual(await one('ఆదిత్య పుట్టినరోజు డిసెంబర్ 31న'), ['birthday', 'ఆదిత్య', 12, 31]);
  assert.deepEqual(await one('డిసెంబర్ 31న ఆదిత్యకు పుట్టినరోజు శుభాకాంక్షలు చెప్పమని గుర్తు చేయి'), ['birthday', 'ఆదిత్య', 12, 31]);
});

test('Kannada, Malayalam, Punjabi, Urdu', async () => {
  assert.deepEqual(await one('ಆದಿತ್ಯ ಹುಟ್ಟುಹಬ್ಬ ಡಿಸೆಂಬರ್ 31'), ['birthday', 'ಆದಿತ್ಯ', 12, 31]);
  assert.deepEqual(await one('ಡಿಸೆಂಬರ್ 31 ರಂದು ಆದಿತ್ಯನಿಗೆ ಹುಟ್ಟುಹಬ್ಬದ ಶುಭಾಶಯ ಹೇಳಲು ನೆನಪಿಸಿ'), ['birthday', 'ಆದಿತ್ಯ', 12, 31]);
  assert.deepEqual(await one('ആദിത്യന്റെ ജന്മദിനം ഡിസംബർ 31'), ['birthday', 'ആദിത്യൻ', 12, 31]);
  assert.deepEqual(await one('ഡിസംബർ 31 ന് ആദിത്യന് പിറന്നാൾ ആശംസ പറയാൻ ഓർമ്മിപ്പിക്കുക'), ['birthday', 'ആദിത്യൻ', 12, 31]);
  assert.deepEqual(await one('ਆਦਿਤਿਆ ਦਾ ਜਨਮ ਦਿਨ 31 ਦਸੰਬਰ ਨੂੰ ਹੈ'), ['birthday', 'ਆਦਿਤਿਆ', 12, 31]);
  assert.deepEqual(await one('31 ਦਸੰਬਰ ਨੂੰ ਆਦਿਤਿਆ ਨੂੰ ਜਨਮ ਦਿਨ ਦੀ ਵਧਾਈ ਦੇਣੀ ਯਾਦ ਦਿਵਾਉਣਾ'), ['birthday', 'ਆਦਿਤਿਆ', 12, 31]);
  assert.deepEqual(await one('آدتیہ کی سالگرہ 31 دسمبر کو ہے'), ['birthday', 'آدتیہ', 12, 31]);
  assert.deepEqual(await one('31 دسمبر کو آدتیہ کو سالگرہ کی مبارکباد دینا یاد دلانا'), ['birthday', 'آدتیہ', 12, 31]);
  assert.deepEqual(await one('خالد اور سارہ کی شادی کی سالگرہ 14 فروری'), ['anniversary', 'خالد اور سارہ', 2, 14]);
});

test('names keep their script: nothing is translated or transliterated, Latin names are capitalised', async () => {
  const [a] = await cel('रमेश का जन्मदिन 5 मार्च को है');
  assert.equal(a.name, 'रमेश');
  const [b] = await cel('aditya birthday 31 dec');
  assert.equal(b.name, 'Aditya');
  const [c] = await cel('McDonald birthday 31 dec');
  assert.equal(c.name, 'McDonald'); // mixed case is left alone
});

test('digits of every Indian script and Arabic-Indic are plain digits', () => {
  assert.equal(asciiDigits('३१ ৩১ ૩૧ ੩੧ ௩௧ ౩౧ ೩೧ ൩൧ ٣١ ۳۱'), '31 31 31 31 31 31 31 31 31 31');
});

test('several sentences: celebrations next to tasks and expenses', async () => {
  const r = await ex('Priya birthday 14 Feb. Send the report by Friday. spent 450 on a taxi');
  assert.deepEqual(r.celebrations.map((c) => [c.kind, c.name, c.month, c.day]), [['birthday', 'Priya', 2, 14]]);
  assert.equal(r.candidates.length, 1);
  assert.match(r.candidates[0].actionItem.value, /report/i);
  assert.equal(r.expenses.length, 1);

  const spoken = await ex('remind me on 31 dec to give birthday wish to aditya also submit the invoice tomorrow');
  assert.deepEqual(spoken.celebrations.map((c) => [c.name, c.month, c.day]), [['Aditya', 12, 31]]);
  assert.equal(spoken.candidates.length, 1);
  assert.match(spoken.candidates[0].actionItem.value, /invoice/i);

  const two = await ex('aditya birthday 31 dec and priya anniversary 14 feb');
  assert.deepEqual(two.celebrations.map((c) => [c.kind, c.name, c.month, c.day]), [['birthday', 'Aditya', 12, 31], ['anniversary', 'Priya', 2, 14]]);
  const hi = await ex('आदित्य का जन्मदिन 31 दिसंबर को है। कल रिपोर्ट भेजनी है');
  assert.equal(hi.celebrations.length, 1);
  assert.equal(hi.candidates.length, 1);
});

test('NOT celebrations: organising or buying for a birthday stays a task (decision: those are chores, not a date to remember)', async () => {
  for (const text of [
    'buy a birthday cake for the party tomorrow',
    'buy a gift for the team party',
    'plan priya birthday party on 5 march',
    'order balloons for rahul birthday on 3 may',
    'remind me to send a birthday gift to aditya on 31 dec',
    'पार्टी के लिए केक खरीदना है आदित्य के जन्मदिन पर 31 दिसंबर',
    'send the report to finance by Friday',
    'spent 450 on a taxi yesterday',
  ]) {
    const r = await ex(text);
    assert.equal(r.celebrations.length, 0, `should not be a celebration: ${text}`);
    assert.ok(r.candidates.length + r.expenses.length >= 1, `should still be a task or expense: ${text}`);
  }
});

test('NOT celebrations: no person or no day is not enough, those fall through to the task flow', async () => {
  for (const text of ['birthday on 31 dec', 'Rahul birthday', 'wish happy birthday', 'it is a birthday']) {
    assert.deepEqual((await ex(text)).celebrations, [], text);
  }
  assert.equal(celebrationFrom('Rahul birthday', { ref: new Date(REF), tz: 'Asia/Kolkata' }), null);
});

test('parseCelebration: empty and unrelated text give an empty list, never an error', async () => {
  assert.deepEqual(await cel('hello there'), []);
  assert.deepEqual(await cel('   '), []);
  const r = await h.parseCelebration({ ...base, text: 'aditya birthday 31 dec' });
  assert.equal(r.provider, 'heuristic');
  assert.equal(r.promptVersion, 'celebration-v1');
});

// ---------------------------------------------------------------------------
// AiIntakeService

function recorder() {
  const inserts = [];
  const db = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT BIN_TO_UUID(id) id, name, code FROM task_categories')) return [[]];
      if (sql.includes('INSERT INTO ai_intake_runs')) inserts.push({ params, result: params[5] });
      return [{ affectedRows: 1 }];
    },
  };
  return { db, inserts };
}
const auth = { userId: 'u1', orgRow: { currency: 'INR' }, requireOrg: () => 'org1' };
const cipher = { encrypt: (v) => `enc(${v.length})` };

test('AiIntakeService.parseCelebration records the run and returns { extractionId, provider, celebrations }', async () => {
  const { db, inserts } = recorder();
  const svc = new AiIntakeService({ db, cipher, provider: h });
  const res = await svc.parseCelebration(auth, { text: 'remind me on 31 dec to give birthday wish to aditya', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, source: 'voice' });
  assert.ok(res.extractionId);
  assert.equal(res.provider, 'heuristic');
  assert.deepEqual(res.celebrations.map((c) => [c.kind, c.name, c.month, c.day]), [['birthday', 'Aditya', 12, 31]]);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].params[3], 'AUDIO');
  assert.ok(inserts[0].params[6] > 0.8, 'confidence stored from the celebration fields');
  assert.match(inserts[0].result, /"celebrations"/);
});

test('AiIntakeService.extract always returns celebrations (an array) and counts them in the average confidence', async () => {
  const { db } = recorder();
  const svc = new AiIntakeService({ db, cipher, provider: h });
  const withOne = await svc.extract(auth, { text: 'aditya birthday 31 dec', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, source: 'text', multi: true });
  assert.equal(withOne.celebrations.length, 1);
  assert.deepEqual(withOne.candidates, []);
  const none = await svc.extract(auth, { text: 'send the report to finance by friday', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: REF, source: 'text', multi: true });
  assert.deepEqual(none.celebrations, []);
  assert.equal(averageConfidence([], [], [{ confidence: { kind: 1, name: 0.5, date: 0 } }]), 0.5);
  assert.equal(averageConfidence([], [], []), null);
});

// ---------------------------------------------------------------------------
// Gemini

const KEY = 'AIzaTEST-secret-key-0123456789';
const envelope = (payload) => ({ candidates: [{ content: { role: 'model', parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] }, finishReason: 'STOP' }] });
const respond = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function fakeFetch(...responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return responses[Math.min(calls.length - 1, responses.length - 1)];
  };
  fn.calls = calls;
  return fn;
}
const gem = (fetch) => new GeminiAiProvider({ apiKey: KEY, model: 'gemini-test', fetch, retryDelayMs: 1 });
const item = (extra = {}) => ({ sourceText: 'remind me on 31 dec to give birthday wish to aditya', kind: 'birthday', kindConfidence: 0.97, name: 'aditya', nameConfidence: 0.9, month: 12, day: 31, year: null, dateConfidence: 0.95, note: null, ...extra });

test('Gemini extract: celebrations are mapped, bad ones dropped, and the same sentence is not also a task', async () => {
  const payload = {
    tasks: [
      { sourceText: 'remind me on 31 dec to give birthday wish to aditya', actionItem: { value: 'Wish Aditya happy birthday', confidence: 0.8 }, deadline: { value: '2026-12-31T18:00:00', phrase: 'on 31 dec', confidence: 0.9, ambiguous: false }, category: { confidence: 0 }, tags: { value: [], confidence: 0.5 }, priority: { value: 'medium', confidence: 0.6 }, followUp: { required: false, confidence: 0.7 } },
      { sourceText: 'submit the invoice', actionItem: { value: 'Submit the invoice', confidence: 0.9 }, deadline: { confidence: 0 }, category: { confidence: 0 }, tags: { value: [], confidence: 0.5 }, priority: { value: 'medium', confidence: 0.6 }, followUp: { required: false, confidence: 0.7 } },
    ],
    expenses: [],
    celebrations: [
      item({ name: 'आदित्य', year: 1990 }),
      item({ month: 2, day: 31 }), // not a real day
      item({ kind: 'party' }), // unknown kind
      item({ name: '' }), // no name
      item({ month: '12', day: '5', year: 2026, name: 'Priya', kind: 'anniversary', note: 'wedding anniversary' }), // strings coerce; a current-year year is not a birth year
    ],
  };
  const fetch = fakeFetch(respond(200, envelope(payload)));
  const res = await gem(fetch).extract({ ...base, text: 'remind me on 31 dec to give birthday wish to aditya. submit the invoice', multi: true, categories: [], currency: 'INR' });
  assert.equal(res.provider, 'gemini');
  assert.equal(res.promptVersion, 'gemini-extract-v3');
  assert.deepEqual(res.celebrations.map((c) => [c.kind, c.name, c.month, c.day, c.year, c.note]), [
    ['birthday', 'आदित्य', 12, 31, 1990, undefined],
    ['anniversary', 'Priya', 12, 5, undefined, 'wedding anniversary'],
  ]);
  assert.deepEqual(res.celebrations[0].confidence, { kind: 0.97, name: 0.9, date: 0.95 });
  assert.match(res.celebrations[0].candidateId, /^cel_/);
  assert.deepEqual(res.candidates.map((c) => c.actionItem.value), ['Submit the invoice'], 'the birthday sentence is not also a task');
  const sent = fetch.calls[0].body;
  assert.deepEqual(sent.generationConfig.responseSchema, RESPONSE_SCHEMAS.extract);
  assert.ok(sent.generationConfig.responseSchema.properties.celebrations);
  assert.ok(sent.systemInstruction.parts[0].text.includes('Celebrations:'));
});

test('Gemini extract without a celebrations field (older mock / model) still works', async () => {
  const payload = { tasks: [], expenses: [] };
  const res = await gem(fakeFetch(respond(200, envelope(payload)))).extract({ ...base, text: 'nothing here', multi: true, categories: [] });
  assert.deepEqual(res.celebrations, []);
});

test('Gemini parseCelebration: request shape, mapping, and the prompt carries the language rules', async () => {
  const fetch = fakeFetch(respond(200, envelope({ celebrations: [item({ name: 'ಆದಿತ್ಯ' })] })));
  const res = await gem(fetch).parseCelebration({ ...base, text: 'ಡಿಸೆಂಬರ್ 31 ರಂದು ಆದಿತ್ಯನಿಗೆ ಹುಟ್ಟುಹಬ್ಬದ ಶುಭಾಶಯ ಹೇಳಲು ನೆನಪಿಸಿ' });
  assert.equal(res.provider, 'gemini');
  assert.equal(res.promptVersion, 'gemini-celebration-v1');
  assert.deepEqual(res.celebrations.map((c) => [c.name, c.month, c.day]), [['ಆದಿತ್ಯ', 12, 31]]);
  const { body, url } = fetch.calls[0];
  assert.ok(url.endsWith('gemini-test:generateContent'));
  assert.deepEqual(body.generationConfig.responseSchema, RESPONSE_SCHEMAS.parseCelebration);
  const system = body.systemInstruction.parts[0].text;
  for (const s of ['NEVER translate', 'जन्मदिन', 'பிறந்தநாள்', 'लग्नाचा वाढदिवस', 'ONLY a past year']) assert.ok(system.includes(s), `prompt lacks ${s}`);
  assert.ok(body.contents[0].parts[0].text.includes('2026-10-07'), 'the reference day is in the prompt');
});

test('Gemini parseCelebration falls back to the heuristic on any failure, tagged with the reason', async () => {
  for (const [response, reason] of [[respond(200, envelope('not json')), 'GEMINI_INVALID_JSON'], [respond(200, envelope({ wrong: true })), 'GEMINI_SCHEMA'], [respond(400, { error: 'bad' }), 'GEMINI_HTTP_400']]) {
    const res = await gem(fakeFetch(response)).parseCelebration({ ...base, text: 'aditya birthday 31 dec' });
    assert.equal(res.provider, 'heuristic');
    assert.equal(res.fallbackReason, reason);
    assert.deepEqual(res.celebrations.map((c) => [c.name, c.month, c.day]), [['Aditya', 12, 31]]);
  }
});

test('Gemini extract falls back to the heuristic with celebrations intact', async () => {
  const res = await gem(fakeFetch(respond(200, envelope('garbage')))).extract({ ...base, text: 'aditya birthday 31 dec', multi: true, categories: [] });
  assert.equal(res.provider, 'heuristic');
  assert.equal(res.celebrations.length, 1);
});
