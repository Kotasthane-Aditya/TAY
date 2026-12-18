import test from 'node:test';
import assert from 'node:assert/strict';
import { HeuristicAiProvider, parseAmount, resolveDeadline } from '../src/ai/heuristic.js';
import { digitsToAscii, evalNumber, hasIndic, norm, tenseOf } from '../src/ai/indic.js';

// Hindi / Marathi / Hinglish support of the heuristic provider (docs/multilingual-voice/02-HEURISTIC-SPEC.md).
// The vocabulary has not been reviewed by native speakers; these tests pin the behaviour we implemented.
const provider = new HeuristicAiProvider();
const REF = '2026-10-07T06:30:00.000Z'; // Wed 7 Oct 2026, 12:00 IST
const TZ = 'Asia/Kolkata';
const at = (date, time = '18:00') => new Date(`${date}T${time}:00+05:30`).toISOString();
const run = (text, extra = {}) => provider.extract({ text, language: 'en-IN', timezone: TZ, referenceTime: REF, multi: false, categories: [], ...extra });
const one = async (text, extra) => (await run(text, extra)).candidates[0];
const dl = async (text, extra) => (await one(text, extra)).deadline;
const expenses = async (text, extra = {}) =>
  (await provider.parseExpense({ text, language: 'hi-IN', timezone: TZ, referenceTime: REF, currency: 'INR', ...extra })).expenses;

test('1. Devanagari digits are normalised for parsing only; title keeps the original script', async () => {
  assert.equal(digitsToAscii('१०:३० ₹ ५०००'), '10:30 ₹ 5000');
  assert.equal(norm('१५').s, '15');
  const c = await one('उद्या सकाळी १० वाजता बैठक ठेव');
  assert.equal(c.deadline.value, at('2026-10-08', '10:00'));
  assert.equal(c.actionItem.value, 'बैठक ठेव');
  assert.equal(c.sourceText, 'उद्या सकाळी १० वाजता बैठक ठेव');
  assert.equal(c.deadline.phrase, 'उद्या सकाळी १० वाजता'); // original text, original digits
  assert.equal(parseAmount('₹ ५०००').amount, 5000);
  assert.equal(parseAmount('खर्च ४५०').amount, 450);
});

test('the exact example sentences', async () => {
  const a = await one('उद्या सकाळी दहा वाजता बैठक ठेव.');
  assert.equal(a.deadline.value, at('2026-10-08', '10:00'));
  assert.equal(a.deadline.ambiguous, false);
  assert.equal(a.actionItem.value, 'बैठक ठेव');

  const b = await one('कल सुबह दस बजे मीटिंग रखना।');
  assert.equal(b.deadline.value, at('2026-10-08', '10:00'));
  assert.equal(b.deadline.ambiguous, false);
  assert.equal(b.actionItem.value, 'मीटिंग रखना');

  const c = await one('उद्या morning 10 वाजता client meeting ठेव.');
  assert.equal(c.deadline.value, at('2026-10-08', '10:00'));
  assert.equal(c.actionItem.value, 'Client meeting ठेव');

  const d = await one('कल morning 10 बजे client meeting रखना.');
  assert.equal(d.deadline.value, at('2026-10-08', '10:00'));
  assert.equal(d.deadline.ambiguous, false);
  assert.equal(d.actionItem.value, 'Client meeting रखना');

  const e = await one('रमेशला पाच हजार रुपये द्यायचे आहेत, तातडीने.');
  assert.equal(e.priority.value, 'high');
  assert.equal(e.priority.confidence, 0.92);
  assert.equal(e.actionItem.value, 'रमेशला पाच हजार रुपये द्यायचे आहेत'); // amount kept, urgency word removed
  assert.equal(e.deadline.value, undefined); // "5000" is an amount, not a time
  assert.equal(e.deadline.confidence, 0);
  const eAll = await run('रमेशला पाच हजार रुपये द्यायचे आहेत, तातडीने.');
  assert.equal(eAll.expenses.length, 0); // still to pay = a task, not a spent expense

  const f = await one('कल क्लाइंट को फोन करना है, बहुत जरूरी है, एक लाख का पेमेंट लेना है।');
  assert.equal(f.deadline.value, at('2026-10-08')); // no time → 18:00
  assert.equal(f.deadline.ambiguous, false); // करना है / लेना है = future
  assert.equal(f.priority.value, 'high');
  assert.equal(f.actionItem.value, 'क्लाइंट को फोन करना है, एक लाख का पेमेंट लेना है');

  const g = await one('परवा संध्याकाळी पाच वाजता सुनील सरांना भेटायचं आहे.');
  assert.equal(g.deadline.value, at('2026-10-09', '17:00')); // future ⇒ day after tomorrow
  assert.equal(g.deadline.ambiguous, false);
  assert.equal(g.actionItem.value, 'सुनील सरांना भेटायचं आहे');

  const h = await one('परवा मी सुनीलला भेटलो होतो');
  assert.equal(h.deadline.value, undefined); // past ⇒ NOT a future deadline
  assert.equal(h.deadline.confidence, 0);
  assert.equal(h.actionItem.value, 'परवा मी सुनीलला भेटलो होतो');
});

