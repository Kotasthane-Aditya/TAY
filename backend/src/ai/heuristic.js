// Heuristic AI provider: deterministic rules + chrono-node.
// Port of web/src/api/mock/nlp.ts (the client's mock extractor), producing the contract
// ExtractResponse (docs/04-API-SERVICE-CONTRACTS.md §10). The service adds extractionId/latencyMs.
//
// Timezone handling: relative dates resolve against `referenceTime` in the caller's IANA
// `timezone` (chrono gets the zone's UTC offset at referenceTime; "18:00", "10:00",
// end-of-month etc. are computed on the local wall clock and converted back with DST
// awareness). Limitation: chrono itself applies a single fixed offset (the one in effect at
// referenceTime), so a phrase like "in 3 weeks at 9am" that crosses a DST change may be off
// by the DST delta for explicit-time results. Day-only phrases are unaffected.
import crypto from 'node:crypto';
import * as chrono from 'chrono-node';
import {
  fromWall, isValidTimezone, toWall, tzOffsetMinutes, wallAddDays, wallAt, wallDateString, wallEndOfMonth, wallNextWeekday, wallOf, wallYmd,
} from '../lib/timezone.js';
import { celebrationsFrom } from './celebration.js';
import {
  INDIC_CATEGORY_KEYWORDS, INDIC_EXPENSE_NOISE, INDIC_FILLER, INDIC_PAYMENT_METHODS, INDIC_SMALL_TALK, INDIC_SPLIT,
  digitsToAscii, hasIndic, indicExpenseCategory, indicExpenseCue, indicPriority, indicSpentOn, isFutureObligation,
  parseIndicAmount, removePhrases, resolveIndicDeadline,
} from './indic.js';

export const HEURISTIC_MODEL_VERSION = 'heuristic-2026.10';
export const HEURISTIC_PROMPT_VERSION = 'extract-v4';

