// Birthdays & anniversaries of people the user knows ("remind me on 31 dec to give birthday wish to aditya").
// Rule-based parser used by the heuristic provider (no API key needed) and as the Gemini fallback.
//
// One sentence in → at most one CelebrationCandidate out:
//   { candidateId, sourceText, kind: 'birthday'|'anniversary', name, month, day, year?, note?,
//     confidence: { kind, name, date } }
// `year` is only set when a PAST year is clearly said (birth year / wedding or joining year); `note` only for the
// English phrases "wedding anniversary" / "work anniversary". Names keep the user's script and are never translated.
//
// Languages: English (+ Hinglish), Hindi, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi, Urdu.
// Dates: "31 dec", "31st of December", "December 31", "31/12", "31-12-1990", Indian-language month names and digits,
// plus relative days ("tomorrow", "next Monday") through the `relativeDate` callback the provider passes in.
import crypto from 'node:crypto';
import { toWall } from '../lib/timezone.js';

const L = '(?<![\\p{L}\\p{M}\\p{N}])';
const R = '(?![\\p{L}\\p{M}\\p{N}])';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (words) => [...words].sort((a, b) => b.length - a.length).map(esc).join('|');
const uid = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
const clamp2 = (n) => Math.round(Math.min(Math.max(n, 0), 1) * 100) / 100;

// ---------------------------------------------------------------------------
// Digits: every Indic / Arabic-Indic digit block -> ASCII (1:1, so string indexes stay valid).

const DIGIT_BLOCKS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xbe6, 0xc66, 0xce6, 0xd66];
export function asciiDigits(text) {
  return String(text ?? '').replace(/[٠-٩۰-۹०-९০-৯੦-੯૦-૯௦-௯౦-౯೦-೯൦-൯]/g, (d) => {
    const c = d.charCodeAt(0);
    const base = DIGIT_BLOCKS.find((b) => c >= b && c <= b + 9);
    return String(c - base);
  });
}

/** NFC, ASCII digits, zero-width joiners removed (they only vary how a word is typed). */
const prep = (text) => asciiDigits(String(text ?? '').normalize('NFC').replace(/[​-‍⁠﻿]/g, ''));

// ---------------------------------------------------------------------------
// Months (every language writes them differently; short English forms and Hinglish spellings included).

const MONTH_NAMES = [
  ['january', 'jan', 'janwari', 'janvari', 'जनवरी', 'जानेवारी', 'જાન્યુઆરી', 'জানুয়ারি', 'জানুয়ারী', 'ஜனவரி', 'జనవరి', 'ಜನವರಿ', 'ജനുവരി', 'ਜਨਵਰੀ', 'جنوری'],
  ['february', 'feb', 'farwari', 'farvari', 'phararvari', 'फरवरी', 'फेब्रुवारी', 'ફેબ્રુઆરી', 'ফেব্রুয়ারি', 'ফেব্রুয়ারী', 'பிப்ரவரி', 'ఫిబ్రవరి', 'ಫೆಬ್ರವರಿ', 'ഫെബ്രുവരി', 'ਫ਼ਰਵਰੀ', 'ਫਰਵਰੀ', 'فروری'],
  ['march', 'mar', 'मार्च', 'માર્ચ', 'মার্চ', 'மார்ச்', 'మార్చి', 'ಮಾರ್ಚ್', 'മാർച്ച്', 'ਮਾਰਚ', 'مارچ'],
  ['april', 'apr', 'aprail', 'aprel', 'अप्रैल', 'अप्रेल', 'एप्रिल', 'એપ્રિલ', 'এপ্রিল', 'ஏப்ரல்', 'ఏప్రిల్', 'ಏಪ್ರಿಲ್', 'ഏപ്രിൽ', 'ਅਪ੍ਰੈਲ', 'ਅਪਰੈਲ', 'اپریل'],
  ['may', 'मई', 'मे', 'મે', 'মে', 'மே', 'మే', 'ಮೇ', 'മേയ്', 'മെയ്', 'ਮਈ', 'مئی'],
  ['june', 'jun', 'जून', 'જૂન', 'জুন', 'ஜூன்', 'జూన్', 'ಜೂನ್', 'ജൂൺ', 'ਜੂਨ', 'جون'],
  ['july', 'jul', 'julai', 'जुलाई', 'जुलै', 'જુલાઈ', 'জুলাই', 'ஜூலை', 'జూలై', 'జులై', 'ಜುಲೈ', 'ജൂലൈ', 'ਜੁਲਾਈ', 'جولائی'],
  ['august', 'aug', 'agast', 'agust', 'अगस्त', 'ऑगस्ट', 'ઓગસ્ટ', 'আগস্ট', 'ஆகஸ்ட்', 'ఆగస్టు', 'ಆಗಸ್ಟ್', 'ഓഗസ്റ്റ്', 'ਅਗਸਤ', 'اگست'],
  ['september', 'sept', 'sep', 'sitambar', 'sitamber', 'सितंबर', 'सितम्बर', 'सप्टेंबर', 'સપ્ટેમ્બર', 'সেপ্টেম্বর', 'செப்டம்பர்', 'సెప్టెంబర్', 'ಸೆಪ್ಟೆಂಬರ್', 'സെപ്റ്റംബർ', 'ਸਤੰਬਰ', 'ستمبر'],
  ['october', 'oct', 'aktubar', 'aktoobar', 'अक्टूबर', 'अक्तूबर', 'अक्टोबर', 'ऑक्टोबर', 'ઓક્ટોબર', 'ઑક્ટોબર', 'অক্টোবর', 'அக்டோபர்', 'అక్టోబర్', 'ಅಕ್ಟೋಬರ್', 'ഒക്ടോബർ', 'ਅਕਤੂਬਰ', 'اکتوبر'],
  ['november', 'nov', 'navambar', 'navember', 'नवंबर', 'नवम्बर', 'नोव्हेंबर', 'નવેમ્બર', 'নভেম্বর', 'நவம்பர்', 'నవంబర్', 'ನವೆಂಬರ್', 'നവംബർ', 'ਨਵੰਬਰ', 'نومبر'],
  ['december', 'dec', 'disambar', 'disember', 'दिसंबर', 'दिसम्बर', 'डिसेंबर', 'ડિસેમ્બર', 'ডিসেম্বর', 'டிசம்பர்', 'డిసెంబర్', 'ಡಿಸೆಂಬರ್', 'ഡിസംബർ', 'ਦਸੰਬਰ', 'دسمبر'],
].map((names) => names.map((n) => n.normalize('NFC')));