test('2. relative-date vocabulary: Marathi and Hindi', async () => {
  assert.equal((await dl('आज बैठक ठेव')).value, at('2026-10-07'));
  assert.equal((await dl('उद्या बैठक ठेव')).value, at('2026-10-08'));
  for (const text of ['3 दिवसांनी रिपोर्ट पाठव', 'तीन दिवसांनी रिपोर्ट पाठव', '3 दिवसानंतर रिपोर्ट पाठव', '3 दिन बाद रिपोर्ट भेजना', '3 din baad report bhejna']) {
    assert.equal((await dl(text, { language: 'mr-IN' })).value, at('2026-10-10'), text);
  }
  const twoDaysLater = await one('मला 2 दिवसानंतर dentist-ची appointment घ्यायची आहे', { language: 'mr-IN' });
  assert.equal(twoDaysLater.deadline.value, at('2026-10-09'));
  assert.equal(twoDaysLater.actionItem.value, 'मला dentist-ची appointment घ्यायची आहे');
  assert.equal((await dl('4 दिवसांनी dentist appointment book करायची आहे')).value, at('2026-10-11'));
  assert.equal((await dl('3 दिवसांनी सकाळी 10 वाजता dentist appointment book करायची आहे')).value, at('2026-10-10', '10:00'));
  assert.equal((await dl('0 दिवसांनी रिपोर्ट पाठव')).value, undefined);
  assert.equal((await dl('366 दिवसांनी रिपोर्ट पाठव')).value, undefined);
  assert.equal((await dl('कल बैठक रखना')).value, at('2026-10-08'));
  assert.equal((await dl('परसों मीटिंग रखनी है')).value, at('2026-10-09'));
  assert.equal((await dl('परवा बैठक ठेव')).value, at('2026-10-09'));
  const now = await dl('अभी फोन करना है');
  assert.equal(now.value, REF);
  assert.equal((await dl('आत्ता फोन करायचा आहे')).value, REF);
  assert.equal((await dl('पुढच्या आठवड्यात रिपोर्ट पाठव')).value, at('2026-10-14'));
  assert.equal((await dl('अगले हफ्ते रिपोर्ट भेजना')).value, at('2026-10-14'));
  assert.equal((await dl('अगले सप्ताह रिपोर्ट भेजना')).value, at('2026-10-14'));
  assert.equal((await dl('या आठवड्यात रिपोर्ट पाठव')).value, at('2026-10-09')); // same as English "this week" → Friday
  assert.equal((await dl('इस हफ्ते रिपोर्ट भेजना')).value, at('2026-10-09'));
  assert.equal((await dl('महिन्याच्या शेवटी बिल भरा')).value, at('2026-10-31'));
  assert.equal((await dl('महीने के अंत तक रिपोर्ट भेजना')).value, at('2026-10-31'));
  assert.equal((await dl('महीने के अंत तक रिपोर्ट भेजना')).phrase, 'end of month');
  const past = await dl('काल रिपोर्ट पाठवला');
  assert.equal(past.value, undefined);
});

test('2b. weekdays in both languages, with and without prefixes', async () => {
  const days = [
    ['रविवार', '2026-10-11'], ['सोमवार', '2026-10-12'], ['मंगळवार', '2026-10-13'], ['मंगलवार', '2026-10-13'], ['बुधवार', '2026-10-14'],
    ['गुरुवार', '2026-10-08'], ['गुरूवार', '2026-10-08'], ['शुक्रवार', '2026-10-09'], ['शनिवार', '2026-10-10'],
  ];
  for (const [word, date] of days) {
    const d = await dl(`${word} पर्यंत रिपोर्ट पाठव`);
    assert.equal(d.value, at(date), word);
    assert.equal(d.ambiguous, false, word);
  }
  assert.equal((await dl('मंगळवारी बैठक आहे')).value, at('2026-10-13')); // Marathi locative
  assert.equal((await dl('शुक्रवार को रिपोर्ट भेजना')).value, at('2026-10-09'));
  assert.deepEqual(resolveDeadline('शुक्रवार पर्यंत रिपोर्ट पाठव', new Date(REF), TZ, 'mr-IN').strip, ['शुक्रवार पर्यंत']);
  // "next Friday" follows the English path: ambiguous, two alternatives.
  for (const text of ['पुढच्या शुक्रवारी बैठक ठेवा', 'अगले शुक्रवार मीटिंग रखना']) {
    const n = await dl(text);
    assert.equal(n.value, at('2026-10-16'), text);
    assert.equal(n.ambiguous, true, text);
    assert.equal(n.confidence, 0.55, text);
    assert.deepEqual(n.alternatives.map((a) => a.value), [at('2026-10-09'), at('2026-10-16')], text);
  }
  assert.equal((await dl('मी सोमवारी सुनीलला भेटलो')).value, undefined); // past tense ⇒ not a future deadline
  assert.equal((await dl('गेल्या शुक्रवारी रिपोर्ट पाठवला')).value, undefined);
});

