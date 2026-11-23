// Metrics for the multilingual voice evaluation. Pure functions, no I/O.
//
// Transcription (speech-to-text) and task extraction are scored SEPARATELY on purpose: the extraction stage is also run on
// the *reference* transcript, so a transcription error never hides an extraction error (and vice versa).
//
// Normalisation decisions (documented because they change the numbers):
//  * Unicode NFC; zero-width joiners removed; Devanagari digits → ASCII digits.
//  * Latin is lower-cased. Punctuation (including the danda "।") is ignored; ":00" after a clock hour is ignored
//    ("10:00" == "10") because the provider writes whole hours that way.
//  * Devanagari spelling variants that do not change the word are folded: nukta removed (ज़→ज, क़→क), chandrabindu → anusvara
//    (पाँच → पांच).
//  * Words are whitespace-delimited tokens after the above. CER is computed over Unicode code points with spaces removed.
//  * Numbers: only digit sequences are compared by default. Spoken number words ("पाच हजार") are NOT converted unless a
//    `numberNormalizer` is passed in, so the number metric is a lower bound for transcripts that spell numbers out.

const ZW = /[​-‍⁠﻿]/g;
const DEV_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

export function normalizeText(text, { foldDevanagari = true } = {}) {
  let t = String(text ?? '').normalize('NFC').replace(ZW, '');
  t = t.replace(/[०-९]/g, (d) => DEV_DIGITS[d]);
  t = t.toLowerCase();
  if (foldDevanagari) t = t.normalize('NFD').replace(/़/g, '').replace(/ँ/g, 'ं').normalize('NFC');
  t = t.replace(/(\d{1,2}):00\b/g, '$1');
  t = t.replace(/[^\p{L}\p{M}\p{N}\s:.,/-]/gu, ' '); // drop symbols/punctuation except number separators handled below
  t = t.replace(/(?<=\d)[,](?=\d{3}\b)/g, ''); // 5,000 → 5000
  t = t.replace(/[.,:;/-]+(?=\s|$)/g, ' ').replace(/(?<=\s|^)[.,:;/-]+/g, ' ');
  t = t.replace(/[।|?!"'()[\]{}]/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export const words = (text, opts) => {
  const n = normalizeText(text, opts);
  return n ? n.split(' ') : [];
};

/** Levenshtein distance over arrays (or strings). */
export function editDistance(a, b) {
  const n = a.length;
  const m = b.length;
  if (!n) return m;
  if (!m) return n;
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[m];
}

export function wer(reference, hypothesis) {
  const r = words(reference);
  const h = words(hypothesis);
  if (!r.length) return h.length ? 1 : 0;
  return editDistance(r, h) / r.length;
}

export function cer(reference, hypothesis) {
  const r = [...normalizeText(reference).replace(/\s+/g, '')];
  const h = [...normalizeText(hypothesis).replace(/\s+/g, '')];
  if (!r.length) return h.length ? 1 : 0;
  return editDistance(r, h) / r.length;
}

const isDev = (w) => /\p{Script=Devanagari}/u.test(w);
const isLat = (w) => /^[\p{Script=Latin}\d]+$/u.test(w) && /\p{Script=Latin}/u.test(w);

/**
 * Script preservation for mixed speech: of the reference words written in Latin (the English words), how many are still
 * Latin in the hypothesis; of the reference Devanagari words, how many are still Devanagari (not romanised).
 * Returns fractions or null when the reference has no such words.
 */
export function scriptPreservation(reference, hypothesis) {
  const refW = words(reference);
  const hyp = words(hypothesis);
  const hypLat = new Set(hyp.filter(isLat));
  const refLat = refW.filter(isLat);
  const latinKept = refLat.length ? refLat.filter((w) => hypLat.has(w)).length / refLat.length : null;
  const refDev = refW.filter(isDev);
  const hypDevCount = hyp.filter(isDev).length;
  const hypLatCount = hyp.filter(isLat).length;
  // Devanagari preserved: the hypothesis must not have collapsed into Latin letters (romanised Hindi/Marathi).
  const devanagariKept = refDev.length ? Math.min(1, hypDevCount / refDev.length) * (hypLatCount > hypDevCount * 3 && refDev.length > refLat.length ? 0 : 1) : null;
  return { latinKept, devanagariKept };
}

/** Digit sequences (after normalisation). Optional `numberNormalizer(text) → text` can turn number words into digits first. */
export function numbersIn(text, numberNormalizer) {
  const t = normalizeText(numberNormalizer ? numberNormalizer(text) : text);
  return (t.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

export function numberRecognition(reference, hypothesis, numberNormalizer) {
  const r = numbersIn(reference, numberNormalizer);
  if (!r.length) return null;
  const h = numbersIn(hypothesis, numberNormalizer);
  const pool = [...h];
  let hit = 0;
  for (const n of r) {
    const i = pool.indexOf(n);
    if (i >= 0) { hit++; pool.splice(i, 1); }
  }
  return hit / r.length;
}

/** Fraction of the expected names found in the hypothesis (normalised substring match). */
export function nameRecognition(names, hypothesis) {
  if (!names?.length) return null;
  const h = normalizeText(hypothesis);
  return names.filter((n) => h.includes(normalizeText(n))).length / names.length;
}

// Day / part-of-day / clock words whose survival in the transcript matters for deadline extraction.
const DATE_WORDS = [
  'आज', 'उद्या', 'काल', 'परवा', 'कल', 'परसों', 'सकाळी', 'दुपारी', 'संध्याकाळी', 'रात्री', 'सुबह', 'दोपहर', 'शाम', 'रात', 'वाजता', 'बजे', 'सोमवार', 'सोमवारी',
  'मंगळवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार', 'रविवार', 'today', 'tomorrow', 'yesterday', 'morning', 'afternoon', 'evening', 'tonight',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'am', 'pm', 'week', 'next',
].map((w) => normalizeText(w));

export function datePhrasePreservation(reference, hypothesis) {
  const r = words(reference).filter((w) => DATE_WORDS.includes(w));
  if (!r.length) return null;
  const hyp = new Set(words(hypothesis));
  return r.filter((w) => hyp.has(w)).length / r.length;
}

export const EXPECTED_LANGUAGE = { marathi: 'mr-IN', hindi: 'hi-IN', english: 'en-IN', 'marathi-english': 'mr-IN', 'hindi-english': 'hi-IN' };

/** correct | wrong | uncertain (the model/service declined to decide). Uncertain is reported separately, never as correct. */
export function languageIdOutcome(category, response) {
  const expected = EXPECTED_LANGUAGE[category];
  if (!expected) return null;
  if (!response?.detectedLanguage) return 'uncertain';
  return response.detectedLanguage === expected ? 'correct' : 'wrong';
}

// --------------------------------------------------------------------------------------------------------- extraction
const pad = (n) => String(n).padStart(2, '0');

/** ISO instant → { date:'YYYY-MM-DD', time:'HH:MM' } in `tz`. */
export function localParts(iso, tz = 'Asia/Kolkata') {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${pad(+p.hour)}:${p.minute}` };
}

const containsAll = (text, keywords) => keywords.every((k) => normalizeText(text).includes(normalizeText(k)));

/**
 * Score one extraction against the expectation. Returns { fields:{title,date,time,amount,priority}, applicable:{…}, complete, notes }.
 * Each field is true/false/null (null = not applicable for this item, reported in the summary, never silently dropped).
 *  expected: { kind:'task'|'expense', titleKeywords?, date?, time?, amount?, priority?, ambiguous?, noDeadline? }
 */
export function scoreExtraction(expected, response, { tz = 'Asia/Kolkata' } = {}) {
  const e = expected ?? {};
  const kind = e.kind ?? 'task';
  const cand = response?.candidates?.[0];
  const exp = response?.expenses?.[0];
  const out = { title: null, date: null, time: null, amount: null, priority: null };
  const notes = [];

  if (!cand && !exp && e.noDeadline) return { fields: { title: null, date: true, time: null, amount: null, priority: null }, complete: true, notes: ['nothing extracted: no deadline was invented'] };
  if (!cand && !exp) return { fields: { title: e.titleKeywords ? false : null, date: e.date ? false : null, time: e.time ? false : null, amount: e.amount != null ? false : null, priority: e.priority ? false : null }, complete: false, notes: ['nothing extracted'] };

  const titleText = kind === 'expense' ? (exp?.description?.value ?? '') : `${cand?.actionItem?.value ?? ''} ${cand?.description ?? ''}`;
  // Proxy for "semantic correctness": every expected keyword is present, in the user's own script (no translation).
  if (e.titleKeywords?.length) out.title = containsAll(titleText, e.titleKeywords);

  if (kind === 'expense') {
    if (e.date) out.date = exp?.spentOn?.value === e.date;
    if (e.amount != null) out.amount = exp?.amount?.value === e.amount;
  } else {
    const due = localParts(cand?.deadline?.value, tz);
    if (e.noDeadline) out.date = !cand?.deadline?.value;
    else if (e.ambiguous) {
      const alts = (cand?.deadline?.alternatives ?? []).map((a) => localParts(a.value, tz)?.date);
      // Never a wrong deadline: either flag it as ambiguous while offering the expected date (ideal), or leave the deadline empty (safe).
      const flagged = !!cand?.deadline?.ambiguous && (alts.includes(e.date) || due?.date === e.date);
      const empty = !cand?.deadline?.value;
      out.date = flagged || empty;
      notes.push(flagged ? 'ambiguous: flagged with the expected date offered (ideal)' : empty ? 'ambiguous: deadline left empty (safe, not ideal)' : 'ambiguous: a deadline was assigned without flagging it');
    } else if (e.date) out.date = due?.date === e.date;
    if (e.time) out.time = due?.time === e.time;
    if (e.amount != null) {
      const digits = String(e.amount);
      out.amount = (response?.expenses ?? []).some((x) => x.amount?.value === e.amount) || normalizeText(`${cand?.actionItem?.value ?? ''} ${cand?.description ?? ''}`).replace(/(?<=\d)[ ,](?=\d{3}\b)/g, '').includes(digits);
    }
    if (e.priority) out.priority = cand?.priority?.value === e.priority;
  }
  const applicable = Object.entries(out).filter(([, v]) => v !== null);
  return { fields: out, complete: applicable.length > 0 && applicable.every(([, v]) => v === true), notes };
}

export function mean(values) {
  const v = values.filter((x) => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
