// Hindi / Marathi / Hinglish vocabulary and helpers for the heuristic provider.
// Everything here works on a normalised COPY of the text (see norm()); the user's original text and
// script are never altered or translated. Matched spans are mapped back to the original text so the
// deadline / amount phrases can be removed from the title. See docs/multilingual-voice/02-HEURISTIC-SPEC.md.
//
// The vocabulary tables come from the author's own knowledge and have NOT been reviewed by native speakers.
import {
  fromWall, toWall, wallAddDays, wallAt, wallDateString, wallEndOfMonth, wallNextWeekday, wallOf, wallYmd,
} from '../lib/timezone.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const L = '(?<![\\p{L}\\p{M}\\p{N}])';
const R = '(?![\\p{L}\\p{M}\\p{N}])';
const DEV = '[\\u0900-\\u097F]';

// ---------------------------------------------------------------------------
// Normalisation: Devanagari digits -> ASCII, nukta/chandrabindu/long-vowel/retroflex spelling variants folded,
// Latin lower-cased. Characters are only mapped 1:1 or dropped, so a map back to the original is kept.

const SUB = {
  'क़': 'क', 'ख़': 'ख', 'ग़': 'ग', 'ज़': 'ज', 'ड़': 'ड', 'ढ़': 'ढ', 'फ़': 'फ', 'य़': 'य',
  'ँ': 'ं', 'ू': 'ु', 'ी': 'ि', 'ई': 'इ', 'ऊ': 'उ', 'ळ': 'ल', 'ऱ': 'र',
};
function foldChar(ch) {
  if (ch === '़' || ch === '‌' || ch === '‍') return '';
  const c = ch.charCodeAt(0);
  if (c >= 0x966 && c <= 0x96f) return String(c - 0x966);
  return SUB[ch] ?? ch;
}
/** Folds Indic spelling variants only (used for the vocabulary written below). */
const fold = (str) => Array.from(str, foldChar).join('');
const rx = (src, flags = 'u') => new RegExp(fold(src), flags);

/** Replaces Devanagari digits only (same length), so indexes stay valid. */
export function digitsToAscii(text) {
  return String(text ?? '').replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
}

/** Normalised copy `s` of `text` plus `map[i]` = index in `text` of s[i]. */
export function norm(text) {
  let s = '';
  const map = [];
  for (let i = 0; i < text.length; i++) {
    let f = foldChar(text[i]);
    if (f === text[i]) {
      const lower = f.toLowerCase();
      if (lower.length === 1) f = lower;
    }
    for (const c of f) {
      s += c;
      map.push(i);
    }
  }
  return { s, map, orig: text };
}
const spanOf = (N, a, b) => [N.map[a], N.map[b - 1] + 1];

/** Longest text scanned for dates / amounts (keeps pathological number-word input cheap). Real sentences are far shorter. */
const MAX_SCAN = 1500;
const DEVANAGARI = /[ऀ-ॿ]/;
const ROMAN = /(?<![a-z])(?:aaj|parso|parson|udya|parva|subah|shaam|dopahar|raat|baje|vajta|vajata|jaldi|turant|zaroori|zaruri|din(?:on|o)?\s+(?:ke\s+baad|baad|me)|divasani|divsani)(?![a-z])/i;
/** True when the text is (partly) Devanagari or contains unambiguous romanised Hindi/Marathi time words. */
export const hasIndic = (text) => DEVANAGARI.test(text) || ROMAN.test(text);

// ---------------------------------------------------------------------------
// Number words 0-99 (index = value; variants separated by "/").

const HI = `शून्य/सिफर एक दो तीन चार पांच/पाँच/पाच छह/छः/छे/छै सात आठ नौ दस
ग्यारह/ग्यारा बारह/बारा तेरह/तेरा चौदह पंद्रह/पन्द्रह/पंद्रा सोलह सत्रह अठारह/अट्ठारह उन्नीस
बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस/अठाईस/अठ्ठाईस उनतीस/उन्तीस
तीस इकतीस/इकत्तीस बत्तीस तैंतीस/तेंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस/उन्तालीस/उनचालीस
चालीस इकतालीस बयालीस तैंतालीस/तिरालीस चौवालीस/चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास
पचास इक्यावन बावन तिरपन/तिरेपन चौवन पचपन छप्पन सत्तावन अट्ठावन/अठावन उनसठ
साठ इकसठ बासठ तिरसठ/तिरेसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर/उनहतर
सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी/उनासी
अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी/अठासी नवासी
नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे/अठानवे निन्यानवे/निन्यानबे`;