test('3. parts of day → default hours (09 / 14 / 18, night 21)', async () => {
  assert.equal((await dl('उद्या सकाळी रिपोर्ट पाठव')).value, at('2026-10-08', '09:00'));
  assert.equal((await dl('कल सुबह रिपोर्ट भेजना')).value, at('2026-10-08', '09:00'));
  assert.equal((await dl('उद्या दुपारी फोन करा')).value, at('2026-10-08', '14:00'));
  assert.equal((await dl('कल दोपहर फोन करना')).value, at('2026-10-08', '14:00'));
  assert.equal((await dl('उद्या संध्याकाळी फोन करा')).value, at('2026-10-08', '18:00'));
  assert.equal((await dl('कल शाम को फोन करना')).value, at('2026-10-08', '18:00'));
  assert.equal((await dl('आज रात्री जेवण बनवा')).value, at('2026-10-07', '21:00'));
  assert.equal((await dl('कल रात को फोन करना')).value, at('2026-10-08', '21:00'));
  // A bare part of day with no day or clock is not a deadline.
  assert.equal((await dl('सकाळी जेवण')).value, undefined);
  assert.equal((await dl('सुबह')).value, undefined);
});

test('4. clock times, number words and fractions, AM/PM from the part of day', async () => {
  const cases = [
    ['उद्या दहा वाजता बैठक ठेव', '10:00'],
    ['उद्या 10 वाजता बैठक ठेव', '10:00'],
    ['कल दस बजे मीटिंग रखना', '10:00'],
    ['कल सुबह पाँच बजे उठना', '05:00'],
    ['कल सुबह पांच बजे उठना', '05:00'],
    ['उद्या सकाळी पाच वाजता उठायचं', '05:00'],
    ['उद्या सकाळी साडेचार वाजता उठायचं', '04:30'],
    ['कल सुबह साढ़े चार बजे उठना', '04:30'],
    ['कल शाम सवा पाँच बजे मीटिंग रखना', '17:15'],
    ['उद्या संध्याकाळी सव्वा पाच वाजता भेटू', '17:15'],
    ['उद्या संध्याकाळी पावणे सहा वाजता भेटू', '17:45'],
    ['कल डेढ़ बजे आना है', '13:30'],
    ['कल ढाई बजे आना है', '14:30'],
    ['उद्या संध्याकाळी 5 वाजता भेटू', '17:00'],
    ['उद्या संध्याकाळी 5 भेटू', '17:00'], // part of day + bare number
    ['उद्या रात्री 9 वाजता जेवण', '21:00'],
    ['कल रात 9 बजे खाना', '21:00'],
    ['उद्या दुपारी 2 वाजता कॉल करा', '14:00'],
    ['कल दोपहर 2 बजे कॉल करना', '14:00'],
    ['उद्या सकाळी १०:३० वाजता भेटू', '10:30'],
    ['उद्या सकाळी बारा वाजता भेटू', '12:00'],
    ['उद्या 5pm भेटू', '17:00'],
    ['उद्या 10 am भेटू', '10:00'],
  ];
  for (const [text, time] of cases) {
    const d = await dl(text);
    assert.equal(d.value, at(text.includes('उद्या') || text.includes('कल') ? '2026-10-08' : '2026-10-07', time), text);
  }
  assert.equal((await dl('आज रात्री 12 वाजता')).value, at('2026-10-08', '00:00')); // midnight is the start of tomorrow
  // A bare clock time is the next time the clock reads that.
  assert.equal((await dl('5 वाजता मीटिंग')).value, at('2026-10-07', '17:00'));
  assert.equal((await dl('5 वाजता मीटिंग')).confidence, 0.68); // a guessed PM lowers confidence
  assert.equal((await dl('सकाळी 10 वाजता फोन करा')).value, at('2026-10-08', '10:00')); // 10:00 today has passed
});

