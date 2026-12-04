import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as M from '../eval/speech/src/metrics.js';
import { loadManifest, validateManifest } from '../eval/speech/src/manifest.js';
import { buildReport } from '../eval/speech/src/run.js';

test('normalisation: digits, danda, nukta, chandrabindu, ":00", thousands separators', () => {
  assert.equal(M.normalizeText('उद्या सकाळी १०:०० वाजता बैठक ठेव.'), 'उद्या सकाळी 10 वाजता बैठक ठेव');
  assert.equal(M.normalizeText('कल सुबह 10:00 बजे।'), 'कल सुबह 10 बजे');
  assert.equal(M.normalizeText('Pay ₹5,000 to Ramesh!'), 'pay 5000 to ramesh');
  assert.equal(M.normalizeText('ज़रूर पाँच'), M.normalizeText('जरूर पांच'));
  assert.equal(M.normalizeText('Meeting at 10:30 AM'), 'meeting at 10:30 am');
});

test('WER / CER: identical = 0, one substitution, empty reference, Devanagari tokens', () => {
  assert.equal(M.wer('उद्या बैठक ठेव', 'उद्या बैठक ठेव.'), 0);
  assert.equal(M.wer('a b c d', 'a b x d'), 0.25);
  assert.equal(M.wer('', ''), 0);
  assert.equal(M.wer('', 'extra'), 1);
  assert.equal(M.wer('one two', ''), 1);
  assert.ok(M.cer('कल सुबह दस बजे', 'कल सुबह दस बजे') === 0);
  assert.ok(M.cer('abcd', 'abxd') === 0.25);
});

test('script preservation: transliterating English words or romanising Devanagari is detected', () => {
  const ref = 'उद्या morning 10 वाजता client meeting ठेव';
  assert.deepEqual(M.scriptPreservation(ref, 'उद्या morning 10:00 वाजता client meeting ठेव'), { latinKept: 1, devanagariKept: 1 });
  assert.equal(M.scriptPreservation(ref, 'उद्या मॉर्निंग 10 वाजता क्लायंट मीटिंग ठेव').latinKept, 0);
  assert.equal(M.scriptPreservation('कल सुबह दस बजे मीटिंग रखना', 'Kal subah das baje meeting rakhna').devanagariKept, 0);
  assert.equal(M.scriptPreservation('only english words here', 'only english words here').devanagariKept, null);
});

test('number / name / date-phrase recognition', () => {
  assert.equal(M.numberRecognition('5000 रुपये', '₹5,000'), 1);
  assert.equal(M.numberRecognition('5000 और 300', '5000'), 0.5);
  assert.equal(M.numberRecognition('कोई संख्या नहीं', 'x'), null);
  assert.equal(M.nameRecognition(['सुनील', 'Priya'], 'priya ला सुनील'), 1);
  assert.equal(M.nameRecognition(['सुनील', 'Priya'], 'priya'), 0.5);
  assert.equal(M.nameRecognition(undefined, 'x'), null);
  assert.equal(M.datePhrasePreservation('उद्या सकाळी दहा वाजता', 'उद्या सकाळी 10 वाजता'), 1);
  assert.equal(M.datePhrasePreservation('उद्या सकाळी दहा वाजता', 'सकाळी 10'), 1 / 3);
});

test('language ID: correct / wrong / uncertain are distinct outcomes', () => {
  assert.equal(M.languageIdOutcome('marathi', { detectedLanguage: 'mr-IN' }), 'correct');
  assert.equal(M.languageIdOutcome('marathi-english', { detectedLanguage: 'mr-IN' }), 'correct');
  assert.equal(M.languageIdOutcome('hindi', { detectedLanguage: 'mr-IN' }), 'wrong');
  assert.equal(M.languageIdOutcome('hindi', { languageUncertain: true }), 'uncertain');
});

const cand = (over = {}) => ({ candidates: [{ actionItem: { value: 'Client meeting' }, deadline: { value: '2026-11-19T04:30:00.000Z' }, priority: { value: 'medium' }, ...over }], expenses: [] });

test('extraction scoring: date/time in the user timezone, priority, title keywords, amounts', () => {
  const ok = M.scoreExtraction({ titleKeywords: ['client', 'meeting'], date: '2026-11-19', time: '10:00', priority: 'medium' }, cand());
  assert.deepEqual(ok.fields, { title: true, date: true, time: true, amount: null, priority: true });
  assert.equal(ok.complete, true);
  const wrong = M.scoreExtraction({ titleKeywords: ['client'], date: '2026-11-20', time: '10:00' }, cand());
  assert.equal(wrong.fields.date, false);
  assert.equal(wrong.complete, false);
  const amt = M.scoreExtraction({ amount: 5000 }, cand({ actionItem: { value: 'Pay Ramesh 5000 rupees' } }));
  assert.equal(amt.fields.amount, true);
  const exp = M.scoreExtraction({ kind: 'expense', amount: 400, date: '2026-11-17' }, { candidates: [], expenses: [{ amount: { value: 400 }, spentOn: { value: '2026-11-17' }, description: { value: 'Taxi' } }] });
  assert.equal(exp.complete, true);
});