const MR = `शून्य एक दोन तीन चार पाच सहा सात आठ नऊ/नौ दहा
अकरा बारा तेरा चौदा पंधरा सोळा सतरा अठरा एकोणीस/एकोनीस/एकोणवीस
वीस एकवीस बावीस तेवीस चोवीस पंचवीस सव्वीस सत्तावीस अठ्ठावीस/अठावीस एकोणतीस/एकोनतीस/एकुणतीस
तीस एकतीस बत्तीस तेहतीस/तेहेतीस चौतीस पस्तीस छत्तीस सदतीस अडतीस एकोणचाळीस/एकोनचाळीस/एकुणचाळीस
चाळीस एक्केचाळीस/एकेचाळीस बेचाळीस त्रेचाळीस चव्वेचाळीस/चौवेचाळीस पंचेचाळीस सेहेचाळीस/सेहचाळीस सत्तेचाळीस अठ्ठेचाळीस एकोणपन्नास/एकुणपन्नास
पन्नास एक्कावन्न/एकावन्न बावन्न त्रेपन्न चौपन्न पंचावन्न छप्पन्न सत्तावन्न अठ्ठावन्न/अठावन्न एकोणसाठ/एकुणसाठ
साठ एकसष्ट बासष्ट त्रेसष्ट चौसष्ट पासष्ट सहासष्ट सदुसष्ट अडुसष्ट एकोणसत्तर/एकुणसत्तर
सत्तर एक्काहत्तर बाहत्तर/बहात्तर त्र्याहत्तर चौर्‍याहत्तर/चौऱ्याहत्तर पंचाहत्तर/पंच्याहत्तर शहात्तर/शाहत्तर सत्त्याहत्तर अठ्ठ्याहत्तर एकोणऐंशी/एकुणऐंशी
ऐंशी एक्क्याऐंशी ब्याऐंशी त्र्याऐंशी चौऱ्याऐंशी पंच्याऐंशी शहाऐंशी सत्त्याऐंशी अठ्ठ्याऐंशी एकोणनव्वद/एकुणनव्वद
नव्वद एक्क्याण्णव ब्याण्णव त्र्याण्णव चौऱ्याण्णव पंच्याण्णव शहाण्णव सत्त्याण्णव अठ्ठ्याण्णव नव्व्याण्णव/नव्याण्णव`;

// Romanised 1-12 (Hinglish typed in Latin letters).
const ROMAN_NUMBERS = {
  ek: 1, do: 2, don: 2, teen: 3, char: 4, paanch: 5, panch: 5, paach: 5, chhe: 6, chah: 6, saha: 6, saat: 7, aath: 8, nau: 9,
  das: 10, daha: 10, gyarah: 11, akra: 11, barah: 12, bara: 12,
};

const NUMBER_WORDS = new Map();
for (const table of [HI, MR]) {
  table.split(/\s+/).forEach((entry, value) => {
    for (const v of entry.split('/')) {
      NUMBER_WORDS.set(fold(v), value);
      // Marathi hundreds: दोनशे = 200, बाराशे = 1200 ...
      if (table === MR && value >= 1) NUMBER_WORDS.set(fold(`${v}शे`), value * 100);
    }
  });
}
NUMBER_WORDS.set(fold('शंभर'), 100);
for (const [w, v] of Object.entries(ROMAN_NUMBERS)) NUMBER_WORDS.set(w, v);

// Fractions: prefix + number ("साडेतीन", "सव्वा पाच", "पावणे सहा") and fixed words ("डेढ़", "ढाई").
const foldKeys = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [fold(k), v]));
const FRAC = foldKeys({ साडे: 0.5, साढे: 0.5, सवा: 0.25, सव्वा: 0.25, पावणे: -0.25, पौने: -0.25, पौन: -0.25 });
const FIXED = foldKeys({ डेढ: 1.5, दीड: 1.5, ढाई: 2.5, अढाई: 2.5, अडीच: 2.5, अढीच: 2.5 });
const MULTS = foldKeys({ हजार: 1e3, लाख: 1e5, करोड: 1e7, कोटी: 1e7, सौ: 100, शे: 100, hazaar: 1e3, hazar: 1e3, thousand: 1e3, lakhs: 1e5, lakh: 1e5, lac: 1e5, crore: 1e7 });
const byLength = (keys) => [...keys].sort((a, b) => b.length - a.length);
const alt = (keys) => byLength(keys).map(escapeRe).join('|');
const WORDS = alt(NUMBER_WORDS.keys());
const MSUF = '(?:ाचा|ाचे|ाची|ाचं|ांचा|ांचे|ांची|ांचं|ाने|ाला|ात)?';
const TOKEN = fold(
  `(?:${L}(?:${alt(Object.keys(FRAC))})(?:\\s*(?:${WORDS}))?${R}|${L}(?:${alt(Object.keys(FIXED))})${R}|${L}(?:${WORDS})${R}`
  + `|${L}(?:${alt(Object.keys(MULTS))})${MSUF}${R}|(?<![\\p{N}.,])\\d+(?:,\\d+)*(?:\\.\\d+)?)`,
);
const NUMEXPR = `${TOKEN}(?:\\s+${TOKEN})*`;
const TOKEN_G = new RegExp(TOKEN, 'gu');
const startsWithKey = (obj, tok) => byLength(Object.keys(obj)).find((k) => tok.startsWith(k));

/** Value of a normalised number expression ("पाच हजार", "साडेतीन", "1.5 लाख", "दो सौ पचास") → { value, hasMult }. */
export function evalNumber(span) {
  let total = 0;
  let cur = 0;
  let hasMult = false;
  for (const [tok] of span.matchAll(TOKEN_G)) {
    if (/^\d/.test(tok)) { cur += Number(tok.replace(/,/g, '')); continue; }
    const frac = startsWithKey(FRAC, tok);
    if (frac) {
      const rest = tok.slice(frac.length).trim();
      const d = FRAC[frac];
      cur += rest ? (NUMBER_WORDS.get(rest) ?? 0) + d : d === 0.25 ? 1.25 : d < 0 ? 0.75 : 0.5;
      continue;
    }
    if (tok in FIXED) { cur += FIXED[tok]; continue; }
    if (NUMBER_WORDS.has(tok)) { cur += NUMBER_WORDS.get(tok); continue; }
    const mk = startsWithKey(MULTS, tok);
    if (mk) {
      hasMult = true;
      if (MULTS[mk] === 100) cur = (cur || 1) * 100;
      else { total += (cur || 1) * MULTS[mk]; cur = 0; }
    }
  }
  return { value: Math.round((total + cur) * 100) / 100, hasMult };
}