test('5. number words 1-99 for Marathi and Hindi, with spelling variants', () => {
  const v = (s) => evalNumber(norm(s).s).value;
  const table = [
    ['एक', 1], ['दो', 2], ['दोन', 2], ['तीन', 3], ['चार', 4], ['पाच', 5], ['पांच', 5], ['पाँच', 5], ['छह', 6], ['छः', 6], ['सहा', 6],
    ['सात', 7], ['आठ', 8], ['नौ', 9], ['नऊ', 9], ['दस', 10], ['दहा', 10], ['ग्यारह', 11], ['अकरा', 11], ['बारह', 12], ['बारा', 12],
    ['पंद्रह', 15], ['पंधरा', 15], ['सोळा', 16], ['सोलह', 16], ['उन्नीस', 19], ['एकोणीस', 19], ['बीस', 20], ['वीस', 20],
    ['पच्चीस', 25], ['पंचवीस', 25], ['अठ्ठावीस', 28], ['अट्ठाईस', 28], ['तीस', 30], ['पैंतीस', 35], ['पस्तीस', 35],
    ['चालीस', 40], ['चाळीस', 40], ['पैंतालीस', 45], ['पंचेचाळीस', 45], ['पचास', 50], ['पन्नास', 50], ['पचपन', 55], ['साठ', 60],
    ['पैंसठ', 65], ['पासष्ट', 65], ['सत्तर', 70], ['पचहत्तर', 75], ['पंच्याहत्तर', 75], ['अस्सी', 80], ['ऐंशी', 80],
    ['पचासी', 85], ['नब्बे', 90], ['नव्वद', 90], ['निन्यानवे', 99], ['नव्व्याण्णव', 99],
  ];
  for (const [word, n] of table) assert.equal(v(word), n, word);
  // multipliers and fractions
  assert.equal(v('पाच हजार'), 5000);
  assert.equal(v('एक लाख'), 100000);
  assert.equal(v('ढाई हजार'), 2500);
  assert.equal(v('साडेतीन हजार'), 3500);
  assert.equal(v('साढ़े तीन हज़ार'), 3500);
  assert.equal(v('डेढ़ हजार'), 1500);
  assert.equal(v('दो सौ पचास'), 250);
  assert.equal(v('दोनशे'), 200);
  assert.equal(v('सव्वा लाख'), 125000);
  assert.equal(v('एक लाख पचास हजार'), 150000);
  assert.equal(v('दो करोड'), 20000000);
  assert.equal(v('५,००,०००'), 500000);
  assert.equal(v('1.5 लाख'), 150000);
});

test('5b. amounts: currency markers, Devanagari digits, multipliers; never invented', () => {
  const amt = (t) => parseAmount(t)?.amount;
  assert.equal(amt('पाच हजार रुपये'), 5000);
  assert.equal(amt('एक लाख का पेमेंट'), 100000);
  assert.equal(amt('ढाई हजार रु.'), 2500);
  assert.equal(amt('साडेतीन हजार रूपये'), 3500);
  assert.equal(amt('₹ ५०००'), 5000);
  assert.equal(amt('५०० रुपये'), 500);
  assert.equal(amt('रु. 450 चा चहा'), 450);
  assert.equal(amt('Rs 450 की चाय'), 450);
  assert.equal(amt('दो सौ रुपये'), 200);
  assert.equal(amt('पाचशे रुपये'), 500);
  assert.equal(amt('५ लाख रुपये'), 500000);
  assert.equal(parseAmount('पाच हजार रुपये').currency, 'INR');
  assert.equal(parseAmount('पाच हजार रुपये').match, 'पाच हजार रुपये'); // original text, for the description
  // never invent an amount
  assert.equal(parseAmount('उद्या सकाळी दहा वाजता बैठक'), null);
  assert.equal(parseAmount('दहा लोकांना बोलवा'), null);
  assert.equal(parseAmount('पंधरा तारखेला भेटू'), null);
  assert.equal(parseAmount('सकाळी 10 वाजता'), null);
  assert.equal(parseAmount('मीटिंग'), null);
});