test('extraction scoring: nothing extracted is a failure, except when no deadline was the right answer; ambiguity needs a safe answer', () => {
  assert.equal(M.scoreExtraction({ titleKeywords: ['x'], date: '2026-11-19' }, { candidates: [], expenses: [] }).complete, false);
  assert.equal(M.scoreExtraction({ noDeadline: true }, { candidates: [], expenses: [] }).complete, true);
  assert.equal(M.scoreExtraction({ noDeadline: true }, cand()).fields.date, false, 'a deadline was invented');
  const ambFlagged = M.scoreExtraction({ ambiguous: true, date: '2026-11-19' }, cand({ deadline: { value: '2026-11-19T04:30:00.000Z', ambiguous: true, alternatives: [{ value: '2026-11-17T04:30:00.000Z' }] } }));
  assert.equal(ambFlagged.fields.date, true);
  assert.ok(ambFlagged.notes.some((n) => n.includes('(ideal)')));
  const ambEmpty = M.scoreExtraction({ ambiguous: true, date: '2026-11-19' }, cand({ deadline: {} }));
  assert.equal(ambEmpty.fields.date, true);
  const ambGuess = M.scoreExtraction({ ambiguous: true, date: '2026-11-19' }, cand({ deadline: { value: '2026-11-17T04:30:00.000Z', ambiguous: false } }));
  assert.equal(ambGuess.fields.date, false, 'a deadline assigned without flagging is not safe');
});

function tmpDataset(items, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evalds-'));
  fs.writeFileSync(path.join(dir, 'manifest.jsonl'), items.map((i) => JSON.stringify(i)).join('\n'));
  for (const [name, buf] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), buf); }
  return dir;
}
const base = { id: 'MR-0001', category: 'marathi', provenance: 'author-written', referenceTranscript: 'उद्या बैठक ठेव', referenceTime: '2026-11-18T05:30:00Z', expected: { kind: 'task', date: '2026-11-19' } };

test('manifest validation: real-human items need consent, speaker id, conditions and an existing audio file', () => {
  const bad = { ...base, id: 'MR-0002', provenance: 'real-human', audio: 'audio/missing.wav' };
  const dir = tmpDataset([base, bad, { ...base, id: 'MR-0001' }, { ...base, id: 'X', category: 'klingon', expected: { date: '19/11/2026' } }]);
  const v = validateManifest(loadManifest(dir));
  const text = v.errors.join('\n');
  assert.match(text, /duplicate id/);
  assert.match(text, /speakerId/);
  assert.match(text, /consent:true/);
  assert.match(text, /conditions/);
  assert.match(text, /audio file not found/);
  assert.match(text, /category must be one of/);
  assert.match(text, /expected.date must be YYYY-MM-DD/);
  const good = tmpDataset([{ ...base, id: 'MR-0003', provenance: 'real-human', audio: 'audio/a.wav', speakerId: 'S017', consent: true, conditions: { environment: 'quiet', speed: 'normal' } }], { 'audio/a.wav': Buffer.from('x') });
  assert.deepEqual(validateManifest(loadManifest(good)).errors, []);
});

test('report: refuses to claim real-world accuracy without enough real recordings, and never hides failures', () => {
  const items = [{ ...base }, { ...base, id: 'MR-0009', expected: { kind: 'task', date: '2026-11-19', titleKeywords: ['बैठक'] } }];
  const dir = tmpDataset(items);
  const m = loadManifest(dir);
  const ext = [
    { id: 'MR-0001', source: 'reference', ok: true, provider: 'gemini', response: cand({ deadline: { value: '2026-11-19T04:30:00.000Z' } }) },
    { id: 'MR-0009', source: 'reference', ok: false, message: 'Gemini timed out' },
  ];
  const r = buildReport(m, validateManifest(m), [], ext);
  assert.match(r.markdown, /REAL-WORLD ACCURACY IS NOT ESTABLISHED/);
  assert.equal(r.data.extraction.reference.all.items, 2);
  assert.equal(r.data.extraction.reference.all.completeTasks, 1);
  assert.equal(r.data.extraction.reference.all.errors, 1, 'a failed call counts as an error and as incorrect');
  assert.ok(r.data.failures.some((f) => f.id === 'MR-0009'));
  assert.equal(r.data.failures.filter((f) => f.id === 'MR-0009').length, 1, 'listed once');
});
