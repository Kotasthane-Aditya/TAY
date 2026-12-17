// Language handling for server-side transcription.
//
//  * normalizeLanguage: the request `language` → one of auto | en-IN | hi-IN | mr-IN (anything else is rejected, never
//    silently turned into English).
//  * analyzeTranscript: looks at the TEXT the model returned (script + a small marker vocabulary) to decide
//      - detectedLanguage: only when the evidence is one-sided (never a confidence number: the provider gives none),
//      - languageUncertain: auto mode where Hindi vs Marathi (or anything else) could not be decided,
//      - suggestedLanguage: the transcript clearly looks like a different supported language than the one requested,
//      - romanizedIndic: Hindi/Marathi written in Latin letters (a known quirk of the model without a language hint).
//    The marker lists come from the author's knowledge, not from a native-speaker review: they are conservative on purpose
//    (a language is only reported when at least two distinct markers agree and the other language has none).

export const SERVER_LANGUAGES = [
  'auto', 'en-IN', 'hi-IN', 'mr-IN', 'gu-IN', 'bn-IN', 'kn-IN', 'ml-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN',
  'as-IN', 'ur-IN', 'ne-IN', 'kok-IN', 'ks-IN', 'sd-IN', 'sa-IN', 'sat-IN', 'mni-IN', 'brx-IN', 'mai-IN', 'doi-IN',
];

/** Returns { ok:true, value } or { ok:false }. */
export function normalizeLanguage(raw) {
  const v = String(raw ?? '').trim();
  if (!v || /^auto$/i.test(v)) return { ok: true, value: 'auto' };
  const base = v.toLowerCase().split(/[-_]/)[0];
  if (base === 'en') return { ok: true, value: 'en-IN' };
  if (base === 'hi') return { ok: true, value: 'hi-IN' };
  if (base === 'mr') return { ok: true, value: 'mr-IN' };
  const supported = new Set(SERVER_LANGUAGES.filter((v) => v !== 'auto'));
  if (supported.has(v)) return { ok: true, value: v };
  return { ok: false };
}

const TOKEN = /[\p{L}\p{M}\p{N}]+/gu;
export const tokens = (text) => String(text ?? '').match(TOKEN) ?? [];
export const countWords = (text) => tokens(text).length;
export const devanagariLetters = (text) => (String(text ?? '').match(/[\p{Script=Devanagari}&&[\p{L}\p{M}]]/gv) ?? []).length;
const latinLetters = (text) => (String(text ?? '').match(/\p{Script=Latin}/gu) ?? []).length;

// Common English function words. A Latin-only transcript is only called English when at least one of these is present:
// Hindi/Marathi written in Latin letters ("Uday dupari 2:30 Priya la report pathav") has none of them.
const EN_STOP = new Set(['the', 'to', 'a', 'an', 'of', 'and', 'is', 'in', 'for', 'by', 'it', 'me', 'on', 'at', 'with', 'please', 'my', 'we', 'you', 'i', 'be', 'this', 'that',
  'about', 'from', 'will', 'need', 'send', 'call', 'tomorrow', 'today', 'remind', 'before', 'after', 'next', 'are', 'was', 'not', 'no', 'also', 'her', 'his', 'our', 'your', 'have', 'has']);

// ---- Devanagari markers (whole tokens) --------------------------------------------------------------------------
const MR = new Set([
  'आहे', 'आहेत', 'आहेस', 'आहोत', 'नाही', 'आणि', 'मला', 'तुला', 'त्याला', 'तिला', 'आम्ही', 'आम्हाला', 'पाहिजे', 'पाहिजेत', 'वाजता',
  'उद्या', 'परवा', 'करायचं', 'करायचे', 'करायची', 'करायचा', 'द्यायचे', 'द्यायचं', 'भेटायचं', 'भेटायचे', 'ठेव', 'सांग', 'म्हणून',
  'सकाळी', 'दुपारी', 'संध्याकाळी', 'रात्री', 'काय', 'कोणती', 'कोणता', 'कोणते', 'तातडीने', 'तातडीचं', 'लवकर', 'पाठवायचा', 'पाठवायचे',
  'पाठवायच्या', 'विचारायची', 'विचारायचे', 'भरायचं', 'बोलायचं', 'आठवण',
  // added after the first provisional run (past tense of होणे/करणे, postpositions, "I")
  'मी', 'झाले', 'झाला', 'झाली', 'झालं', 'केला', 'केली', 'केले', 'केलं', 'होतो', 'भेटलो', 'भेटलं', 'पर्यंत', 'मध्ये', 'साठी', 'सरांना', 'तुम्ही', 'आम्हाला',
]);
const HI = new Set([
  'है', 'हैं', 'हूँ', 'हूं', 'और', 'मुझे', 'तुम्हें', 'आपको', 'हमें', 'कल', 'बजे', 'को', 'नहीं', 'नही', 'करना', 'रखना', 'चाहिए', 'सुबह',
  'दोपहर', 'शाम', 'परसों', 'मैं', 'हम', 'लेना', 'देना', 'भेजना', 'क्या', 'कौन', 'बहुत', 'जरूरी', 'ज़रूरी', 'तुरंत', 'जल्दी', 'था', 'थी',
  'थे', 'गया', 'किया', 'करो', 'कीजिए', 'करनी', 'भेजनी', 'पूछनी', 'भरना', 'याद', 'अपना', 'अपनी', 'उसे', 'यह',
  // added after the first provisional run
  'मैंने', 'किए', 'हुए', 'हुआ', 'हुई', 'लिए', 'में', 'से', 'तक', 'आपने', 'हमने',
]);