test('6. urgency keywords map to priority high; low cues to low', async () => {
  for (const word of ['लगेच', 'तातडीने', 'तुरंत', 'अर्जंट', 'बहुत जरूरी है', 'ताबडतोब']) {
    const c = await one(`रिपोर्ट भेज ${word}`);
    assert.equal(c.priority.value, 'high', word);
    assert.equal(c.priority.confidence, 0.92, word);
  }
  for (const word of ['लवकर', 'जल्दी', 'जरूरी']) {
    const c = await one(`${word} रिपोर्ट भेज`);
    assert.equal(c.priority.value, 'high', word);
    assert.equal(c.priority.confidence, 0.7, word);
  }
  assert.equal((await one('ज़रूरी रिपोर्ट भेज')).priority.value, 'high'); // nukta variant
  assert.equal((await one('तातडीचं काम आहे')).priority.value, 'high');
  assert.equal((await one('urgent रिपोर्ट भेजना है')).priority.value, 'high'); // English cue still works
  assert.equal((await one('रिपोर्ट भेजना, कोई जल्दी नहीं')).priority.value, 'low'); // "no hurry" beats "जल्दी"
  assert.equal((await one('निवांत बघा')).priority.value, 'low');
  assert.equal((await one('रिपोर्ट भेजना, आराम से')).priority.value, 'low');
  assert.equal((await one('रिपोर्ट पाठव')).priority.value, 'medium');
  assert.equal((await one('रिपोर्ट पाठव तातडीने')).actionItem.value, 'रिपोर्ट पाठव');
});

test('7. ambiguity: कल / परवा / परसों, decided by tense cues', async () => {
  // future / obligation cues ⇒ tomorrow, not ambiguous
  const fut = await dl('कल क्लाइंट को फोन करना है');
  assert.equal(fut.value, at('2026-10-08'));
  assert.equal(fut.ambiguous, false);
  assert.equal((await dl('परवा सुनीलला भेटायचं आहे')).value, at('2026-10-09'));
  assert.equal((await dl('परसों रिपोर्ट भेजनी चाहिए')).value, at('2026-10-09'));
  assert.equal((await dl('परवा सुनीलला भेटू')).ambiguous, false);
  // past cues ⇒ not a deadline
  for (const text of ['कल मीटिंग थी', 'कल मैं ऑफिस गया था', 'परसों मीटिंग थी', 'परवा मी ऑफिसला गेलो होतो', 'कल मैंने रिपोर्ट भेजा']) {
    const d = await dl(text);
    assert.equal(d.value, undefined, text);
    assert.equal(d.confidence, 0, text);
  }
  // no evidence → honest ambiguity, most-likely (future) value, lowered confidence, both readings
  const amb = await dl('कल मीटिंग');
  assert.equal(amb.ambiguous, true);
  assert.ok(amb.confidence <= 0.6);
  assert.equal(amb.value, at('2026-10-08')); // tasks default to the future reading
  assert.equal(amb.alternatives.length, 2);
  assert.deepEqual(amb.alternatives.map((a) => a.value), [at('2026-10-06'), at('2026-10-08')]);
  assert.match(amb.alternatives[0].label, /^Yesterday/);
  assert.match(amb.alternatives[1].label, /^Tomorrow/);
  // conflicting evidence → also ambiguous
  const conflict = await dl('कल मीटिंग थी, अब फिर रखना है');
  assert.equal(conflict.ambiguous, true);
  assert.ok(conflict.confidence <= 0.6);
  // परवा / परसों without evidence
  const parva = await dl('परवा बैठक');
  assert.equal(parva.ambiguous, true);
  assert.deepEqual(parva.alternatives.map((a) => a.value), [at('2026-10-05'), at('2026-10-09')]);
  assert.match(parva.alternatives[0].label, /^Day before yesterday/);
  assert.equal((await dl('परसों')).ambiguous, true);
  // time of day is applied to both readings
  const withTime = await dl('कल सुबह दस बजे मीटिंग');
  assert.equal(withTime.ambiguous, true);
  assert.deepEqual(withTime.alternatives.map((a) => a.value), [at('2026-10-06', '10:00'), at('2026-10-08', '10:00')]);
  // an unambiguous word is never flagged
  assert.equal((await dl('उद्या बैठक')).ambiguous, false);
  assert.equal(tenseOf('कल मीटिंग'), null);
  assert.equal(tenseOf('रखना'), 'future');
  assert.equal(tenseOf('भेटलो होतो'), 'past');
});