const MONTH_LOOKUP = new Map();
MONTH_NAMES.forEach((names, i) => names.forEach((n) => MONTH_LOOKUP.set(n.toLowerCase(), i + 1)));
const MONTH_ALL = [...MONTH_LOOKUP.keys()].sort((a, b) => b.length - a.length);
/** Postpositions glued to a month in Indian languages ("डिसेंबरला", "दिसंबर को", "ડિસેમ્બરે", "டிசம்பர்-ல்"). */
const MONTH_SUFFIX = '(?:ला|च्या|ची|चा|चे|को|में|पर|ના|માં|ને|રે|ે|ও|ের|য়|க்கு|ல்|ில்|కి|లో|ಗೆ|ದಂದು|ಲ್ಲಿ|ില്|ൽ|ਨੂੰ|ਵਿੱਚ|کو|میں|کی)?';
const MONTH_RE = `(${alt(MONTH_ALL)})${MONTH_SUFFIX}`;
const ORD = '(?:st|nd|rd|th|वीं|वी)?';
// 31 dec · 31st of December · 31-dec-1990 · ३१ डिसेंबरला
const DATE_DM = new RegExp(`${L}(\\d{1,2})${ORD}[\\s\\-./,]*(?:of\\s+|को\\s+|के\\s+)?${MONTH_RE}(?:[\\s,.\\-]*(\\d{4})(?!\\d))?${R}`, 'iu');
// December 31 · dec 31st, 1990 · डिसेंबर 31 · டிசம்பர் 31
const DATE_MD = new RegExp(`${L}${MONTH_RE}[\\s\\-./,]*(\\d{1,2})(?!\\d)${ORD}(?:[\\s,.\\-]+(\\d{4})(?!\\d))?`, 'iu');
// 31/12 · 31-12-1990 · 12/31 (swapped when the first number cannot be a day-first month) — never "10.30" (a time)
const DATE_NUM = new RegExp(`${L}(\\d{1,2})[/\\-](\\d{1,2})(?:[/\\-](\\d{2,4}))?(?![\\d/])`, 'u');
const YEAR_HINT = new RegExp(`${L}(?:born in|born on|born|since|joined in|joined|married in|married|wed in|started in|started)\\s+(?:in\\s+)?((?:19|20)\\d{2})${R}`, 'iu');