const FILLERS = [
  /^(um+|uh+|so|okay|ok|well|hey|hi|right|alright|and|also|then|next)[,\s]+/i,
  /^(i think |i guess |basically |actually )/i,
  /^(can you |could you |please |pls |kindly )/i,
  INDIC_FILLER, // Hindi / Marathi fillers ("अरे", "तर", "कृपया" ...)
  /^(remind me to |remember to |don't forget to |dont forget to |i need to |i have to |i must |i should |we need to |we have to |need to |have to |make sure to |make sure i |add a task to |create a task to |task to |todo:? )/i,
];

const SPLITTERS = new RegExp(`(?:\\.\\s+|;\\s+|\\n+|\\s+(?:and then|also|after that|next task is|another thing is|one more thing)\\s+|${INDIC_SPLIT})`, 'i');

const FOLLOW_UP_CUES = [
  { re: /waiting (?:on|for) ([\w\s]+?)(?:'s)? approval/i, note: (m) => `Follow up on approval from ${m}`, urgency: 'high', days: 2 },
  { re: /pending (?:from|with) (?:the )?([\w\s]+?)(?:[,.]|$)/i, note: (m) => `Chase ${m.trim()} for pending item`, urgency: 'medium', days: 2 },
  { re: /(?:waiting|awaiting) (?:on|for) (?:the )?([\w\s]+?)(?:[,.]|$)/i, note: (m) => `Follow up: waiting on ${m.trim()}`, urgency: 'medium', days: 2 },
  { re: /follow(?:\s|-)?up with (?:the )?([\w\s]+?)(?:[,.]|$| by| on| next| tomorrow)/i, note: (m) => `Follow up with ${m.trim()}`, urgency: 'medium', days: 1 },
  { re: /(?:check|confirm) with (?:the )?([\w\s]+?)(?:[,.]|$| by| on| if| whether)/i, note: (m) => `Confirm with ${m.trim()}`, urgency: 'medium', days: 1 },
  { re: /(?:get|hear) back (?:from )?(?:the )?([\w\s]+)?/i, note: (m) => `Expect response${m ? ` from ${m.trim()}` : ''}`, urgency: 'low', days: 3 },
  { re: /(?:needs?|requires?|subject to) (?:\w+ )?(approval|sign-?off)/i, note: (m) => `Follow up on ${m}`, urgency: 'high', days: 2 },
];

const PRIORITY_CUES = [
  { re: /\b(urgent(?:ly)?|asap|immediately|critical|top priority|high priority|right away|emergency)\b/i, value: 'high', confidence: 0.92 },
  { re: /\b(important|soon|priority)\b/i, value: 'high', confidence: 0.7 },
  { re: /\b(whenever|no rush|low priority|someday|if (?:you|i) get time|eventually)\b/i, value: 'low', confidence: 0.85 },
];

const CATEGORY_KEYWORDS = {
  HR: ['hiring', 'interview', 'candidate', 'leave', 'payroll', 'onboarding', 'appraisal', 'policy', 'employee', 'recruit', 'offer letter'],
  FIN: ['invoice', 'payment', 'budget', 'expense', 'tax', 'gst', 'reimburse', 'finance', 'audit', 'accounts', 'quotation'],
  OPS: ['delivery', 'vendor', 'inventory', 'shipment', 'logistics', 'procure', 'maintenance', 'operations', 'server', 'deploy'],
  SALES: ['client', 'proposal', 'lead', 'demo', 'pitch', 'customer', 'deal', 'contract', 'meeting with'],
  PERS: ['groceries', 'doctor', 'gym', 'birthday', 'bill', 'rent', 'family', 'mom', 'dad', 'car service'],
};

for (const [key, words] of Object.entries(INDIC_CATEGORY_KEYWORDS)) CATEGORY_KEYWORDS[key].push(...words);

const TAG_KEYWORDS = ['report', 'meeting', 'call', 'email', 'review', 'presentation', 'invoice', 'approval', 'client', 'deadline', 'design', 'budget', 'hiring', 'proposal', 'follow-up'];

const SMALL_TALK = /^(thanks|thank you|that's it|that is all|ok(ay)?|bye|hello|hi there)\b/i;
const isSmallTalk = (part) => SMALL_TALK.test(part) || INDIC_SMALL_TALK.test(part);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const uid = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function clean(text) {
  let t = text.trim().replace(/\s+/g, ' ');
  for (let i = 0; i < 4; i++) for (const re of FILLERS) t = t.replace(re, '');
  return t.trim();
}

/** Day-first parsing for en-IN/en-GB/etc.; month-first only for en-US. */
function parserFor(language) {
  return /^en-us$/i.test(language ?? '') ? chrono.casual : chrono.en.GB;
}

/**
 * Resolves the first deadline phrase in `text`.
 * Returns the contract deadline object plus a non-contract `strip` (the exact matched text, removed from the title).
 */
export function resolveDeadline(text, ref, tz, language) {
  const english = (t) => resolveEnglishDeadline(t, ref, tz, language);
  if (hasIndic(text)) {
    // Hindi / Marathi / mixed text: Indic words are resolved here, leftover English words by the English path.
    const indic = resolveIndicDeadline(text, ref, tz, english);
    if (indic) return indic;
    // Nothing Indic to resolve: the English path on a digit-normalised copy (same length, so `strip` maps back).
    const dn = digitsToAscii(text);
    const r = english(dn);
    if (r.strip) r.strip = text.slice(dn.indexOf(r.strip), dn.indexOf(r.strip) + r.strip.length);
    return r;
  }
  return english(text);
}

function resolveEnglishDeadline(text, ref, tz, language) {
  const wallRef = toWall(ref, tz);
  const iso = (wall) => fromWall(wall, tz).toISOString();

  // Phrases chrono does not cover well.
  let m = text.match(/\bend of (?:the )?month\b/i);
  if (m) return { value: iso(wallAt(wallEndOfMonth(wallRef), 18)), phrase: 'end of month', confidence: 0.82, ambiguous: false, strip: m[0] };
  m = text.match(/\b(?:end of (?:the )?week|this week)\b/i);
  if (m) return { value: iso(wallAt(wallNextWeekday(wallRef, 5), 18)), phrase: 'end of week', confidence: 0.78, ambiguous: false, strip: m[0] };
  m = text.match(/\b(?:eod|end of (?:the )?day)\b/i);
  if (m) return { value: iso(wallAt(wallRef, 18)), phrase: 'end of day', confidence: 0.88, ambiguous: false, strip: m[0] };

  const results = parserFor(language).parse(text, { instant: ref, timezone: tzOffsetMinutes(tz, ref) }, { forwardDate: true });
  if (!results.length) return { confidence: 0, ambiguous: false };
  const r = results[0];
  const hasTime = r.start.isCertain('hour');
  // Components are already in the caller's local time (chrono applied the reference offset).
  const day = wallOf(r.start.get('year'), r.start.get('month'), r.start.get('day'));
  let wall;
  if (hasTime) {
    wall = toWall(r.start.date(), tz);
  } else if (/\bmorning\b/i.test(r.text)) {
    wall = wallAt(day, 9); // contract: "morning" → 09:00
  } else if (/\bafternoon\b/i.test(r.text)) {
    wall = wallAt(day, 14);
  } else {
    wall = wallAt(day, 18); // day-only phrases default to 18:00 local
  }

  const phrase = r.text.replace(/[\s,.;]+$/, '');
  const weekdayOnly = /^(?:by |on |this |next )?(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/i.test(phrase.trim());
  const isNext = /\bnext (mon|tue|wed|thu|fri|sat|sun)/i.test(phrase);
  if (isNext) {
    // "next Friday" is genuinely ambiguous: this coming Friday or the one after.
    const earlier = wallAddDays(wall, -7);
    const alt = fromWall(earlier, tz) > ref ? earlier : wallAddDays(wall, 7);
    const [a, b] = [wall, alt].sort((x, y) => x - y);
    return {
      value: iso(wall),
      phrase,
      confidence: 0.55,
      ambiguous: true,
      alternatives: [
        { label: `This coming (${wallDateString(a)})`, value: iso(a) },
        { label: `The week after (${wallDateString(b)})`, value: iso(b) },
      ],
      strip: r.text,
    };
  }
  const certain = r.start.isCertain('day') && r.start.isCertain('month');
  return {
    value: iso(wall),
    phrase,
    confidence: certain ? 0.95 : weekdayOnly ? 0.84 : hasTime ? 0.86 : 0.74,
    ambiguous: false,
    strip: r.text,
  };
}

function detectPriority(text, deadline, ref) {
  const indic = indicPriority(text);
  if (indic) return { value: indic.value, confidence: indic.confidence };
  for (const c of PRIORITY_CUES) if (c.re.test(text)) return { value: c.value, confidence: c.confidence };
  if (deadline && ref) {
    const hours = (new Date(deadline).getTime() - ref.getTime()) / 36e5;
    if (hours < 30) return { value: 'high', confidence: 0.6 };
    if (hours < 24 * 5) return { value: 'medium', confidence: 0.55 };
  }
  return { value: 'medium', confidence: 0.4 };
}

function detectCategory(text, categories) {
  const lower = text.toLowerCase();
  // Direct mention of a category name or prefix wins.
  for (const c of categories) {
    if ((c.name && lower.includes(c.name.toLowerCase())) || (c.prefix && new RegExp(`\\b${escapeRe(c.prefix.toLowerCase())}\\b`).test(lower))) {
      return { categoryId: c.id, label: c.name, confidence: 0.9 };
    }
  }
  let best = null;
  for (const [key, words] of Object.entries(CATEGORY_KEYWORDS)) {
    const hits = words.filter((w) => lower.includes(w)).length;
    if (hits && (!best || hits > best.hits)) best = { key, hits };
  }
  if (!best) return { confidence: 0 };
  const match = categories.find((c) => (c.prefix ?? '').toUpperCase() === best.key || (c.name ?? '').toUpperCase().startsWith(best.key));
  const out = { label: match?.name ?? best.key, confidence: Math.min(0.5 + best.hits * 0.15, 0.85) };
  if (match) out.categoryId = match.id;
  return out;
}

function detectFollowUp(text, ref, tz, deadline) {
  for (const cue of FOLLOW_UP_CUES) {
    const m = text.match(cue.re);
    if (m) {
      // 10:00 local, N days out.
      let due = fromWall(wallAddDays(wallAt(toWall(ref, tz), 10), cue.days), tz);
      // Never schedule the follow-up after the deadline; aim for halfway.
      if (deadline) {
        const dl = new Date(deadline);
        if (due >= dl) due = new Date(ref.getTime() + (dl.getTime() - ref.getTime()) / 2);
      }
      return { required: true, cue: m[0], note: cue.note((m[1] ?? '').trim()), dueAt: due.toISOString(), urgency: cue.urgency, confidence: 0.8 };
    }
  }
  return { required: false, confidence: 0.7 };
}

const FRAGMENT_START = /^(?:for|on|about|with|from|to|of|and|the|that|which)\b/i;

/** "waiting on legal approval for X" is itself the task: phrase it as an action instead of dropping it. */
function actionFromWaiting(t) {
  return t
    .replace(/^(?:we(?:'re| are)\s+|i(?:'m| am)\s+)?(?:still\s+)?(?:waiting|awaiting)\s+(?:on|for)\s+/i, 'Get ')
    .replace(/^(?:it(?:'s| is)\s+)?pending\s+(?:from|with)\s+/i, 'Chase ');
}

function extractAction(sentence, deadlineText, followCue, extraStrips = []) {
  let t = clean(sentence);
  // Hindi / Marathi: `deadlineText` is a list of phrases (original script), urgency cues are removed too.
  if (Array.isArray(deadlineText) || extraStrips.length) t = removePhrases(t, [...(Array.isArray(deadlineText) ? deadlineText : []), ...extraStrips]);
  if (deadlineText && !Array.isArray(deadlineText)) t = t.replace(new RegExp(`\\s*(?:by|on|before|until|due)?\\s*${escapeRe(deadlineText)}`, 'i'), '');
  if (followCue) {
    const withoutCue = t.replace(followCue, '').trim();
    // Removing the cue must not leave a fragment like "For the vendor contract".
    t = withoutCue.split(/\s+/).length < 3 || FRAGMENT_START.test(withoutCue) ? actionFromWaiting(t) : withoutCue;
  }
  t = t
    .replace(/\b(it'?s |it is )?(urgent|asap|very important|high priority|low priority|no rush)\b/gi, '')
    .replace(/[\s,]+$/, '')
    .replace(/[\s,]+(?:by|on|before|because|since|as|we are|we're|i'm|it's|it is)\s*$/i, '')
    .replace(/[\s,.;।-]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const words = t.split(' ').length;
  const confidence = words >= 2 ? Math.min(0.6 + words * 0.04, 0.94) : 0.45;
  return { value: capitalise(t || clean(sentence)), confidence: Math.round(confidence * 100) / 100 };
}

export class HeuristicAiProvider {
  constructor() {
    this.name = 'heuristic';
    this.modelVersion = HEURISTIC_MODEL_VERSION;
    this.promptVersion = HEURISTIC_PROMPT_VERSION;
  }

  describe() {
    return { provider: 'heuristic', model: this.modelVersion, keyConfigured: false };
  }

  /**
   * @param {{ text: string, language?: string, timezone?: string, referenceTime?: string, multi?: boolean,
   *           categories?: { id: string, name: string, prefix: string }[] }} input
   * @returns ExtractResponse without extractionId/latencyMs
   */
  async extract({ text, language = 'en-IN', timezone = 'UTC', referenceTime, multi = false, categories = [], currency = 'INR' }) {
    const ref = referenceTime && !Number.isNaN(Date.parse(referenceTime)) ? new Date(referenceTime) : new Date();
    const tz = isValidTimezone(timezone) ? timezone : 'UTC';
    const parts = (multi ? String(text).split(SPLITTERS) : [String(text)]).map((s) => s?.trim()).filter((s) => !!s && s.length > 3);

    const candidates = [];
    const expenses = [];
    const celebrations = [];
    const discarded = [];
    const celebrationCtx = celebrationContext(ref, tz, language);
    for (const part of parts) {
      // Pure chit-chat ("thanks", "that's it") is discarded instead of becoming a task.
      if (isSmallTalk(part)) {
        discarded.push(part);
        continue;
      }
      // "Aditya's birthday is on 31 dec" / "remind me on 31 dec to wish Aditya" is a saved date, not a task.
      const found = celebrationsFrom(part, celebrationCtx);
      if (found.length) {
        celebrations.push(...found);
        continue;
      }
      // "Spent 450 on a taxi" is an expense, not a task.
      // (Hindi / Marathi: "... द्यायचे आहेत" is something still to do, so it stays a task even with ₹ or an amount.)
      const indic = hasIndic(part);
      if ((EXPENSE_CUE.test(part) || (indic && indicExpenseCue(part))) && !(indic && isFutureObligation(part))) {
        const expense = expenseFrom(part, { ref, tz, language, currency });
        if (expense) {
          expenses.push(expense);
          continue;
        }
      }
      const { strip, ...deadline } = resolveDeadline(part, ref, tz, language);
      const followUp = detectFollowUp(part, ref, tz, deadline.value);
      const action = extractAction(part, strip, followUp.required ? followUp.cue : undefined, indicPriority(part)?.strips ?? []);
      const priority = detectPriority(part, deadline.value, ref);
      const category = detectCategory(part, categories);
      const lower = part.toLowerCase();
      const tags = TAG_KEYWORDS.filter((k) => lower.includes(k.replace('-', ' ')) || lower.includes(k));
      if (followUp.required && !tags.includes('follow-up')) tags.push('follow-up');

      const candidate = {
        candidateId: uid('cand'),
        sourceText: part,
        actionItem: action,
        deadline,
        category,
        tags: { value: tags, confidence: tags.length ? 0.75 : 0.5 },
        priority,
        followUp,
      };
      if (part !== action.value) candidate.description = part;
      candidates.push(candidate);
    }

    // If no deadline was found but a follow-up exists, nudge a sensible window: follow-up + 48 h.
    for (const c of candidates) {
      if (!c.deadline.value && c.followUp.required && c.followUp.dueAt) {
        c.deadline = { value: new Date(new Date(c.followUp.dueAt).getTime() + 48 * 36e5).toISOString(), confidence: 0.35, ambiguous: false };
      }
    }

    const out = { provider: 'heuristic', modelVersion: this.modelVersion, promptVersion: this.promptVersion, candidates, expenses, celebrations };
    if (discarded.length) out.discardedText = discarded.join(' ');
    return out;
  }

  /**
   * "Improve with AI" on the task form: a clean title plus the detected deadline, priority, category,
   * tags and follow-up (same rules as extract).
   * @returns PolishTaskResponse without extractionId, plus provider/modelVersion/promptVersion
   */
  async polishTask({ title, description, language = 'en-IN', timezone = 'UTC', referenceTime, categories = [] }) {
    const ref = referenceTime && !Number.isNaN(Date.parse(referenceTime)) ? new Date(referenceTime) : new Date();
    const tz = isValidTimezone(timezone) ? timezone : 'UTC';
    const rawTitle = String(title ?? '').trim();
    const desc = String(description ?? '').trim();
    const all = desc ? `${rawTitle}. ${desc}` : rawTitle;

    // The deadline phrase is stripped from the title only when it came from the title.
    let { strip, ...deadline } = resolveDeadline(rawTitle, ref, tz, language);
    if (!deadline.value && desc) {
      ({ strip, ...deadline } = resolveDeadline(desc, ref, tz, language));
      strip = undefined;
    }
    const followUp = detectFollowUp(all, ref, tz, deadline.value);
    const cueInTitle = followUp.required && rawTitle.includes(followUp.cue) ? followUp.cue : undefined;
    const action = extractAction(rawTitle, deadline.value ? strip : undefined, cueInTitle, indicPriority(rawTitle)?.strips ?? []);
    const priority = detectPriority(all, deadline.value, ref);
    const category = detectCategory(all, categories);
    const lower = all.toLowerCase();
    const tags = TAG_KEYWORDS.filter((k) => lower.includes(k.replace('-', ' ')) || lower.includes(k));
    if (followUp.required && !tags.includes('follow-up')) tags.push('follow-up');

    const out = {
      provider: 'heuristic',
      modelVersion: this.modelVersion,
      promptVersion: 'polish-v1',
      title: capitalise(shortTitle(action.value.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[.!]+$/, '')) || shortTitle(rawTitle)),
      priority: priority.value,
      tags,
    };
    if (desc) out.description = desc;
    if (category.categoryId) out.categoryId = category.categoryId;
    if (deadline.value) {
      out.dueAt = deadline.value;
      if (deadline.phrase) out.dueAtPhrase = deadline.phrase;
    }
    if (followUp.required) out.followUp = { note: followUp.note, dueAt: followUp.dueAt, urgency: followUp.urgency };
    return out;
  }

  /**
   * "remind me on 31 dec to give birthday wish to aditya" → CelebrationCandidate[] (one per sentence, any language).
   * @returns { provider, modelVersion, promptVersion, celebrations }
   */
  async parseCelebration({ text, language = 'en-IN', timezone = 'UTC', referenceTime }) {
    const ref = referenceTime && !Number.isNaN(Date.parse(referenceTime)) ? new Date(referenceTime) : new Date();
    const tz = isValidTimezone(timezone) ? timezone : 'UTC';
    const ctx = celebrationContext(ref, tz, language);
    const parts = String(text ?? '')
      .split(new RegExp(`(?:\\.\\s+|;\\s+|\\n+|\\s+(?:and then|also|after that)\\s+|${INDIC_SPLIT})`, 'i'))
      .map((p) => p?.trim())
      .filter(Boolean);
    const celebrations = parts.flatMap((part) => celebrationsFrom(part, ctx));
    return { provider: 'heuristic', modelVersion: this.modelVersion, promptVersion: 'celebration-v1', celebrations };
  }

  /**
   * "I had an expense of 450 for a taxi yesterday" → ExpenseCandidate[] (one per sentence with an amount).
   * @returns { provider, modelVersion, promptVersion, expenses }
   */
  async parseExpense({ text, language = 'en-IN', timezone = 'UTC', referenceTime, currency = 'INR' }) {
    const ref = referenceTime && !Number.isNaN(Date.parse(referenceTime)) ? new Date(referenceTime) : new Date();
    const tz = isValidTimezone(timezone) ? timezone : 'UTC';
    const parts = String(text ?? '')
      .split(new RegExp(`(?:\\.\\s+|;\\s+|\\n+|\\s+(?:and then|also|after that|plus)\\s+|,?\\s+and\\s+(?=(?:i\\s+|we\\s+)?(?:also\\s+)?(?:spent|paid|bought|gave)\\b)|${INDIC_SPLIT})`, 'i'))
      .map((p) => p?.trim())
      .filter(Boolean);
    const expenses = [];
    for (const part of parts) {
      const e = expenseFrom(part, { ref, tz, language, currency });
      if (e) expenses.push(e);
    }
    return { provider: 'heuristic', modelVersion: this.modelVersion, promptVersion: 'expense-v1', expenses };
  }
}

/** Context for celebration parsing: relative days ("tomorrow", "next Monday", "उद्या") go through the task deadline resolver. */
function celebrationContext(ref, tz, language) {
  return {
    ref,
    tz,
    relativeDate: (text) => {
      const { value, strip } = resolveDeadline(text, ref, tz, language);
      return value ? { value, strip } : undefined;
    },
  };
}

// ---------------------------------------------------------------------------
// Expenses (rough book)

export const EXPENSE_CATEGORIES = ['travel', 'food', 'fuel', 'office', 'utilities', 'client', 'medical', 'shopping', 'other'];

/** A sentence that is clearly about money already spent. */
const EXPENSE_CUE = /\b(spent|spend|paid|expense|expenses|expenditure|bought|purchased|cost me|kharcha)\b|₹|\brs\.?\s*\d|\binr\s*\d/i;

const CURRENCY_WORDS = [
  [/^(₹|rs\.?|inr|rupees?|rupaye|rupay)$/i, 'INR'],
  [/^(\$|usd|dollars?|bucks)$/i, 'USD'],
  [/^(€|eur|euros?)$/i, 'EUR'],
  [/^(£|gbp|pounds?)$/i, 'GBP'],
  [/^(aed|dirhams?)$/i, 'AED'],
];
const CUR = '₹|rs\\.?|inr|\\$|usd|€|eur|£|gbp|aed';
const CUR_WORD = 'rupees?|rupaye|rupay|rs\\.?|inr|dollars?|bucks|usd|euros?|eur|pounds?|gbp|aed|dirhams?';
const NUM = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
const MULT = '(k|thousand|lakhs?|lacs?)';
const NOT_QTY = '(?!\\s?(?:am|pm|a\\.m|p\\.m|th|st|nd|rd|days?|weeks?|months?|years?|hours?|hrs?|mins?|minutes?|kms?|km|kg|people|persons|pcs|items|%|:|/|-\\d|वाजता|वाजे|बजे|तारख|तारीख|दिवस|दिन|आठवडा|आठवडे|हफ्ते|हफ्ता|महिन|महीन|वर्ष|साल|किलो|लोक))';
const AMOUNT_PATTERNS = [
  // ₹1,200 · Rs. 450 · INR 450 · $20 · USD 1.5k
  { re: new RegExp(`(?:^|[^a-z])(${CUR})\\s?${NUM}\\s?${MULT}?(?![\\d])`, 'i'), cur: 1, num: 2, mult: 3, confidence: 0.95 },
  // 450 rupees · 20 dollars · 1.5k rs
  { re: new RegExp(`\\b${NUM}\\s?${MULT}?\\s?(${CUR_WORD})(?![a-z])`, 'i'), num: 1, mult: 2, cur: 3, confidence: 0.93 },
  // spent 450 · paid 1.5k · expense of 2,500 · cost 300 · bought medicines for 300
  {
    re: new RegExp(`\\b(?:spent|spend|paid|pay|expenses? of|expenditure of|cost(?: me)?|worth|of|for|total|was|is)\\s+(?:about |around |roughly |approx\\.? |nearly )?${NUM}\\s?${MULT}?\\b${NOT_QTY}`, 'i'),
    num: 1, mult: 2, confidence: 0.85,
  },
  // any other standalone number (not a time, date, ordinal or quantity)
  { re: new RegExp(`(?:^|\\s)${NUM}\\s?(k)?(?=[\\s,.!?]|$)${NOT_QTY}`, 'i'), num: 1, mult: 2, confidence: 0.6 },
];
const MULTIPLIERS = { k: 1000, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000 };

/** Finds the amount and currency in free text → { amount, currency?, confidence, match } or null. */
export function parseAmount(text) {
  const original = String(text ?? '');
  const s = digitsToAscii(original); // Devanagari digits → ASCII (same length, so `match` maps back)
  const indic = hasIndic(original) ? parseIndicAmount(original) : null;
  const english = parseEnglishAmount(s);
  if (english) english.match = original.slice(s.indexOf(english.match), s.indexOf(english.match) + english.match.length);
  // "prefer the more specific": the higher-confidence reading wins, Indic on a tie.
  return indic && (!english || indic.confidence >= english.confidence) ? { amount: indic.amount, currency: indic.currency, confidence: indic.confidence, match: indic.match } : english;
}

function parseEnglishAmount(s) {
  for (const p of AMOUNT_PATTERNS) {
    const m = s.match(p.re);
    if (!m) continue;
    const digits = m[p.num];
    // A bare year ("in 2025") is not an amount.
    if (p.confidence < 0.9 && /^(19|20)\d{2}$/.test(digits) && !(p.mult && m[p.mult])) continue;
    let amount = Number(digits.replace(/,/g, ''));
    const mult = p.mult ? MULTIPLIERS[(m[p.mult] ?? '').toLowerCase()] : undefined;
    if (mult) amount *= mult;
    amount = Math.round(amount * 100) / 100;
    if (!(amount > 0) || amount > 10_000_000) continue;
    let currency;
    if (p.cur) {
      const word = m[p.cur].replace(/\s+/g, '');
      currency = CURRENCY_WORDS.find(([re]) => re.test(word))?.[1];
    }
    // Only the money part is removed from the description (not the verb in "spent 450").
    const match = p.cur === 1 ? m[0].replace(/^[^₹$€£a-z]+/i, '') : m[0].slice(m[0].indexOf(digits)).trim();
    return { amount, currency, confidence: p.confidence, match };
  }
  return null;
}

const EXPENSE_CATEGORY_KEYWORDS = [
  ['fuel', ['fuel', 'petrol', 'diesel', 'cng', 'gas station', 'filling station']],
  ['travel', ['taxi', 'cab', 'uber', 'ola', 'rapido', 'auto', 'rickshaw', 'flight', 'train', 'bus', 'metro', 'hotel', 'travel', 'toll', 'parking', 'airport', 'ticket', 'trip']],
  ['client', ['client', 'customer']],
  ['food', ['lunch', 'dinner', 'breakfast', 'food', 'snack', 'coffee', 'tea', 'chai', 'restaurant', 'meal', 'swiggy', 'zomato', 'pizza', 'biryani', 'cafe']],
  ['medical', ['medicine', 'doctor', 'pharmacy', 'hospital', 'clinic', 'medical', 'chemist', 'tablet', 'dentist']],
  ['utilities', ['electricity', 'internet', 'wifi', 'wi-fi', 'broadband', 'phone bill', 'mobile bill', 'recharge', 'water bill', 'utility', 'gas bill', 'rent']],
  ['office', ['stationery', 'printer', 'office', 'supplies', 'paper', 'courier', 'xerox', 'printing', 'photocopy', 'software', 'subscription', 'pen', 'toner']],
  ['shopping', ['amazon', 'flipkart', 'clothes', 'shoes', 'shopping', 'grocery', 'groceries', 'mall', 'gift']],
];

/** Expense category from keywords (first matching group wins: "taxi to the client" is travel). */
export function expenseCategory(text) {
  const lower = String(text ?? '').toLowerCase();
  for (const [category, words] of EXPENSE_CATEGORY_KEYWORDS) {
    const hits = words.filter((w) => new RegExp(`\\b${escapeRe(w)}(?:e?s)?\\b`).test(lower)).length;
    if (hits) return { value: category, confidence: Math.min(0.7 + hits * 0.1, 0.9) };
  }
  return (hasIndic(lower) && indicExpenseCategory(text)) || { value: 'other', confidence: 0.4 };
}

const PAYMENT_METHODS = [
  [/\b(?:upi|gpay|google pay|phonepe|phone pe|paytm|bhim)\b/i, 'UPI'],
  [/\bcredit card\b/i, 'Credit card'],
  [/\bdebit card\b/i, 'Debit card'],
  [/\b(?:card|visa|mastercard|amex)\b/i, 'Card'],
  [/\bnet ?banking\b/i, 'Net banking'],
  [/\bcash\b/i, 'Cash'],
];
const PAYMENT_PHRASE = /\b(?:(?:paid\s+)?(?:via|using|by|through|with|in|on|from)\s+)?(?:my\s+)?(?:upi|gpay|google pay|phonepe|phone pe|paytm|bhim|cash|credit card|debit card|card|net ?banking)\b/gi;

const pad2 = (n) => String(n).padStart(2, '0');

/** Day the money was spent (YYYY-MM-DD in tz) and the phrase to strip; never later than tomorrow. */
function spentOnFrom(text, ref, tz, language) {
  const wall = toWall(ref, tz);
  const today = wallYmd(wall);
  if (hasIndic(text)) {
    const indic = indicSpentOn(text, ref, tz);
    if (indic) return indic;
  }
  if (/\bday before yesterday\b/i.test(text)) return { value: wallYmd(wallAddDays(wall, -2)), confidence: 0.9, strip: /\b(?:on\s+)?(?:the\s+)?day before yesterday\b/i };
  if (/\byesterday\b/i.test(text)) return { value: wallYmd(wallAddDays(wall, -1)), confidence: 0.92, strip: /\b(?:on\s+)?yesterday(?:\s+(?:morning|afternoon|evening|night))?\b/i };
  const todayRe = /\b(?:today|this morning|this afternoon|this evening|tonight|just now)\b/i;
  if (todayRe.test(text)) return { value: today, confidence: 0.9, strip: todayRe };
  const results = parserFor(language).parse(text, { instant: ref, timezone: tzOffsetMinutes(tz, ref) }, { forwardDate: false });
  const r = results.find((x) => /[a-z/]/i.test(x.text));
  if (r) {
    const value = `${r.start.get('year')}-${pad2(r.start.get('month'))}-${pad2(r.start.get('day'))}`;
    if (value <= wallYmd(wallAddDays(wall, 1))) {
      return { value, confidence: r.start.isCertain('day') ? 0.9 : 0.8, strip: new RegExp(`\\b(?:on\\s+|last\\s+)?${escapeRe(r.text)}`, 'i') };
    }
  }
  return { value: today, confidence: 0.6 };
}

const EXPENSE_LEADS = [
  /^(?:um+|uh+|so|okay|ok|well|hey|hi|also|and|then)[,\s]+/i,
  /^(?:please\s+)?(?:log|add|note|record)\s+(?:an?\s+)?(?:expenses?\s+)?(?:of\s+|for\s+)?/i,
  /^(?:i\s+|we\s+)?(?:had|have|made|incurred)\s+(?:an?\s+)?(?:expenses?|expenditure)\s*(?:of\s+)?/i,
  /^(?:my\s+|an?\s+)?(?:expenses?|expenditure)\s*(?:of|for|on|:|-)?\s*/i,
  /^(?:i\s+|we\s+)?(?:just\s+|also\s+)?(?:spent|spend|paid|bought|purchased|gave)\s+/i,
  /^(?:it\s+)?cost(?:\s+me)?\s+/i,
];

function describeExpense(text, amountMatch, dateStrip) {
  let t = ` ${String(text).trim().replace(/\s+/g, ' ')} `;
  if (amountMatch) t = t.replace(amountMatch, ' ');
  if (dateStrip) t = t.replace(dateStrip, ' ');
  t = t
    .replace(new RegExp(`(?:^|\\s)(?:${CUR_WORD})(?![a-z])`, 'gi'), ' ')
    .replace(/[₹$€£]/g, ' ')
    .replace(PAYMENT_PHRASE, ' ')
    .replace(INDIC_EXPENSE_NOISE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (hasIndic(t)) {
    for (const [re] of INDIC_PAYMENT_METHODS) t = t.replace(new RegExp(re.source, 'g'), ' ');
    // Dangling postpositions ("चाय पर", "जेवणावर , ने") once the amount / payment words are gone.
    t = t.replace(/\s+,/g, ',').replace(/[\s,]+$/, '').replace(/(?:^|\s)(?:ने|से|में|पर|वर|साठी|को|के\s+लिए)$/u, '').trim();
    // A leading subject pronoun ("मैंने पेट्रोल …", "मी चहा …") is not part of what was bought.
    t = t.replace(/^(?:मैंने|मैने|हमने|मी|आम्ही|मला)\s+/u, '').trim();
  }
  for (let i = 0; i < 4; i++) for (const re of EXPENSE_LEADS) t = t.replace(re, '');
  for (let i = 0; i < 2; i++) {
    t = t
      .replace(/^(?:on|for|to|towards|at|of|in|was|is)\s+/i, '')
      .replace(/^(?:a|an|the|my|some)\s+/i, '')
      .replace(/\s+(?:on|for|to|at|of|and|in|by|via|was|is|spent|paid)$/i, '')
      .replace(/^[\s,.;:!-]+|[\s,.;:!-]+$/g, '')
      .trim();
  }
  return t;
}

/** Builds one ExpenseCandidate from a sentence, or null when it has no amount. */
function expenseFrom(sourceText, { ref, tz, language, currency }) {
  const amount = parseAmount(sourceText);
  if (!amount) return null;
  const spentOn = spentOnFrom(sourceText, ref, tz, language);
  const category = expenseCategory(sourceText);
  const merchant = sourceText.match(/\b(?:at|from)\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,3})/)?.[1];
  const paymentMethod = (PAYMENT_METHODS.find(([re]) => re.test(sourceText)) ?? INDIC_PAYMENT_METHODS.find(([re]) => re.test(sourceText)))?.[1];
  let description = describeExpense(sourceText, amount.match, spentOn.strip);
  const descConfidence = description.split(' ').length >= 2 ? 0.75 : description ? 0.65 : 0.4;
  if (!description) description = category.value === 'other' ? 'Expense' : capitalise(category.value);
  const out = {
    candidateId: uid('exp'),
    sourceText,
    amount: { value: amount.amount, confidence: amount.confidence },
    currency: amount.currency ?? (/^[A-Z]{3}$/.test(currency ?? '') ? currency : 'INR'),
    category,
    description: { value: capitalise(description).slice(0, 500), confidence: descConfidence },
    spentOn: { value: spentOn.value, confidence: spentOn.confidence },
  };
  if (merchant && !/^(?:UPI|Cash)$/i.test(merchant)) out.merchant = merchant.slice(0, 120);
  if (paymentMethod) out.paymentMethod = paymentMethod;
  return out;
}

/** At most `max` characters, cut on a word boundary. */
export function shortTitle(t, max = 80) {
  const s = String(t ?? '').trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const i = cut.lastIndexOf(' ');
  return (i > max / 2 ? cut.slice(0, i) : s.slice(0, max)).replace(/[\s,;:.-]+$/, '');
}