test('7b. expenses default to the past; spentOn confidence is lowered when tense is unknown', async () => {
  const [a] = await expenses('कल ₹300 खाना');
  assert.equal(a.spentOn.value, '2026-10-06'); // expenses default to the past reading
  assert.ok(a.spentOn.confidence <= 0.6);
  const [b] = await expenses('कल 500 रुपये चाय पर खर्च किए');
  assert.equal(b.spentOn.value, '2026-10-06');
  assert.ok(b.spentOn.confidence > 0.8);
  const [c] = await expenses('परवा 1200 रुपये जेवणावर खर्च झाले, UPI ने');
  assert.equal(c.spentOn.value, '2026-10-05');
  assert.equal(c.paymentMethod, 'UPI');
  assert.equal(c.amount.value, 1200);
  assert.equal(c.category.value, 'food');
  assert.equal(c.description.value, 'जेवणावर');
  const [d] = await expenses('टॅक्सीला ४५० रुपये खर्च केले काल');
  assert.equal(d.amount.value, 450);
  assert.equal(d.currency, 'INR');
  assert.equal(d.category.value, 'travel');
  assert.equal(d.spentOn.value, '2026-10-06');
  assert.equal(d.description.value, 'टॅक्सीला');
  const [e] = await expenses('मंगलवार को पाँच सौ रुपये ऑटो में खर्च हुए');
  assert.equal(e.spentOn.value, '2026-10-06'); // last Tuesday, never in the future
  assert.equal(e.amount.value, 500);
  const [f] = await expenses('आज दो हजार रुपये कपड़े खरीदे रोख');
  assert.equal(f.spentOn.value, '2026-10-07');
  assert.equal(f.paymentMethod, 'Cash');
  assert.equal(f.category.value, 'shopping');
  const [g] = await expenses('काल ₹५०० पेट्रोल');
  assert.equal(g.category.value, 'fuel');
  assert.equal(g.amount.value, 500);
  assert.deepEqual(await expenses('उद्या सकाळी दहा वाजता बैठक'), []); // no amount, no expense
  // extract(): a spent sentence is an expense; a "still to pay" sentence stays a task
  const res = await run('टॅक्सीला ४५० रुपये खर्च केले. उद्या सकाळी दहा वाजता बैठक ठेव।', { multi: true });
  assert.equal(res.expenses.length, 1);
  assert.equal(res.expenses[0].amount.value, 450);
  assert.equal(res.candidates.length, 1);
  assert.equal(res.candidates[0].actionItem.value, 'बैठक ठेव');
});

test('8. mixed-language sentences: both parsers, no double counting, strip from the original title', async () => {
  const cases = [
    ['tomorrow सकाळी 10 वाजता मीटिंग', '2026-10-08', '10:00', 'मीटिंग'],
    ['Friday सकाळी 10 वाजता call', '2026-10-09', '10:00', 'Call'],
    ['उद्या morning meeting ठेव', '2026-10-08', '09:00', 'Meeting ठेव'],
    ['कल evening 6 बजे client call रखना', '2026-10-08', '18:00', 'Client call रखना'],
    ['उद्या afternoon 3 वाजता demo ठेव', '2026-10-08', '15:00', 'Demo ठेव'],
    ['कल सुबह send the report रखना', '2026-10-08', '09:00', 'Send the report रखना'],
    ['send the report tomorrow रात्री 8 वाजता', '2026-10-08', '20:00', 'Send the report'],
  ];
  for (const [text, date, time, title] of cases) {
    const c = await one(text);
    assert.equal(c.deadline.value, at(date, time), text);
    assert.equal(c.actionItem.value, title, text);
  }
  // English words alone, with Devanagari elsewhere, still resolve through the English path
  assert.equal((await dl('उद्या वाला रिपोर्ट, send by EOD')).value, at('2026-10-08')); // Indic word wins; EOD is not double-counted
  assert.equal((await dl('रिपोर्ट भेजना by EOD')).value, at('2026-10-07'));
  assert.equal((await dl('रिपोर्ट भेजना next week')).value, at('2026-10-14'));
  assert.equal((await dl('रिपोर्ट भेजना by end of month')).value, at('2026-10-31'));
  assert.equal((await dl('Friday तक रिपोर्ट भेजना')).value, at('2026-10-09'));
  // Latin-script Hinglish
  const h = await one('kal subah 10 baje meeting rakhna');
  assert.equal(h.deadline.value, at('2026-10-08', '10:00'));
  assert.equal(hasIndic('kal subah 10 baje meeting rakhna'), true);
  assert.equal(hasIndic('Call Kal tomorrow'), false); // "kal" alone is also a name
  // Devanagari digits next to English words
  assert.equal((await dl('उद्या १० am meeting ठेव')).value, at('2026-10-08', '10:00'));
});