// ---------------------------------------------------------------------------
// Amounts

const CUR_PRE = rx(`(?:₹|${L}रुपय${DEV}*|${L}रु\\.?|${L}rs\\.?|${L}inr)\\s*(${NUMEXPR})`, 'gu');
const CUR_POST = rx(`(${NUMEXPR})\\s*(?:₹|रुपय${DEV}*|रुपए|रु${R}|rs${R}|rupees?${R}|rupaye${R}|inr${R})`, 'gu');
const MULT_ONLY = rx(`(${NUMEXPR})`, 'gu');

/** Amount in Hindi/Marathi text → { amount, currency, confidence, match (original text), start, end } or null. */
export function parseIndicAmount(text) {
  text = String(text ?? '').slice(0, MAX_SCAN);
  const N = norm(text);
  const tries = [[CUR_PRE, 0.95, false], [CUR_POST, 0.93, false], [MULT_ONLY, 0.8, true]];
  for (const [re, confidence, needMult] of tries) {
    for (const m of N.s.matchAll(re)) {
      const { value, hasMult } = evalNumber(m[1]);
      if ((needMult && !hasMult) || !(value > 0) || value > 10_000_000) continue;
      const [a, b] = spanOf(N, m.index, m.index + m[0].length);
      return { amount: value, currency: needMult ? undefined : 'INR', confidence, match: text.slice(a, b), start: a, end: b, nstart: m.index, nend: m.index + m[0].length };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tense evidence (for past/future disambiguation of कल / परवा / परसों and weekdays)

const PAST = rx(`${L}(?:होतो|होती|होते|होतं|होता|केला|केली|केले|केलं|गेलो|गेले|गेली|गेला|आलो|आला|आली|भेटलो|भेटले|भेटली|झाला|झाली|झाले|झालं|दिला|दिली|दिले|दिलं|घेतला|घेतली|घेतले|घेतलं|बोललो|पाहिलं|पाहिले|पाठवला|पाठवली|पाठवले|खर्च\\s+केले|खर्च\\s+झाले|थी|था|थे|थीं|किया|किए|गया|गई|गयी|गए|गये|आया|आए|आये|मिला|मिली|मिले|दिया|खरीदा|खरीदी|भेजा|बोला|हुआ|हुई|हुए|बताया|खाया|चुकाया|चुकाए|tha|thi|kiya|gaya|gayi|aaya|mila|diya|hua|was|were|did|had|went|met|spent|paid|called)${R}`, 'u');
const FUTURE_INFINITIVES = 'करना|रखना|जाना|देना|लेना|भेजना|मिलना|बुलाना|बताना|आना|भरना|खरीदना|चुकाना|पूछना|बनाना|देखना|बोलना|लिखना|पढ़ना|सुनना|चलना|निकलना|पहुंचना|पहुँचना';
const FUTURE = rx(`${L}(?:ठेव|ठेवा|पाहिजे|पाहिजेत|हवे|हवी|हवं|भेटू|जाईन|करेन|करीन|करू|येईन|देईन|घेईन|भेटेन|पाठवा|पाठव|करा|बोलवा|बोलव|द्या|घ्या|आणा|आण|बघा|बघू|लागेल|लागतील|असेल|होईल|होतील|चाहिए|चाहिये|होगा|होगी|होंगे|पड़ेगा|करो|रखो|भेजो|करें|कीजिए|कीजिये|दीजिए|${FUTURE_INFINITIVES}|जाणार|करणार|देणार|घेणार|आणणार|बोलणार|होणार|येणार|पाहणार|भेटणार|will|shall|karna|rakhna|jana|dena|lena|karo|rakho|hoga|chahiye|need to|have to|must|should|remind)${R}|ाय(?:चं|चे|ची|चा)${R}|(?:ुंगा|ुंगी|ेगा|ेगी|ेंगे|ेंगी)${R}`, 'u');

/** 'past' | 'future' | null (no evidence or conflicting evidence). */
export function tenseOf(text) {
  const { s } = norm(String(text ?? ''));
  const past = PAST.test(s);
  const future = FUTURE.test(s);
  return past && !future ? 'past' : future && !past ? 'future' : null;
}
/** A sentence that is only about something still to do ("... द्यायचे आहेत", "... करना है"). */
export const isFutureObligation = (text) => tenseOf(text) === 'future';

// ---------------------------------------------------------------------------
// Date / time vocabulary

const WEEKDAYS = foldKeys({
  रविवार: 0, इतवार: 0, सोमवार: 1, मंगलवार: 2, मंगळवार: 2, बुधवार: 3, गुरुवार: 4, गुरूवार: 4, बृहस्पतिवार: 4, शुक्रवार: 5, शनिवार: 6,
  ravivar: 0, itwar: 0, somvar: 1, mangalvar: 2, budhvar: 3, guruvar: 4, shukravar: 5, shanivar: 6,
});
const MONTHS = foldKeys({
  जानेवारी: 1, जनवरी: 1, फेब्रुवारी: 2, फरवरी: 2, मार्च: 3, एप्रिल: 4, अप्रैल: 4, अप्रिल: 4, मई: 5, जून: 6, जुलै: 7, जुलाई: 7,
  ऑगस्ट: 8, अगस्त: 8, सप्टेंबर: 9, सितंबर: 9, सितम्बर: 9, ऑक्टोबर: 10, अक्टूबर: 10, अक्टोबर: 10, नोव्हेंबर: 11, नवंबर: 11, नवम्बर: 11,
  डिसेंबर: 12, दिसंबर: 12, दिसम्बर: 12,
});
const P_NEXT = 'पुढच्या|पुढचा|पुढची|पुढील|अगले|अगला|अगली|आगामी|next';
const P_LAST = 'गेल्या|मागच्या|मागील|पिछले|पिछला|पिछली|बीते|last';
const P_THIS = 'या|इस|ह्या|this';
const WEEKW = `(?:आठवड${DEV}*|हफ्त${DEV}*|सप्ताह${DEV}*|week${R})`;
const TAIL = '(?:पर्यंत)?(?:\\s+(?:तक|को)(?![\\p{L}\\p{M}\\p{N}]))?';
const EOM = rx(`${L}(?:महिन्याच्या\\s+(?:शेवटी|अखेरीस|शेवटपर्यंत)|महिन्याअखेर${DEV}*|महिनाअखेर${DEV}*|महीने\\s+के\\s+(?:अंत|आखिर|आखरी)(?:\\s+(?:तक|में|पर))?|माह\\s+के\\s+अंत(?:\\s+तक)?)`, 'u');
const EOW = rx(`${L}${WEEKW}(?:\\s*च्या|\\s+के)?\\s*(?:शेवटी|अखेर${DEV}*|अंत|आखिर|आखरी)(?:\\s+(?:तक|में|पर))?`, 'u');
const DAY_PATTERNS = [
  { re: rx(`${L}(?:(${P_NEXT}|${P_LAST}|${P_THIS})\\s+)?(${alt(Object.keys(WEEKDAYS))})(?:ी|ला|ाला|पर्यंत|तक|च्या|चा)?${R}(?:\\s+(?:तक|को|पर्यंत)${R})?`), kind: 'weekday' },
  { re: rx(`${L}(${P_NEXT}|${P_LAST}|${P_THIS})\\s+${WEEKW}`), kind: 'week' },
  { re: EOW, kind: 'week-end' },
  { re: EOM, kind: 'eom' },
  { re: rx(`${L}(?:आत्ताच|आत्ता|आता|अभी(?:\\s+के\\s+अभी)?)${R}`), kind: 'now' },
  { re: rx(`${L}(?:आज|आजच|aaj)${R}${TAIL}`), kind: 'today' },
  { re: rx(`${L}(?:उद्या|उद्याच|udya)${R}${TAIL}`), kind: 'tomorrow' },
  { re: rx(`${L}(?:काल|kaal)${R}${TAIL}`), kind: 'yesterday' },
  { re: rx(`${L}(${NUMEXPR})\\s*(?:दिवस(?:ांनंतर|ानंतर|ांनी|ा?नी|ा?त|ा?ंत)|दिन(?:ों|ो)?(?:\\s+के)?\\s+(?:बाद|में)|days?\\s+(?:later|after|from\\s+now)|divasani|divsani|din(?:on|o)?\\s+(?:ke\\s+baad|baad|me))${R}`), kind: 'relative-days' },
  { re: rx(`${L}(?:कल|kal)${R}${TAIL}`), kind: 'amb1' },
  { re: rx(`${L}(?:परवा|परसों|परसो|parva|parso|parson)${R}${TAIL}`), kind: 'amb2' },
  // 15 तारखेला · 15 तारीख को · पंधरा तारखेला · 15 ऑक्टोबर
  { re: rx(`${L}(\\d{1,2}|${NUMEXPR})\\s*(?:तारखेला|तारखेपर्यंत|तारखेच्या\\s+आधी|तारखे|तारीख(?:\\s+(?:को|तक))?|तारिख)(?:\\s+(${alt(Object.keys(MONTHS))})${R})?`), kind: 'dom' },
  { re: rx(`${L}(\\d{1,2})\\s*(${alt(Object.keys(MONTHS))})(?:ला|पर्यंत|को|तक)?${R}`), kind: 'dom-month' },
];

const PARTS = [
  { hour: 9, part: 'morning', re: rx(`${L}(?:सकाळ(?:ी|ची|चा|चे|चं|च्या)?|सुबह|सवेरे|morning|subah)${R}(?:\\s+(?:को|में))?`) },
  { hour: 14, part: 'afternoon', re: rx(`${L}(?:दुपार(?:ी|ची|चा|चे|चं|च्या)?|दोपहर|afternoon|dopahar)${R}(?:\\s+(?:को|में))?`) },
  { hour: 18, part: 'evening', re: rx(`${L}(?:संध्याकाळ(?:ी|ची|चा|चे|चं|च्या)?|सायंकाळ(?:ी|ची|चा)?|शाम|evening|shaam)${R}(?:\\s+(?:को|में|के\\s+समय))?`) },
  { hour: 21, part: 'night', re: rx(`${L}(?:रात्री|रात्र|रात|night|raat)${R}(?:\\s+(?:को|में))?`) },
];
const PART_ANY = `(?:${PARTS.map((p) => p.re.source).join('|')})`;
const CLOCK_WORD = "(?:वाजता|वाजे(?:पर्यंत)?|वाजले|बजे(?:\\s+तक)?|baje|vajta|vajata|o'?clock)";
const NOT_MONEY = /^\s*(?:रुपय|रुपए|रु[\s.]|₹|rs\b|तारी|%)/u;
const CLOCKS = [
  // 10 वाजता · 10:30 बजे · दहा वाजता · साडेचार वाजता
  { re: rx(`(?<![\\p{N}:.,])(?:(\\d{1,2})[:.](\\d{2})|(${NUMEXPR}))\\s*${CLOCK_WORD}`, 'gu') },
  // 5pm · 5:30 pm
  { re: rx('(?<![\\p{N}:.,])(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)(?![a-z])', 'gu'), meridiem: true },
  // संध्याकाळी 5 · evening 6 (no "वाजता"; the part of day is its own span)
  { re: rx(`(?<=${PART_ANY}\\s+)(?:(\\d{1,2})[:.](\\d{2})|(${NUMEXPR}))(?![\\p{N}])`, 'gu'), afterPart: true },
  // 17:30 · at 5
  { re: rx('(?<![\\p{N}:.,])(?:at\\s+(\\d{1,2})(?![\\d:])|(\\d{1,2}):(\\d{2})(?![\\d:]))(?:-?ला)?', 'gu'), plain: true },
];

function findClock(N, blocked) {
  const found = [];
  for (const c of CLOCKS) {
    for (const m of N.s.matchAll(c.re)) {
      let h; let min = 0; let meridiem;
      if (c.meridiem) { h = +m[1]; min = +(m[2] ?? 0); meridiem = m[3][0]; }
      else if (c.plain) { h = +(m[1] ?? m[2]); min = +(m[3] ?? 0); }
      else if (m[1] !== undefined) { h = +m[1]; min = +m[2]; }
      else {
        const { value, hasMult } = evalNumber(m[3]);
        if (hasMult || value < 0 || value >= 24.01) continue;
        h = Math.floor(value);
        min = Math.round((value - h) * 60);
      }
      const start = m.index; const end = start + m[0].length;
      if (h > 24 || min > 59 || (meridiem && (h < 1 || h > 12))) continue;
      if (c.afterPart && (h > 12 || NOT_MONEY.test(N.s.slice(end)))) continue;
      if (blocked.some(([x, y]) => start < y && end > x)) continue;
      found.push({ h, min, meridiem, start, end });
    }
  }
  found.sort((x, y) => x.start - y.start || y.end - x.end);
  return found[0] ?? null;
}

/** 24h clock hour (may exceed 23 for "after midnight" night readings) given the part of day / am-pm. */
function to24(h, part, meridiem) {
  if (meridiem) return { hour: meridiem === 'a' ? (h === 12 ? 0 : h) : (h < 12 ? h + 12 : h) };
  if (h > 12 || h === 0) return { hour: h };
  if (part === 'afternoon' || part === 'evening') return { hour: h < 12 ? h + 12 : h };
  if (part === 'night') return { hour: h === 12 ? 24 : h >= 6 ? h + 12 : h + 24 };
  if (part === 'morning') return { hour: h };
  // No part of day: 1-6 is read as afternoon/evening (lower confidence), 7-12 as written.
  return h <= 6 ? { hour: h + 12, guessed: true } : { hour: h };
}

function findPart(N, clock, blocked) {
  const found = [];
  for (const p of PARTS) {
    for (const m of N.s.matchAll(new RegExp(p.re.source, 'gu'))) {
      const start = m.index; const end = start + m[0].length;
      if (!blocked.some(([x, y]) => start < y && end > x)) found.push({ ...p, start, end });
    }
  }
  if (!found.length) return null;
  if (!clock) return found.sort((x, y) => x.start - y.start)[0];
  const dist = (p) => (p.end <= clock.start ? clock.start - p.end : p.start >= clock.end ? p.start - clock.end + 0.5 : 0);
  return found.sort((x, y) => dist(x) - dist(y))[0];
}

function findDay(N, blocked) {
  const found = [];
  for (const d of DAY_PATTERNS) {
    for (const m of N.s.matchAll(new RegExp(d.re.source, 'gu'))) {
      const start = m.index; const end = start + m[0].length;
      if (blocked.some(([x, y]) => start < y && end > x)) continue;
      found.push({ kind: d.kind, m, start, end });
    }
  }
  found.sort((x, y) => x.start - y.start || y.end - x.end);
  return found[0] ?? null;
}

const prefixKind = (p) => (!p ? 'plain' : new RegExp(`^(?:${fold(P_NEXT)})$`).test(p) ? 'next' : new RegExp(`^(?:${fold(P_LAST)})$`).test(p) ? 'last' : 'this');

/** Scans text for Indic/mixed date-time words. → null or { day, clock, part, spans (original indexes), N }. */
function scan(text) {
  text = text.slice(0, MAX_SCAN);
  const N = norm(text);
  const amount = parseIndicAmount(text);
  const blocked = amount ? [[amount.nstart, amount.nend]] : [];
  const day = findDay(N, blocked);
  const clock = findClock(N, blocked);
  const part = findPart(N, clock, blocked);
  if (!day && !clock && !part) return null;
  return { day, clock, part, N };
}

export function hasIndicDayPhrase(text) {
  return !!scan(String(text ?? ''))?.day;
}

// ---------------------------------------------------------------------------
// Resolution

/** Day descriptor → { day (wall midnight), past, conf, phrase?, ambiguous? } | { instant } relative to wallRef. */
function resolveDay(d, wallRef, ref, mode, tense) {
  const today = wallAt(wallRef, 0);
  const task = mode === 'task';
  switch (d.kind) {
    case 'today': return { day: today, conf: 0.8 };
    case 'tomorrow': return { day: wallAddDays(today, 1), conf: 0.8 };
    case 'yesterday': return { day: wallAddDays(today, -1), conf: 0.8, past: true };
    case 'relative-days': {
      const days = evalNumber(d.m[1]).value;
      return Number.isInteger(days) && days > 0 && days <= 365 ? { day: wallAddDays(today, days), conf: 0.88 } : null;
    }
    case 'now': return { instant: ref, conf: 0.7 };
    case 'amb1':
    case 'amb2': {
      const mag = d.kind === 'amb1' ? 1 : 2;
      const fut = wallAddDays(today, mag);
      const pst = wallAddDays(today, -mag);
      const names = mag === 1 ? ['Tomorrow', 'Yesterday'] : ['Day after tomorrow', 'Day before yesterday'];
      if (tense === 'past') return { day: pst, conf: 0.8, past: true };
      if (tense === 'future') return { day: fut, conf: 0.8 };
      const primary = task ? fut : pst;
      return {
        day: primary, conf: 0.55, past: !task,
        ambiguous: [{ label: `${names[0]} (${wallDateString(fut)})`, day: fut }, { label: `${names[1]} (${wallDateString(pst)})`, day: pst }].sort((x, y) => x.day - y.day),
      };
    }
    case 'weekday': {
      const wd = WEEKDAYS[d.m[2]];
      const pk = prefixKind(d.m[1]);
      const dow = wallRef.getUTCDay();
      const back = wallAddDays(today, -(((dow - wd + 7) % 7) || 7));
      if (pk === 'last' || (pk === 'plain' && tense === 'past') || (!task && pk === 'plain')) return { day: back, conf: 0.84, past: true };
      if (pk === 'next') {
        // Same convention as the English path: "next Friday" is the Friday of next calendar week, but genuinely ambiguous.
        const nextMonday = wallAddDays(today, 7 - ((dow + 6) % 7));
        const wall = wallAddDays(nextMonday, (wd + 6) % 7);
        const earlier = wallAddDays(wall, -7);
        const other = earlier > today ? earlier : wallAddDays(wall, 7);
        const [x, y] = [wall, other].sort((p, q) => p - q);
        return { day: wall, conf: 0.55, ambiguous: [{ label: `This coming (${wallDateString(x)})`, day: x }, { label: `The week after (${wallDateString(y)})`, day: y }] };
      }
      return { day: pk === 'this' ? wallAddDays(today, (wd - dow + 7) % 7) : wallNextWeekday(today, wd), conf: 0.84 };
    }
    case 'week': {
      const pk = prefixKind(d.m[1]);
      if (pk === 'last') return { day: wallAddDays(today, -7), conf: 0.6, past: true, fixedHour: 18, phrase: 'last week' };
      if (pk === 'next') return { day: wallAddDays(today, 7), conf: 0.6, fixedHour: 18, phrase: 'next week' };
      return { day: wallNextWeekday(today, 5), conf: 0.78, fixedHour: 18, phrase: 'end of week' };
    }
    case 'week-end': return { day: wallNextWeekday(today, 5), conf: 0.78, fixedHour: 18, phrase: 'end of week' };
    case 'eom': return { day: wallEndOfMonth(wallRef), conf: 0.82, fixedHour: 18, phrase: 'end of month' };
    default: { // dom, dom-month
      const raw = d.m[1];
      const dayNum = /^\d+$/.test(raw) ? +raw : evalNumber(raw).value;
      const month = MONTHS[d.m[2] ?? ''];
      if (!(dayNum >= 1 && dayNum <= 31)) return null;
      const y = wallRef.getUTCFullYear(); const mo = wallRef.getUTCMonth() + 1;
      const valid = (yy, mm) => wallOf(yy, mm, dayNum).getUTCDate() === dayNum;
      const cands = [];
      if (month) for (const dy of [-1, 0, 1]) cands.push([y + dy, month]);
      else for (const dm of [-1, 0, 1, 2]) cands.push([y + Math.floor((mo - 1 + dm) / 12), ((mo - 1 + dm + 12) % 12) + 1]);
      const dates = cands.filter(([yy, mm]) => valid(yy, mm)).map(([yy, mm]) => wallOf(yy, mm, dayNum));
      const day = task ? dates.find((x) => x >= today) : [...dates].reverse().find((x) => x <= today);
      if (!day) return null;
      return { day, conf: month ? 0.9 : 0.8 };
    }
  }
}

/** Collapses spans (original indexes) into original-text phrases; adjacent spans (whitespace gap) merge. */
function phrasesOf(text, spans) {
  const sorted = spans.filter(Boolean).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const sp of sorted) {
    const last = merged[merged.length - 1];
    if (last && /^\s*$/.test(text.slice(last[1], sp[0]))) last[1] = Math.max(last[1], sp[1]);
    else merged.push([...sp]);
  }
  return merged.map(([a, b]) => text.slice(a, b).trim().replace(/\s+/g, ' '));
}

/**
 * Deadline from Indic / mixed text. `english(maskedText)` is the existing English resolver, run on a copy of the
 * text where the Indic phrases are blanked out (so English words in the same sentence still count).
 * Returns the contract deadline object (+ `strip`: array of phrases to remove from the title), or null
 * when this text has nothing for us (the caller then falls back to the plain English path).
 */
export function resolveIndicDeadline(text, ref, tz, english, mode = 'task') {
  const w = scan(text);
  if (!w) return null;
  const { N, day, clock, part } = w;
  const wallRef = toWall(ref, tz);
  const iso = (wall) => fromWall(wall, tz).toISOString();
  const tense = tenseOf(text);
  const spans = [];
  const useSpan = (o) => o && spans.push(spanOf(N, o.start, o.end));

  let r = day ? resolveDay(day, wallRef, ref, mode, tense) : null;
  if (day && !r) return { confidence: 0, ambiguous: false };
  let fromEnglish = null;
  if (!r) {
    // No Indic day word: the day may be an English one in the same sentence ("Friday सकाळी 10 वाजता").
    const masked = digitsToAscii(text).split('');
    for (const o of [clock, part]) if (o) { const [a, b] = spanOf(N, o.start, o.end); masked.fill(' ', a, b); }
    const maskedText = masked.join('');
    const e = english(maskedText);
    if (e.value) {
      fromEnglish = { e, at: maskedText.indexOf(e.strip ?? '\u0000') };
      r = { day: wallAt(toWall(new Date(e.value), tz), 0), conf: e.confidence, englishAlternatives: e.alternatives, ambiguous: null };
    } else if (clock) {
      // A bare clock time: the next time that clock reads that.
      r = { bare: true, conf: 0.7 };
    } else return null;
  }
  if (r.past && mode === 'task') return { confidence: 0, ambiguous: false };

  const partUsed = part && !r.fixedHour ? part : null;
  const hm = clock ? to24(clock.h, partUsed?.part, clock.meridiem) : null;
  const hour = hm ? hm.hour : partUsed ? partUsed.hour : (r.fixedHour ?? 18);
  const min = hm ? clock.min : 0;
  const timed = hm || partUsed;
  const at = (d) => wallAt(d, hour, min);

  if (r.bare) {
    let wall = at(wallAt(wallRef, 0));
    if (fromWall(wall, tz) <= ref) wall = at(wallAddDays(wallAt(wallRef, 0), 1));
    r.day = wallAt(wall, 0);
  }
  useSpan(day); useSpan(clock); useSpan(partUsed);
  if (fromEnglish && fromEnglish.at >= 0) spans.push([fromEnglish.at, fromEnglish.at + fromEnglish.e.strip.length]);
  const phrases = phrasesOf(text, spans);
  const out = { phrase: r.phrase ?? phrases.join(' '), ambiguous: false, strip: phrases };

  if (r.instant) return { ...out, value: (clock ? fromWall(at(wallAt(wallRef, 0)), tz) : r.instant).toISOString(), confidence: clock ? 0.8 : r.conf };
  if (r.ambiguous || r.englishAlternatives) {
    const alts = r.ambiguous ?? r.englishAlternatives.map((a) => ({ label: a.label, day: wallAt(toWall(new Date(a.value), tz), 0) }));
    return { ...out, value: iso(at(r.day)), confidence: 0.55, ambiguous: true, alternatives: alts.map((a) => ({ label: a.label, value: iso(at(a.day)) })) };
  }
  let confidence = r.conf + (clock && hm ? 0.08 : 0) - (hm?.guessed ? 0.1 : 0);
  if (r.fixedHour) confidence = r.conf;
  if (fromEnglish && !timed) return null;
  return { ...out, value: iso(at(r.day)), confidence: Math.round(Math.min(confidence, 0.95) * 100) / 100 };
}

/** Day an expense was spent (YYYY-MM-DD in tz) from Indic text, or null. `strip` is a RegExp for the description. */
export function indicSpentOn(text, ref, tz) {
  const w = scan(text);
  if (!w?.day) return null;
  const wallRef = toWall(ref, tz);
  const r = resolveDay(w.day, wallRef, ref, 'spent', tenseOf(text));
  if (!r) return null;
  const spans = [spanOf(w.N, w.day.start, w.day.end)];
  if (w.part) spans.push(spanOf(w.N, w.part.start, w.part.end));
  const strip = new RegExp(phrasesOf(text, spans).map(escapeRe).join('|'), 'g');
  const day = r.instant ? wallAt(wallRef, 0) : r.day;
  if (day > wallAddDays(wallAt(wallRef, 0), 1)) return { value: wallYmd(wallRef), confidence: 0.6, strip };
  const confidence = r.ambiguous ? 0.55 : Math.round(Math.min(r.conf + 0.08, 0.92) * 100) / 100;
  return { value: wallYmd(day), confidence, strip };
}

// ---------------------------------------------------------------------------
// Priority

const LOW = rx(`${L}(?:घाई\\s+नाही|जल्दी\\s+नहीं|जल्दबाजी\\s+नहीं|कोई\\s+जल्दी\\s+नहीं|निवांत|आराम\\s+से|फुरसत\\s+से|जब\\s+(?:टाइम|समय)\\s+मिले|जेव्हा\\s+वेळ\\s+मिळेल)${R}`);
const HIGH_STRONG = rx(`${L}(?:लगेच|तातडीने|तातडीचं|तातडीचे|तातडीचा|तातडीची|तातडी|तुरंत|फौरन|ताबडतोब|अर्जंट|अर्जेंट|अर्जन्ट|(?:बहुत|अत्यंत|अतिशय)\\s+(?:जरूरी|महत्त्वाचं|महत्वाचं|महत्वपूर्ण)(?:\\s+(?:है|आहे|हैं|आहेत))?|आत्ताच|turant)${R}`);
const HIGH_MEDIUM = rx(`${L}(?:लवकर|जल्दी|जरूरी|महत्त्वाचं|महत्वाचं|महत्वपूर्ण|jaldi|zaroori|zaruri)${R}`);

/** → { value, confidence, strips (original phrases to drop from the title) } or null. */
export function indicPriority(text) {
  const N = norm(String(text ?? ''));
  for (const [re, value, confidence, strip] of [[LOW, 'low', 0.85, true], [HIGH_STRONG, 'high', 0.92, true], [HIGH_MEDIUM, 'high', 0.7, false]]) {
    const m = N.s.match(re);
    if (m) {
      const [a, b] = spanOf(N, m.index, m.index + m[0].length);
      return { value, confidence, strips: strip ? [text.slice(a, b)] : [] };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Title helpers

/** Removes whole-word phrases from `t` (original text) and tidies the leftovers. */
export function removePhrases(t, phrases) {
  let out = t;
  for (const p of phrases) {
    if (!p) continue;
    out = out.replace(new RegExp(`${L}${escapeRe(p).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{M}\\p{N}])`, 'u'), ' ');
  }
  return out.replace(/(?:\s*,){2,}/g, ',').replace(/\s+,/g, ',').replace(/^[\s,;.।]+/, '').replace(/\s{2,}/g, ' ').trim();
}

export const INDIC_FILLER = /^(?:अरे|अच्छा|हां|हाँ|हं|ठीक है|ठीक आहे|तर|मग|प्लीज|कृपया|और फिर|आणि मग|फिर|तसेच|और|आणि)[,\s]+/;
export const INDIC_SPLIT = '।\\s*|\\s+(?:आणि मग|और फिर|तसेच|त्यानंतर|इसके बाद|उसके बाद|साथ ही|याशिवाय|इसके अलावा)\\s+';
export const INDIC_SMALL_TALK = /^(?:धन्यवाद|शुक्रिया|आभारी|नमस्कार|नमस्ते|बस इतना|बस इतनाच|एवढंच|इतकंच)(?![\p{L}\p{M}])/u;

// ---------------------------------------------------------------------------
// Expense helpers

const EXPENSE_CUE = rx(`${L}(?:खर्च|खरचा|खरेदी|खरीद|चुकाए|चुकाया|चुकवल)`);
export const indicExpenseCue = (text) => EXPENSE_CUE.test(norm(String(text ?? '')).s);

export const INDIC_EXPENSE_NOISE = rx(`${L}(?:खर्च|खरचा|खर्चा)(?:\\s+(?:केले|केला|केली|झाले|झाला|किया|किए|हुए|हुआ))?${R}|${L}खरीद(?:ा|े|ी)${R}|${L}खरेदी\\s+(?:केली|केले|केला)${R}`, 'gu');

const EXPENSE_WORDS = [
  ['fuel', ['पेट्रोल', 'डिझेल', 'डीजल', 'इंधन', 'ईंधन', 'सीएनजी']],
  ['travel', ['टॅक्सी', 'टैक्सी', 'कॅब', 'कैब', 'रिक्षा', 'रिक्शा', 'ऑटो', 'ट्रेन', 'बस', 'प्रवास', 'यात्रा', 'टोल', 'पार्किंग', 'फ्लाइट', 'विमान', 'मेट्रो', 'तिकीट', 'टिकट']],
  ['client', ['क्लाइंट', 'ग्राहक']],
  ['food', ['जेवण', 'खाना', 'नाश्ता', 'चहा', 'चाय', 'कॉफी', 'कॉफ़ी', 'लंच', 'डिनर', 'नाश्ते', 'जेवणा']],
  ['medical', ['औषध', 'दवा', 'दवाई', 'डॉक्टर', 'दवाखाना', 'अस्पताल', 'रुग्णालय', 'हॉस्पिटल']],
  ['utilities', ['वीज', 'बिजली', 'इंटरनेट', 'रिचार्ज', 'भाडे', 'किराया', 'पाणी बिल']],
  ['office', ['स्टेशनरी', 'प्रिंटर', 'ऑफिस', 'ऑफ़िस', 'कुरिअर', 'कूरियर', 'झेरॉक्स']],
  ['shopping', ['कपडे', 'कपड़े', 'शॉपिंग', 'किराणा', 'गिफ्ट', 'खरेदी', 'खरीदारी']],
].map(([cat, words]) => [cat, words.map((x) => norm(x).s)]);

/** → { value, confidence } or null (only matches Devanagari keywords; prefix match so Marathi suffixes still hit). */
export function indicExpenseCategory(text) {
  const { s } = norm(String(text ?? ''));
  for (const [category, words] of EXPENSE_WORDS) {
    const hits = words.filter((w) => new RegExp(`${L}${escapeRe(w)}`, 'u').test(s)).length;
    if (hits) return { value: category, confidence: Math.min(0.7 + hits * 0.1, 0.9) };
  }
  return null;
}

export const INDIC_PAYMENT_METHODS = [
  [/(?:रोख|कॅश|कैश|नकद)/, 'Cash'],
  [/(?:यूपीआय|यूपीआई|गुगल\s*पे|गूगल\s*पे|फोन\s*पे|पेटीएम)/, 'UPI'],
  [/क्रेडिट\s*कार्ड/, 'Credit card'],
  [/डेबिट\s*कार्ड/, 'Debit card'],
  [/कार्ड/, 'Card'],
];

/** Extra category keywords (substring match, like the English lists). */
export const INDIC_CATEGORY_KEYWORDS = {
  FIN: ['पेमेंट', 'भुगतान', 'इन्वॉइस', 'चालान', 'बिल'],
  SALES: ['क्लाइंट', 'ग्राहक'],
  HR: ['मुलाखत', 'इंटरव्यू', 'भर्ती'],
};