// ---- Romanised markers (lower-case Latin tokens). "weak" ones are real English/Indian-English words or names. -----
const RMR_STRONG = new Set(['ahe', 'aahe', 'ahet', 'aahet', 'aahot', 'mala', 'tula', 'tyala', 'vajta', 'vajata', 'pahije', 'pahijet', 'udya', 'parva',
  'karaycha', 'karaychay', 'karayche', 'karaychi', 'thev', 'sakali', 'sakaali', 'dupari', 'sandhyakali', 'tatdine', 'mhanun', 'aamhi', 'amhi', 'kay']);
const RMR_WEAK = new Set(['ani', 'la', 'na', 'nahi', 'ghe']);
const RHI_STRONG = new Set(['hai', 'hain', 'karna', 'rakhna', 'nahin', 'aur', 'bahut', 'zaroori', 'zaruri', 'mujhe', 'chahiye', 'baje', 'kal', 'subah',
  'shaam', 'dopahar', 'lena', 'dena', 'bhejna', 'karo', 'kijiye', 'tha', 'thi', 'kya', 'mera', 'meri', 'apna', 'apni', 'jaldi', 'turant', 'parson', 'parso']);
const RHI_WEAK = new Set(['ko', 'ka', 'ki', 'ke', 'se', 'mein', 'par', 'nahi', 'lakh', 'hazaar', 'hazar']);

const count = (toks, set) => new Set(toks.filter((t) => set.has(t))).size;
// Marathi obligation/infinitive endings (करायचं, द्यायचेत, भरायची, बोलायचा): distinctive for Marathi, not used in Hindi.
const MR_ENDING = /^\p{Script=Devanagari}+(?:ायच(?:ं|ंय|े|ेत|ी|ा)|साठी)$/u;
const countMr = (toks) => new Set(toks.filter((t) => MR.has(t) || MR_ENDING.test(t))).size;
/** One language clearly ahead: at least two distinct markers and none for the other, or a big lead. */
const oneSided = (a, b) => (a >= 2 && b === 0) || (a >= 4 && b <= 1);
const pick = (mr, hi) => (oneSided(mr, hi) ? 'mr-IN' : oneSided(hi, mr) ? 'hi-IN' : undefined);

function romanEvidence(latinTokens) {
  const lower = latinTokens.map((t) => t.toLowerCase());
  const mr = count(lower, RMR_STRONG);
  const hi = count(lower, RHI_STRONG);
  const mrWeak = count(lower, RMR_WEAK);
  const hiWeak = count(lower, RHI_WEAK);
  const isMr = mr >= 2 || (mr >= 1 && mrWeak >= 2);
  const isHi = hi >= 2 || (hi >= 1 && hiWeak >= 2);
  return { mr: isMr ? mr + mrWeak : 0, hi: isHi ? hi + hiWeak : 0, isMr, isHi };
}

/**
 * @param {string} text the transcript returned by the provider
 * @param {'auto'|'en-IN'|'hi-IN'|'mr-IN'} requested
 */
export function analyzeTranscript(text, requested = 'auto') {
  const all = tokens(text);
  const words = all.length;
  const dev = devanagariLetters(text);
  const lat = latinLetters(text);
  const out = { words, hasDevanagari: dev > 0, latinOnly: dev === 0 && lat > 0, romanizedIndic: null, suspectRomanized: false, detectedLanguage: undefined, languageUncertain: false, suggestedLanguage: undefined };
  if (!words) return out;

  const devToks = all.filter((t) => /\p{Script=Devanagari}/u.test(t));
  const latToks = all.filter((t) => /^\p{Script=Latin}+$/u.test(t));
  const devMr = countMr(devToks);
  const devHi = count(devToks, HI);
  const rom = out.latinOnly ? romanEvidence(latToks) : { mr: 0, hi: 0, isMr: false, isHi: false };
  if (rom.isMr || rom.isHi) out.romanizedIndic = rom.isMr && !rom.isHi ? 'mr-IN' : rom.isHi && !rom.isMr ? 'hi-IN' : rom.mr >= rom.hi ? 'mr-IN' : 'hi-IN';

  // The language the text looks like, independent of what was requested.
  let looksLike;
  if (dev > 0) looksLike = pick(devMr, devHi);
  else if (out.romanizedIndic) looksLike = pick(rom.mr, rom.hi) ?? undefined;
  else if (out.latinOnly && words >= 3) {
    const englishEvidence = new Set(latToks.map((t) => t.toLowerCase()).filter((t) => EN_STOP.has(t))).size;
    if (englishEvidence >= 1) looksLike = 'en-IN';
    else out.suspectRomanized = true; // Latin letters, no English function words: could be romanised Hindi/Marathi
  }

  if (requested === 'auto') {
    out.detectedLanguage = looksLike;
    out.languageUncertain = !looksLike;
  } else if (looksLike && looksLike !== requested) {
    // The user forced a language but the text reads like another supported one. Never switched silently: only suggested.
    out.suggestedLanguage = looksLike;
  }
  return out;
}

/**
 * Words returned per voiced second. Speech is normally 1.5-3.5 words/s; far lower means the model dropped content
 * (observed: repeated sentences collapsed). Only judged on audio with enough voiced time to be meaningful.
 */
export function looksIncomplete(words, voicedSec) {
  if (!Number.isFinite(voicedSec) || voicedSec < 10) return false;
  return words / voicedSec < 0.6;
}