test('8b. explicit dates: तारीख / तारखेला and month names', async () => {
  assert.equal((await dl('पंधरा तारखेला मीटिंग')).value, at('2026-10-15'));
  assert.equal((await dl('१५ तारीख को पेमेंट करना है')).value, at('2026-10-15'));
  assert.equal((await dl('१५ ऑक्टोबरला बैठक')).value, at('2026-10-15'));
  assert.equal((await dl('५ तारखेला बैठक')).value, at('2026-11-05')); // 5th has passed this month
  assert.equal((await dl('३१ तारखेला बैठक')).value, at('2026-10-31'));
  assert.equal((await dl('२५ दिसंबर को पार्टी रखना')).value, at('2026-12-25'));
  assert.equal((await dl('५ जनवरी को मीटिंग रखना')).value, at('2027-01-05'));
});

test('9. task splitting on । and Indic connectors', async () => {
  const res = await run('उद्या सकाळी दहा वाजता बैठक ठेव। शुक्रवारपर्यंत रिपोर्ट पाठव', { multi: true });
  assert.equal(res.candidates.length, 2);
  assert.equal(res.candidates[0].deadline.value, at('2026-10-08', '10:00'));
  assert.equal(res.candidates[1].deadline.value, at('2026-10-09'));
  const res2 = await run('कल सुबह मीटिंग रखना है तसेच शुक्रवार को रिपोर्ट भेजना है', { multi: true });
  assert.equal(res2.candidates.length, 2);
  assert.equal(res2.candidates[1].deadline.value, at('2026-10-09'));
  const res3 = await run('उद्या बैठक ठेव आणि मग शुक्रवारी रिपोर्ट पाठव. Also call Ramesh by Friday', { multi: true });
  assert.equal(res3.candidates.length, 3);
  // a plain "और"/"आणि" inside a task is NOT a split (same as English "and")
  const res4 = await run('रमेश और सुरेश को कल फोन करना है', { multi: true });
  assert.equal(res4.candidates.length, 1);
  assert.equal(res4.candidates[0].actionItem.value, 'रमेश और सुरेश को फोन करना है');
  const spokenList = await run(
    'आज रात्री 7:00 वाजता मला एका मैत्रिणीला call करायचा आहे. उद्या सकाळी 10:00 वाजता. मला मुलाच्या शाळेत जायचे आहे. कपडे dry cleaning-ला टाकायचे आहेत आणि परत hair salon-मध्ये जायचे आहे. मला मुलाच्या teacher-ला भेटायला जायचे आहे. 3 दिवसांनी मला dentist-कडे appointment book करायची आहे.',
    { multi: true, language: 'mr-IN' },
  );
  assert.equal(spokenList.candidates.length, 6);
  assert.deepEqual(spokenList.candidates.map((c) => c.deadline.value), [
    at('2026-10-07', '19:00'),
    at('2026-10-08', '10:00'),
    undefined,
    undefined,
    undefined,
    at('2026-10-10'),
  ]);
  assert.deepEqual(spokenList.candidates.map((c) => c.actionItem.value), [
    'मला एका मैत्रिणीला call करायचा आहे',
    'मला मुलाच्या शाळेत जायचे आहे',
    'कपडे dry cleaning-ला टाकायचे आहेत',
    'परत hair salon-मध्ये जायचे आहे',
    'मला मुलाच्या teacher-ला भेटायला जायचे आहे',
    'मला dentist-कडे appointment book करायची आहे',
  ]);
  const fragmentedDictation = await run(
    'मला आज संध्याकाळी client-सोबत meeting schedule करायची आहे. उद्या सकाळी. 7:30-ला योगाला जायचे आहे. नंतर मैत्रिणीसोबत दुपारी Chand Bibi-ला जाणार आहे आणि तिथून घेऊन मला काही parcel आणायचे आहे.',
    { multi: true, language: 'mr-IN' },
  );
  assert.equal(fragmentedDictation.candidates.length, 4);
  assert.equal(fragmentedDictation.candidates[1].deadline.value, at('2026-10-08', '07:30'));
  assert.equal(fragmentedDictation.candidates[1].actionItem.value, 'योगाला जायचे आहे');
  assert.match(fragmentedDictation.candidates[2].actionItem.value, /Chand Bibi-ला जाणार आहे/);
  assert.match(fragmentedDictation.candidates[3].actionItem.value, /parcel आणायचे आहे/);
  // small talk in Hindi / Marathi is discarded
  const talk = await run('उद्या बैठक ठेव. धन्यवाद', { multi: true });
  assert.equal(talk.candidates.length, 1);
  assert.equal(talk.discardedText, 'धन्यवाद');
});