const daysIn = (m) => [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
export const validMD = (m, d) => Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(m);

function monthOf(token) {
  const t = token.toLowerCase();
  if (MONTH_LOOKUP.has(t)) return MONTH_LOOKUP.get(t);
  return MONTH_LOOKUP.get(MONTH_ALL.find((n) => t.startsWith(n)));
}

/** The year only counts when it is in the past: "31 dec 2026" is the next occurrence, "31 dec 1990" a birth year. */
export function pastYear(y, refYear) {
  let year = Number(y);
  if (!Number.isFinite(year)) return undefined;
  if (String(y).length === 2) year += year <= refYear % 100 ? 2000 : 1900;
  return year >= 1900 && year < refYear ? year : undefined;
}

/** @returns { month, day, year?, span: [a, b], confidence } | null */
export function findDate(t, refYear) {
  let best = null;
  const consider = (m, month, day, yearRaw, confidence) => {
    if (!m || !validMD(month, day)) return;
    if (!best || m.index < best.span[0]) best = { month, day, year: yearRaw ? pastYear(yearRaw, refYear) : undefined, span: [m.index, m.index + m[0].length], confidence };
  };
  let m = DATE_DM.exec(t);
  if (m) consider(m, monthOf(m[2]), Number(m[1]), m[3], 0.95);
  m = DATE_MD.exec(t);
  if (m) consider(m, monthOf(m[1]), Number(m[2]), m[3], 0.95);
  m = DATE_NUM.exec(t);
  if (m) {
    let [a, b] = [Number(m[1]), Number(m[2])];
    if (b > 12 && a <= 12) [a, b] = [b, a];
    consider(m, b, a, m[3], 0.85);
  }
  return best;
}

// ---------------------------------------------------------------------------
// Kind: which occasion the sentence is about.

/** Occasion words take the endings Indian languages glue on ("वाढदिवसाच्या", "જન્મદિવસની", "জন্মদিনের", "ಹುಟ್ಟುಹಬ್ಬದ"). */
const KIND_END = `[\\p{L}\\p{M}]{0,9}${R}`;
const WEDDING_ANNIV = new RegExp(
  `${L}(?:${alt([
    'wedding anniversary', 'marriage anniversary', 'wedding day', 'marriage day', 'wedding anniv', 'shaadi ki salgirah', 'shadi ki salgirah', 'shaadi ki saalgirah',
    'शादी की सालगिरह', 'शादी की वर्षगांठ', 'विवाह की वर्षगांठ', 'विवाह वर्षगांठ', 'विवाह दिवस', 'मैरिज एनिवर्सरी', 'मॅरेज एनिव्हर्सरी', 'मॅरेज अॅनिव्हर्सरी', 'वेडिंग एनिवर्सरी', 'वेडिंग अॅनिव्हर्सरी', 'लग्नाचा वाढदिवस', 'लग्नाची वर्षगाठ', 'लग्नदिवस', 'लग्न दिवस', 'लग्नाचा वर्धापनदिन',
    'લગ્ન વર્ષગાંઠ', 'લગ્નની વર્ષગાંઠ', 'લગ્નતિથિ', 'લગ્ન તિથિ', 'લગ્ન દિવસ',
    'বিবাহ বার্ষিকী', 'বিবাহবার্ষিকী', 'বিয়ের বার্ষিকী', 'বিবাহ বার্ষিকি', 'বিয়ের দিন',
    'திருமண நாள்', 'திருமணநாள்', 'திருமண ஆண்டு நிறைவு', 'திருமண ஆண்டுவிழா',
    'పెళ్లి రోజు', 'పెళ్లిరోజు', 'పెళ్ళి రోజు', 'వివాహ వార్షికోత్సవం', 'పెళ్లి వార్షికోత్సవం',
    'ಮದುವೆ ವಾರ್ಷಿಕೋತ್ಸವ', 'ವಿವಾಹ ವಾರ್ಷಿಕೋತ್ಸವ', 'ಮದುವೆ ದಿನ', 'ಮದುವೆಯ ವಾರ್ಷಿಕೋತ್ಸವ',
    'വിവാഹ വാർഷികം', 'വിവാഹവാർഷികം', 'വിവാഹ വാർഷികദിനം', 'വിവാഹ ദിനം', 'വെഡ്ഡിംഗ് ആനിവേഴ്സറി',
    'ਵਿਆਹ ਦੀ ਵਰ੍ਹੇਗੰਢ', 'ਵਿਆਹ ਦੀ ਸਾਲਗਿਰਹ', 'ਵਿਆਹ ਦਾ ਦਿਨ',
    'شادی کی سالگرہ', 'شادی کا دن', 'شادی کی تاریخ', 'ویڈنگ اینیورسری',
  ])})${KIND_END}`,
  'iu',
);
const ANNIV = new RegExp(
  `${L}(?:anniversar(?:y|ies)|anniv|salgirah|saalgirah|salgira|saalgira|varshganth|varshgaanth|वर्षगांठ|वर्षगाँठ|वर्षगाठ|सालगिरह|सालगिरा|एनिवर्सरी|एनिव्हर्सरी|ऍनिव्हर्सरी|अॅनिव्हर्सरी|वर्धापनदिन|વર્ષગાંઠ|એનિવર્સરી|বার্ষিকী|অ্যানিভার্সারি|অ্যানিভার্সরি|ஆண்டு விழா|ஆண்டுவிழா|ஆண்டு நிறைவு|ஆண்டுநிறைவு|அனிவர்சரி|వార్షికోత్సవం|యానివర్సరీ|యానివర్సరి|ವಾರ್ಷಿಕೋತ್ಸವ|ಆನಿವರ್ಸರಿ|ആനിവേഴ്സറി|വാർഷികം|ਵਰ੍ਹੇਗੰਢ|ਵਰ੍ਹੇ ਗੰਢ|ਐਨੀਵਰਸਰੀ|ਸਾਲਗਿਰਹ|اینیورسری)${KIND_END}`,
  'iu',
);
const BIRTHDAY = new RegExp(
  `${L}(?:${alt([
    'birthday', 'birthdays', "b'day", 'b’day', 'bday', 'b-day', 'birth day', 'birth-day', 'janmdin', 'janamdin', 'janmadin', 'janam din', 'janm din', 'janmadivas', 'janmdivas', 'wadhdivas', 'vaadhdivas', 'vadhdivas', 'vaddivas',
    'जन्मदिन', 'जन्मदिवस', 'जन्म दिन', 'जन्म दिवस', 'जनमदिन', 'जनम दिन', 'बर्थडे', 'बर्थ डे', 'बर्थ-डे', 'बर्थडे', 'बड्डे', 'वाढदिवस', 'वाढ दिवस', 'वाढदिन',
    'જન્મદિવસ', 'જન્મદિન', 'જન્મ દિવસ', 'બર્થડે', 'બર્થ ડે',
    'জন্মদিন', 'জন্মদিবস', 'জন্ম দিন', 'জন্মতিথি', 'বার্থডে', 'বার্থ ডে',
    'பிறந்தநாள்', 'பிறந்த நாள்', 'பிறந்த தினம்', 'பர்த்டே', 'பர்த் டே',
    'పుట్టినరోజు', 'పుట్టిన రోజు', 'జన్మదినం', 'జన్మదిన', 'బర్త్ డే', 'బర్త్‌డే', 'బర్త్డే',
    'ಹುಟ್ಟುಹಬ್ಬ', 'ಹುಟ್ಟು ಹಬ್ಬ', 'ಜನ್ಮದಿನ', 'ಜನ್ಮದಿನಾಚರಣೆ', 'ಬರ್ತ್ ಡೇ', 'ಬರ್ತ್‌ಡೇ', 'ಬರ್ತ್ಡೇ',
    'ജന്മദിനം', 'ജന്മദിനാശംസ', 'പിറന്നാൾ', 'പിറന്നാള്‍', 'പിറന്നാള്', 'ബർത്ത്ഡേ', 'ബർത്ത്‌ഡേ', 'ബർത്ഡേ',
    'ਜਨਮ ਦਿਨ', 'ਜਨਮਦਿਨ', 'ਜਨਮ-ਦਿਨ', 'ਜਨਮ ਦਿਹਾੜਾ', 'ਜਨਮਦਿਵਸ', 'ਜਨਮ ਦਿਵਸ', 'ਬਰਥਡੇ',
    'سالگرہ', 'یوم پیدائش', 'جنم دن', 'برتھ ڈے', 'برتھڈے', 'سالگره',
  ])})${KIND_END}`,
  'iu',
);
const WEDDING_WORDS_EN = /\b(?:wedding|marriage|married)\b/i;

/** @returns { kind, span: [a, b], note?: string, confidence } | null */
function findKind(t) {
  let m = WEDDING_ANNIV.exec(t);
  if (m) return { kind: 'anniversary', span: [m.index, m.index + m[0].length], note: WEDDING_WORDS_EN.test(m[0]) ? 'wedding anniversary' : undefined, confidence: 0.97 };
  // "work anniversary" / "job anniversary" / "company anniversary" – swallow the qualifier too so it does not leak into the name.
  const work = new RegExp(`${L}(?:work|job|company|office|joining|service)[\\s-]+(?:anniversary|anniversaries|anniv)${KIND_END}`, 'iu').exec(t);
  if (work) return { kind: 'anniversary', span: [work.index, work.index + work[0].length], note: 'work anniversary', confidence: 0.95 };
  m = ANNIV.exec(t);
  if (m) return { kind: 'anniversary', span: [m.index, m.index + m[0].length], confidence: 0.9 };
  m = BIRTHDAY.exec(t);
  if (m) return { kind: 'birthday', span: [m.index, m.index + m[0].length], confidence: 0.96 };
  return null;
}

// ---------------------------------------------------------------------------
// Guard: a sentence about organising / buying things for a birthday is a task, not a stored date.

const TASK_WORDS_EN = /\b(?:buy|order|book|bring|get|plan|planning|organi[sz]e|organi[sz]ing|arrange|prepare|decorate|decoration|bake|purchase|cake|cakes|party|parties|venue|gift|gifts|present|presents|balloons?|invite|invitation|invitations|shopping|surprise|celebration|celebrate|review|discuss|meeting|sale|campaign|report|presentation|hotel|restaurant|reserve|pay|bill|kharid\w*|khareed\w*)\b/i;
const TASK_WORDS_NATIVE = new RegExp(
  `(?:${alt([
    'केक', 'पार्टी', 'गिफ्ट', 'तोहफा', 'खरीद', 'खरेदी', 'ऑर्डर', 'आयोजन', 'नियोजन', 'प्लॅन', 'प्लान', 'तयारी', 'सजावट', 'सरप्राइज', 'सरप्राईज',
    'કેક', 'પાર્ટી', 'ગિફ્ટ', 'ખરીદી', 'ભેટ',
    'কেক', 'পার্টি', 'গিফট', 'উপহার', 'কেনা',
    'கேக்', 'பார்ட்டி', 'பரிசு', 'வாங்க',
    'కేక్', 'పార్టీ', 'గిఫ్ట్', 'కొనుగోలు', 'కొనాలి', 'బహుమతి',
    'ಕೇಕ್', 'ಪಾರ್ಟಿ', 'ಗಿಫ್ಟ್', 'ಖರೀದಿ', 'ಉಡುಗೊರೆ',
    'കേക്ക്', 'പാർട്ടി', 'ഗിഫ്റ്റ്', 'വാങ്ങ', 'സമ്മാനം',
    'ਕੇਕ', 'ਪਾਰਟੀ', 'ਗਿਫਟ', 'ਖਰੀਦ', 'ਤੋਹਫ਼ਾ',
    'کیک', 'پارٹی', 'تحفہ', 'خریدنا', 'خریدیں',
  ])})`,
  'u',
);

// ---------------------------------------------------------------------------
// Name: what is left of the sentence after the date, the occasion word and the filler are removed.

const EN_STOP = new Set(`remind reminds reminder reminders me my mine our to give giving gave send sending say saying wish wishes wishing greet greeting greetings happy many returns of on for is are was be the a an at in by
his her their him them this next coming upcoming date day add save note set create make record remember forget dont don't do not please pls kindly can could you i we that it also special
call phone text message msg whatsapp ping email meet visit tell congratulate congrats congratulations today tomorrow tonight
with from about regarding abt mr mrs ms miss sir madam ji shri shree sri smt birthday birthdays anniversary anniversaries ka ki ke ko ho hai hain h hu tha mera meri mere apna apne apni yaad dilana dilao dila dilado dena do de dijiye denge dunga bhejna bhejo badhai badhaai shubhkamnaye shubhkaamna mubarak aaj kal par pe me mein tarikh tareekh se tak wala wali liye mujhe hamare hume`.split(/\s+/));
const RELATION_EN = new Set(['friend', 'dost', 'colleague', 'buddy', 'cousin', 'neighbour', 'neighbor']);

const NATIVE_STOP = new Set(
  `जी श्री श्रीमती का की के को है हैं था थी में पर से तक मेरा मेरी मेरे मुझे हमारे हमारी याद दिलाना दिलाओ दिलाने दिला देना देनी देने दें दो दीजिए भेजना भेजो बधाई शुभकामना शुभकामनाएं शुभकामनाएँ शुभकामनायें विश तारीख तारीख़ तारिख आज कल अपने अपना अपनी करना करो रिमाइंडर रिमाइंड याद रखना ऐड जोड़ो जोड़ें सेव नोट हैप्पी लिए
चा ची चे चं च्या आहे आहेत होता होती मध्ये ला ना ते माझा माझी माझे मला आठवण करून करा द्या दे देणे द्यायचे द्यायच्या शुभेच्छा तारखेला रोजी उद्या सांग सांगा बोला सांगणे करणे ठेव ठेवा जोडा ॲड साठी पाठवा पाठव आज
નો ની નું ના નાં છે હતો હતી માં પર ને થી સુધી મારો મારી મારું મારા મને યાદ અપાવો અપાવવા અપાવજો આપો આપવી આપજો શુભેચ્છા શુભેચ્છાઓ વિશ તારીખ તારીખે રોજ આજે કાલે મોકલો મોકલવી ઉમેરો ઉમેરવી ને
এর র ের এ আছে ছিল হল আমার আমাকে মনে করিয়ে দাও দিও দিতে শুভেচ্ছা জানাতে জানাও বল পাঠাও তারিখ তারিখে আজ কাল যোগ কর করো রাখো রাখুন
இன் ஓட வின் உடைய என் எனது என்னுடைய எனக்கு நினைவூட்டு நினைவுபடுத்து நினைவூட்டுங்கள் நினைவுபடுத்துங்கள் வாழ்த்து வாழ்த்துகள் வாழ்த்துக்கள் சொல்ல சொல்லு சொல்லுங்கள் அனுப்பு அனுப்பவும் உள்ளது இருக்கிறது ஆகும் தேதி அன்று இன்று நாளை சேர் சேர்க்க சேர்த்து
యొక్క కి కు కోసం నా నాకు గుర్తు చేయి చేయండి గుర్తుచేయి శుభాకాంక్షలు విష్ చెప్పు చెప్పండి చెప్పాలి పంపు పంపండి ఉంది ఉన్నది తేదీ న నాడు ఈరోజు రేపు చేర్చు చేర్చండి
ಅವರ ನ ದ ಗೆ ಕ್ಕೆ ನನ್ನ ನನಗೆ ನೆನಪಿಸು ನೆನಪಿಸಿ ನೆನಪಿಸಿಕೊಳ್ಳಿ ಶುಭಾಶಯ ಶುಭಾಶಯಗಳು ಹೇಳಿ ಹೇಳು ಕಳುಹಿಸಿ ಇದೆ ದಿನಾಂಕ ರಂದು ಇಂದು ನಾಳೆ ಸೇರಿಸಿ ಸೇರಿಸು ವಿಶ್ ಮಾಡಿ ಹಾಕಿ ಮಾಡು
ന്റെ ടെ യുടെ എന്റെ എനിക്ക് ഓർമ്മിപ്പിക്കുക ഓർമ്മിപ്പിക്കൂ ഓർമിപ്പിക്കണം ആശംസ ആശംസകൾ പറയുക പറയണം അയയ്ക്കുക ഉണ്ട് ആണ് തീയതി ഇന്ന് നാളെ ചേർക്കുക ചേർക്കൂ നേരുക
ਦਾ ਦੀ ਦੇ ਨੂੰ ਹੈ ਹਨ ਮੇਰਾ ਮੇਰੀ ਮੇਰੇ ਮੈਨੂੰ ਯਾਦ ਦਿਵਾਉਣਾ ਕਰਾਉਣਾ ਦਿਵਾਓ ਵਧਾਈ ਸ਼ੁਭਕਾਮਨਾਵਾਂ ਦੇਣੀ ਦੇਣਾ ਦੇਵੋ ਭੇਜਣਾ ਤਾਰੀਖ ਅੱਜ ਕੱਲ੍ਹ ਪਾਓ ਜੋੜੋ
کا کی کے کو ہے ہیں تھا تھی میں پر سے تک میرا میری میرے مجھے ہمارے یاد دلانا دلاؤ دلا دینا دو دیں مبارکباد مبارک تاریخ آج کل بھیجنا شامل کریں کرو کر`.split(/\s+/).filter(Boolean),
);

/** Possessive endings glued to a name (Marathi, Gujarati, Tamil, Malayalam, Bengali): "आदित्यचा" -> "आदित्य". */
const letters = (str) => (str.match(/\p{L}/gu) ?? []).length;
const POSSESSIVE = [
  // [ending, minimum letters left in the stem, what the stem gets back]
  [/(?:च्या|चा|ची|चे|चं)$/u, 2, ''], // Marathi genitive
  [/ला$/u, 4, ''], // Marathi dative, only on long names ("सुशीला" is a name, "आदित्यला" is Aditya + ला)
  [/(?:નો|ની|નું|ને)$/u, 3, ''], // Gujarati genitive / dative
  [/(?:ের|কে)$/u, 2, ''], // Bengali genitive / dative
  [/(?:வின்|இன்|க்கு)$/u, 2, ''], // Tamil
  [/(?:నికి|కు)$/u, 3, ''], // Telugu dative
  [/(?:ನಿಗೆ|ಗೆ|ನ)$/u, 3, ''], // Kannada dative / genitive
  [/ന്റെ$/u, 2, 'ൻ'], // Malayalam genitive: ആദിത്യന്റെ -> ആദിത്യൻ
  [/യുടെ$/u, 2, ''],
];
function stripPossessive(token) {
  for (const [re, minStem, give] of POSSESSIVE) {
    const m = re.exec(token);
    if (m && letters(token.slice(0, m.index)) >= minStem) return token.slice(0, m.index) + give;
  }
  // Malayalam dative "ആദിത്യന്" is the same word as the chillu form "ആദിത്യൻ".
  if (/[\u0d00-\u0d7f]ന്$/u.test(token)) return `${token.slice(0, -2)}ൻ`;
  return token;
}

const isLatinLower = (w) => /^[a-z][a-z'.-]*$/.test(w);
const capitalise = (w) => (isLatinLower(w) ? w[0].toUpperCase() + w.slice(1) : w);

const BOUND = '\u0001'; // a blanked-out date / year phrase
const KIND = '\u0002'; // the blanked-out occasion word
const AND_WORDS = /^(?:and|aur|&|और|आणि|અને|এবং|மற்றும்|మరియు|ಮತ್ತು|ഒപ്പം|ਅਤੇ|اور)$/iu;

/** 'ok' = could be part of a name; 'stop' = filler, verb, postposition or a number. */
function classify(tok) {
  if (tok === BOUND || tok === KIND) return tok;
  const low = tok.toLowerCase().replace(/['’]/g, '');
  if (EN_STOP.has(low) || NATIVE_STOP.has(tok)) return 'stop';
  if (/^\d+(?:st|nd|rd|th)?$/i.test(tok) || !/\p{L}/u.test(tok)) return 'stop';
  if (letters(tok) < 2 && !/^[A-Za-z]$/.test(tok)) return 'stop'; // a lone suffix such as Telugu "న" or Malayalam "ന്"
  if (AND_WORDS.test(tok)) return 'and';
  return 'ok';
}

/**
 * The name sits next to the occasion word: "X's birthday", "X ka janamdin", "birthday of X", "wish X happy birthday".
 * `masked` is the sentence with date phrases replaced by BOUND and the occasion word by KIND. Looks left of the occasion
 * word first, then right; fillers are skipped until the first name-like word, then the run of name-like words is the name.
 */
export function extractName(masked) {
  const toks = masked
    .replace(/['’]s\b/gi, '') // Priya's -> Priya
    .replace(/[.,;:!?()"“”‘|।॥]+/g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^[-–—]+|[-–—]+$/g, ''))
    .filter(Boolean);
  const k = toks.indexOf(KIND);
  if (k < 0) return null;
  const run = (step) => {
    let i = k + step;
    while (i >= 0 && i < toks.length && classify(toks[i]) !== 'ok') i += step; // skip fillers and date markers
    const got = [];
    while (i >= 0 && i < toks.length) {
      const c = classify(toks[i]);
      if (c === 'ok') got.push(toks[i]);
      else if (c === 'and' && got.length && classify(toks[i + step] ?? '') === 'ok') got.push(toks[i]);
      else break;
      i += step;
    }
    return step < 0 ? got.reverse() : got;
  };
  let kept = run(-1);
  if (!kept.length) kept = run(1);
  kept = kept.map(stripPossessive).filter((w) => classify(w) === 'ok' || AND_WORDS.test(w));
  if (kept.length > 1) {
    const withoutRelation = kept.filter((w) => !RELATION_EN.has(w.toLowerCase()));
    if (withoutRelation.length) kept = withoutRelation;
  }
  const real = kept.filter((w) => !AND_WORDS.test(w));
  if (!real.length || real.length > 4) return null;
  const name = kept.map((w) => (/^(?:and|aur|&)$/i.test(w) ? w.toLowerCase() : capitalise(w))).join(' ').slice(0, 120);
  return { name, tokens: real.length };
}

// ---------------------------------------------------------------------------
// Public API

/**
 * One CelebrationCandidate from one sentence, or null (no occasion word, no usable date, no name, or it is really a task).
 * @param {string} sentence
 * @param {{ ref: Date, tz: string, relativeDate?: (text: string) => ({ value?: string, strip?: string | string[] } | undefined) }} ctx
 */
export function celebrationFrom(sentence, { ref, tz, relativeDate } = {}) {
  const source = String(sentence ?? '').trim();
  if (source.length < 4) return null;
  const t = prep(source);
  const kind = findKind(t);
  if (!kind) return null;
  if (TASK_WORDS_EN.test(t) || TASK_WORDS_NATIVE.test(t)) return null;

  const wall = toWall(ref ?? new Date(), tz ?? 'UTC');
  const refYear = wall.getUTCFullYear();
  const spans = [kind.span];
  let date = findDate(t, refYear);
  let month;
  let day;
  let year;
  let dateConfidence;
  if (date) {
    ({ month, day, year, confidence: dateConfidence } = date);
    spans.push(date.span);
  } else if (relativeDate) {
    // "tomorrow", "next Monday", "आज", "उद्या": the provider's own resolver gives the day, we keep its month and day.
    const rel = relativeDate(t);
    if (rel?.value) {
      const w = toWall(new Date(rel.value), tz ?? 'UTC');
      month = w.getUTCMonth() + 1;
      day = w.getUTCDate();
      dateConfidence = 0.7;
      for (const phrase of [rel.strip].flat().filter(Boolean)) {
        const i = t.indexOf(phrase);
        if (i >= 0) spans.push([i, i + phrase.length]);
      }
    }
  }
  if (!month) return null;

  // "born in 1990" / "since 2015" (only a past year, and only when the date itself carried none).
  if (year === undefined) {
    const y = YEAR_HINT.exec(t);
    if (y && pastYear(y[1], refYear)) {
      year = pastYear(y[1], refYear);
      spans.push([y.index, y.index + y[0].length]);
    }
  }

  let masked = t;
  for (const [a, b] of spans.sort((x, y) => y[0] - x[0])) masked = `${masked.slice(0, a)} ${a === kind.span[0] ? KIND : BOUND} ${masked.slice(b)}`;
  const who = extractName(masked);
  if (!who) return null;

  const nameConfidence = who.tokens === 1 ? (/^[A-Z\p{Lo}]/u.test(who.name) ? 0.9 : 0.8) : who.tokens <= 2 ? 0.8 : 0.65;
  const out = {
    candidateId: uid('cel'),
    sourceText: source.slice(0, 2000),
    kind: kind.kind,
    name: who.name,
    month,
    day,
    confidence: { kind: clamp2(kind.confidence), name: clamp2(nameConfidence), date: clamp2(dateConfidence ?? 0.8) },
  };
  if (year !== undefined) out.year = year;
  if (kind.note) out.note = kind.note;
  return out;
}

/** "Aditya birthday 31 dec and Priya anniversary 14 feb": split on "and"/commas only when every piece is a celebration. */
const PIECE_SPLIT = /\s*(?:,|;|\band\b|\baur\b|\bplus\b|और|आणि|અને|এবং|மற்றும்|మరియు|ಮತ್ತು|ഒപ്പം|ਅਤੇ|اور)\s+/iu;
export function celebrationsFrom(sentence, ctx) {
  const whole = String(sentence ?? '').trim();
  const pieces = whole.split(PIECE_SPLIT).map((p) => p.trim()).filter(Boolean);
  if (pieces.length > 1) {
    const parsed = pieces.map((p) => celebrationFrom(p, ctx));
    if (parsed.every(Boolean)) return parsed;
  }
  const one = celebrationFrom(whole, ctx);
  return one ? [one] : [];
}

/** Confidence values of one candidate, for ai_intake_runs.confidence. */
export const celebrationConfidences = (c) => [c?.confidence?.kind, c?.confidence?.name, c?.confidence?.date].filter((v) => typeof v === 'number');