test('10. the language param does not gate Indic handling', async () => {
  for (const language of ['en-IN', 'hi-IN', 'mr-IN', 'auto', 'xx-YY', undefined]) {
    const d = await dl('कल सुबह दस बजे मीटिंग रखना', { language });
    assert.equal(d.value, at('2026-10-08', '10:00'), String(language));
  }
  const p = await provider.polishTask({ title: 'तातडीने उद्या सकाळी दहा वाजता क्लाइंटला फोन करा', language: 'en-IN', timezone: TZ, referenceTime: REF });
  assert.equal(p.title, 'क्लाइंटला फोन करा');
  assert.equal(p.dueAt, at('2026-10-08', '10:00'));
  assert.equal(p.dueAtPhrase, 'उद्या सकाळी दहा वाजता');
  assert.equal(p.priority, 'high');
  const p2 = await provider.polishTask({ title: 'रिपोर्ट पाठव', description: 'शुक्रवारपर्यंत हवा', timezone: TZ, referenceTime: REF });
  assert.equal(p2.dueAt, at('2026-10-09'));
  assert.equal(p2.title, 'रिपोर्ट पाठव');
});

test('resolveDeadline is usable directly (Gemini validation path) and keeps its shape', () => {
  const ref = new Date(REF);
  const d = resolveDeadline('उद्या सकाळी दहा वाजता', ref, TZ, 'mr-IN');
  assert.equal(d.value, at('2026-10-08', '10:00'));
  assert.equal(d.ambiguous, false);
  assert.equal(typeof d.confidence, 'number');
  assert.equal(typeof d.phrase, 'string');
  assert.deepEqual(resolveDeadline('', ref, TZ, 'hi-IN'), { confidence: 0, ambiguous: false });
});

test('negative cases: no date, garbage, empty, names with number words', async () => {
  for (const text of ['रिपोर्ट पाठव', 'क्लाइंट को फोन करना', 'xyz abc !!!', '???', 'सातारा येथे बैठक', 'पाचपुते सरांना फोन करा', 'सात्विकला भेटायचं', 'दहा लोकांना बोलवा',
    'रमेश आणि सुरेश ला भेटा', 'नवनाथ दोनशेपाच यांना कॉल करा', 'कलम 420 चा अभ्यास करा', 'आजकल की खबरें', 'सकाळी जेवण', 'रात्र', 'दो']) {
    const { candidates } = await run(text);
    for (const c of candidates) {
      assert.equal(c.deadline.value, undefined, text);
      assert.equal(c.deadline.confidence, 0, text);
    }
  }
  // empty / whitespace never throws and yields no candidate
  assert.equal((await run('')).candidates.length, 0);
  assert.equal((await run('   ')).candidates.length, 0);
  assert.equal((await run('।')).candidates.length, 0);
  assert.deepEqual((await expenses('')), []);
  assert.deepEqual((await expenses('सातारा येथे बैठक')), []);
  // a number inside a name is not a time or an amount
  assert.equal(parseAmount('पाचपुते सरांना फोन करा'), null);
  assert.equal(evalNumber(norm('सातारा').s).value, 0);
  // Devanagari text without any date keeps its title untouched
  const c = await one('रमेशला पाच हजार रुपये द्यायचे आहेत');
  assert.equal(c.actionItem.value, 'रमेशला पाच हजार रुपये द्यायचे आहेत');
  assert.equal(c.deadline.confidence, 0);
});

test('English behaviour is untouched', async () => {
  const c = await one('Send the report by Friday, urgent');
  assert.equal(c.deadline.value, at('2026-10-09'));
  assert.equal(c.priority.confidence, 0.92);
  assert.equal(c.actionItem.value, 'Send the report');
  assert.equal(hasIndic('Send the report tomorrow'), false);
  const n = await dl('Call the client next Tuesday');
  assert.equal(n.ambiguous, true);
  assert.equal(n.confidence, 0.55);
  assert.equal(parseAmount('₹1,20,000 laptop').amount, 120000);
  assert.equal(parseAmount('spent 450 on a taxi').amount, 450);
  assert.equal((await dl('Book the venue tomorrow morning')).value, at('2026-10-08', '09:00'));
});

test('7c. a leading Hindi/Marathi subject pronoun is not kept in the expense description', async () => {
  const [a] = await expenses('मैंने पेट्रोल में 1200 रुपये खर्च किए');
  assert.equal(a.amount.value, 1200);
  assert.equal(a.category.value, 'fuel');
  assert.equal(a.description.value, 'पेट्रोल');
  const [b] = await expenses('मी चहावर ५० रुपये खर्च केले', { language: 'mr-IN' });
  assert.equal(b.amount.value, 50);
  assert.ok(!b.description.value.startsWith('मी'), b.description.value);
});
