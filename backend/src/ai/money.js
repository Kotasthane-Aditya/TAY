// Money vocabulary for the heuristic provider: is a sentence about money RECEIVED (income) or SPENT (expense), is it a thing
// still to do ("I will pay X by Friday" is a task, not an expense), does it belong to the person or to their organisation,
// and amounts written in the other Indian scripts.
//
// Languages: English (+ Hinglish typed in Latin letters), Hindi, Marathi (Devanagari), Gujarati, Bengali, Tamil, Telugu,
// Kannada, Malayalam, Punjabi (Gurmukhi) and Urdu. Words are matched on whole words (a language's glued-on endings are allowed
// after the stem). The vocabulary tables are the author's own and have NOT been reviewed by native speakers.
// Exports are pure functions over a sentence; the heuristic provider decides what to do with the answers.
import { asciiDigits } from './celebration.js';

const L = '(?<![\\p{L}\\p{M}\\p{N}])';
const R = '(?![\\p{L}\\p{M}\\p{N}])';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (words) => [...words].sort((a, b) => b.length - a.length).map(esc).join('|');
/** Whole Latin words / phrases. */
const latin = (words) => new RegExp(`${L}(?:${alt(words)})${R}`, 'iu');
/** Native-script stems: a word may carry a glued ending, so only the start is anchored. */
// A stem may lose its final virama when the language glues an ending on ("வாடிக்கையாளர்" → "வாடிக்கையாளரிடம்").
const VIRAMA_END = /[्্੍્்్್്]$/u;
const native = (words) => new RegExp(`${L}(?:${alt(words.map((w) => w.normalize('NFC').replace(VIRAMA_END, '')))})`, 'u');
const nfc = (t) => String(t ?? '').normalize('NFC');
const norm = (t) => nfc(t).replace(/[​-‍⁠﻿]/g, '');

// ---------------------------------------------------------------------------
// Still to do, not done: "I will pay 5000 by Friday", "pay the electricity bill tomorrow", "remind me to collect 2000"

/** Always a thing still to do, whatever else the sentence says ("I will pay", "need to collect", "remind me", "yet to receive"). */
const STRONG_MODAL = new RegExp(
  `${L}(?:will|won't|wont|shall|going to|gonna|need(?:s)? to|have to|has to|got to|must|should|supposed to|remind me|reminder|remember to|don't forget|dont forget|yet to|planning to|plan to|want to|wants to|about to|to be paid|to be received)${R}|'ll${R}`,
  'iu',
);
/** Hints at the future or at waiting; a sentence that also says it already happened ("received ... pending GST") is still done. */
const FUTURE_MODAL = new RegExp(`${L}(?:due (?:on|by|tomorrow|today)|expected|expecting|pending|awaiting|waiting|outstanding|overdue)${R}`, 'iu');
const IMPERATIVE_START = /^(?:(?:please|kindly|also|and|then|so|ok|okay|hey)[,\s]+)*(?:pay|send|transfer|collect|remit|settle|clear|buy|book|renew|order|purchase|recharge|deposit|invoice|bill|charge|reimburse|refund|chase|ask|request|get|arrange|raise|submit|file|prepare|process|issue|initiate|approve|verify|check|track|reconcile|calculate|claim|apply|call|email|follow|remind|wish)\b/i;
const DAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun';
const FUTURE_TIME = new RegExp(
  `${L}(?:tomorrow|tonight|day after tomorrow|next\\s+(?:week|month|year|${DAYS})|by\\s+(?:${DAYS}|eod|end of|tomorrow|next)|this\\s+(?:week|month|weekend|evening|afternoon)|in\\s+\\d+\\s+(?:days?|weeks?|hours?|months?)|on\\s+(?:${DAYS})|upcoming|coming)${R}`,
  'iu',
);
const PAST_VERB = /\b(?:spent|paid|received|got|earned|bought|purchased|credited|deposited|sold|gave|cost|collected|came|had|sent me|transferred|mila|mile|mili|kharch|kharcha)\b/i;

/** Roman-script Hinglish "will" markers: "kal 500 dena hai", "milenge". */
const ROMAN_FUTURE = /(?<![a-z])(?:dena hai|dene hain|dena h|bharna hai|chukana hai|chukane hain|milenge|milega|milegi|aayenge|aayega|bhejna hai|dunga|dungi|denge|karna hai|karne hain|lena hai|lene hain)(?![a-z])/i;

// Native scripts: obligations and futures ("must pay", "will receive"), Devanagari ones live in indic.js (isFutureObligation).
const NATIVE_FUTURE = native([
  // Hindi / Marathi (a few more than indic.js carries, for income)
  'मिलेंगे', 'मिलेगा', 'मिलेगी', 'मिळतील', 'मिळेल', 'मिळणार', 'आएंगे', 'आयेंगे', 'आएगा', 'होंगे', 'होणार', 'चाहिए', 'पाहिजे', 'देने हैं', 'देना है', 'द्यायचे', 'द्यायचा', 'द्यायची',
  // Gujarati
  'ચૂકવવાના', 'આપવાના', 'ચૂકવવા પડશે', 'મળશે', 'આવશે', 'જોઈએ', 'કરવાનું',
  // Bengali
  'দিতে হবে', 'পেতে হবে', 'পাব', 'পাবো', 'দেব', 'দেবো', 'হবে', 'লাগবে',
  // Tamil
  'வேண்டும்', 'செலுத்துவேன்', 'கொடுப்பேன்', 'கிடைக்கும்', 'வரும்', 'தரவேண்டும்', 'செலுத்த',
  // Telugu
  'చెల్లించాలి', 'ఇవ్వాలి', 'చెల్లిస్తాను', 'ఇస్తాను', 'వస్తుంది', 'వస్తాయి', 'రావాలి', 'కావాలి',
  // Kannada
  'ಬೇಕು', 'ಪಾವತಿಸಬೇಕು', 'ಪಾವತಿಸುತ್ತೇನೆ', 'ಕೊಡುತ್ತೇನೆ', 'ಬರುತ್ತದೆ', 'ಸಿಗುತ್ತದೆ', 'ಕೊಡಬೇಕು',
  // Malayalam
  'വേണം', 'അടയ്ക്കണം', 'നൽകണം', 'അടയ്ക്കും', 'കിട്ടും', 'വരും', 'ലഭിക്കും',
  // Punjabi
  'ਦੇਣਾ ਹੈ', 'ਦੇਣੇ ਹਨ', 'ਚਾਹੀਦਾ', 'ਚਾਹੀਦੇ', 'ਮਿਲਣਗੇ', 'ਮਿਲੇਗਾ', 'ਹੋਵੇਗਾ', 'ਦੇਵਾਂਗਾ', 'ਦਿਆਂਗਾ',
  // Urdu
  'دینا ہے', 'دینے ہیں', 'چاہیے', 'چاہئے', 'ہوگا', 'ملیں گے', 'ملے گا', 'ملے گی', 'دوں گا', 'دوں گی', 'آئیں گے',
]);

/**
 * True when the sentence is something to do or something expected, not something that already happened.
 */
export function isFutureAsk(text) {
  const t = norm(text).trim();
  if (!t) return false;
  if (STRONG_MODAL.test(t) || ROMAN_FUTURE.test(t) || NATIVE_FUTURE.test(t)) return true;
  if (PAST_VERB.test(t)) return false;
  return FUTURE_MODAL.test(t) || IMPERATIVE_START.test(t) || FUTURE_TIME.test(t);
}

// ---------------------------------------------------------------------------
// Income vs expense

/** Money received: always income when said with a verb ("received", "credited", "got paid", "sold ... for"). */
const INCOME_STRONG = latin([
  'received', 'receive', 'receives', 'receiving', 'credited', 'credit', 'deposited', 'earned', 'earn', 'earns', 'came in', 'came into', 'payment received',
  'got paid', 'paid me', 'pays me', 'paid us', 'gave me', 'gives me', 'sent me', 'transferred to me', 'transferred to my account', 'refunded', 'sold',
  'cashback', 'cash back', 'dividend', 'dividends', 'stipend', 'commission', 'bonus', 'royalty', 'royalties', 'pocket money',
  // Hinglish
  'mile', 'mila', 'mili', 'mujhe mile', 'jama hue', 'jama hua', 'jama ho gaye', 'kamaye', 'kamaya', 'kamai', 'tankhwah', 'tankhwa', 'pagar', 'salary aayi', 'salary aaya',
]);
/** "got a refund / salary / payment ..." */
const GOT_INCOME = /\bgot\s+(?:a\s+|an\s+|my\s+|the\s+|some\s+)?(?:payment|refund|salary|bonus|cashback|money|amount|cheque|check|advance|dividend|stipend|commission|rent|interest|pension|reimbursement)\b/i;
/** Income nouns: income when no spending verb sits next to them ("salary of 50,000", "rent income 15000"). */
const INCOME_NOUN = latin(['salary', 'salaries', 'payslip', 'income', 'wages', 'pension', 'revenue', 'refund', 'reimbursement', 'interest income', 'rental income', 'rent income', 'earnings', 'profit']);
const EXPENSE_VERB = latin(['spent', 'spend', 'spending', 'paid', 'pay', 'pays', 'bought', 'buy', 'purchased', 'gave', 'give', 'donated', 'disbursed', 'distributed', 'settled', 'recharged', 'invested', 'lent']);
/** "paid ... to X", "paid back", "returned": money going out even though a strong income word is near it. */
const MONEY_OUT = /\b(?:paid\s+(?:back|to|for|off)|pay\s+back|returned\s+(?:the\s+)?(?:money|amount|loan)|repaid|gave\s+(?:back|to)|sent\s+to|transferred\s+to\s+(?!me\b|my\b))\b/i;
/** About expecting money, not having it. */
const EXPECTING = /\b(?:request(?:ed|ing)?|apply(?:ing)?|applied|claim(?:ing)?|chase|chasing|ask(?:ed|ing)?\s+for|follow(?:ing)?\s*up|pending|due|expected|awaiting|waiting)\b/i;

const INCOME_NATIVE = native([
  // Hindi / Marathi (Devanagari)
  'मिले', 'मिला', 'मिली', 'मिळाले', 'मिळाला', 'मिळाली', 'मिळालेले', 'जमा', 'क्रेडिट', 'कमाए', 'कमाया', 'कमावले', 'कमवले', 'कमाई', 'कमाइ', 'पगार', 'तनख्वाह', 'तनखा', 'तनख़्वाह', 'वेतन', 'सैलरी', 'सॅलरी', 'आमदनी', 'आमदानी', 'उत्पन्न', 'मिळकत', 'प्राप्त', 'रिफंड', 'परतावा', 'बोनस', 'लाभांश', 'डिविडेंड', 'कमिशन', 'कमीशन', 'मानधन', 'पेंशन', 'पेन्शन',
  // Gujarati
  'મળ્યા', 'મળ્યું', 'મળી', 'મળેલ', 'જમા', 'પગાર', 'કમાયા', 'કમાણી', 'આવક', 'રિફંડ', 'બોનસ', 'કમિશન',
  // Bengali
  'পেয়েছি', 'পেলাম', 'পেয়েছে', 'জমা', 'বেতন', 'আয়', 'উপার্জন', 'রোজগার', 'রিফান্ড', 'বোনাস', 'এসেছে', 'কমিশন',
  // Tamil
  'கிடைத்தது', 'கிடைத்தன', 'பெற்றேன்', 'பெற்றோம்', 'வந்தது', 'வரவு', 'சம்பளம்', 'வருமானம்', 'சம்பாதித்தேன்', 'ரீஃபண்ட்', 'கிரெடிட்', 'போனஸ்', 'கமிஷன்', 'ஊதியம்',
  // Telugu
  'వచ్చింది', 'వచ్చాయి', 'అందింది', 'అందాయి', 'జీతం', 'ఆదాయం', 'జమ', 'సంపాదించాను', 'సంపాదన', 'రిఫండ్', 'బోనస్', 'కమీషన్',
  // Kannada
  'ಬಂತು', 'ಬಂದಿದೆ', 'ಬಂದವು', 'ಸಿಕ್ಕಿತು', 'ಸಿಕ್ಕಿದೆ', 'ಸಂಬಳ', 'ಆದಾಯ', 'ಜಮೆ', 'ಗಳಿಸಿದೆ', 'ಗಳಿಕೆ', 'ರಿಫಂಡ್', 'ಬೋನಸ್', 'ಕಮಿಷನ್',
  // Malayalam
  'കിട്ടി', 'ലഭിച്ചു', 'ശമ്പളം', 'വരുമാനം', 'ക്രെഡിറ്റ്', 'സമ്പാദിച്ചു', 'റീഫണ്ട്', 'ബോണസ്', 'വന്നു', 'കമ്മീഷൻ',
  // Punjabi
  'ਮਿਲੇ', 'ਮਿਲੀ', 'ਮਿਲਿਆ', 'ਮਿਲੀਆਂ', 'ਜਮ੍ਹਾ', 'ਤਨਖਾਹ', 'ਤਨਖ਼ਾਹ', 'ਕਮਾਈ', 'ਰਿਫੰਡ', 'ਬੋਨਸ', 'ਕਮਿਸ਼ਨ',
  // Urdu
  'ملے', 'ملا', 'ملی', 'جمع', 'تنخواہ', 'آمدنی', 'کمائی', 'ریفنڈ', 'بونس', 'کمیشن', 'موصول',
]);

/** Devanagari / Hinglish "X gave me" / "X ne ... diye": money coming in. "मैंने ... दिए" (I gave) is NOT matched. */
const FIRST_PERSON = /^(?:मैंने|मैने|हमने|मी|आम्ही|maine|humne|main|hum|mi)$/i;
export function gaveToMe(text) {
  const t = norm(text);
  if (/(?:मुझे|मला|हमें|आम्हाला|mujhe|mala)\s+(?:[^.,;]*?\s)?(?:दिए|दिये|दिया|दी|दिले|दिला|दिली|diye|diya|dile)(?![\p{L}\p{M}])/iu.test(t)) return true;
  const m = t.match(/(\S+)\s+(?:ने|नं|ne)\s+(?:[^.,;]*?\s)?(?:दिए|दिये|दिया|दिले|दिला|दिली|diye|diya|dile)(?![\p{L}\p{M}])/iu);
  return !!m && !FIRST_PERSON.test(m[1]);
}

/** "मैंने पगार दी" / "मी भाडे दिले": I gave, so it is money out even though a pay word is in the sentence. */
const I_GAVE = /(?:मैंने|मैने|हमने|मी|आम्ही)\s+(?:[^.,;]*?\s)?(?:दिए|दिये|दिया|दी|दिले|दिला|दिली|भरले|भरा|भरे|खर्च|केले|केला)(?![\p{L}\p{M}])/u;

/** "मी रिक्षाला १५० रुपये दिले": I gave (so money out). Needs a clearly marked amount to count, since "दिले" also means "gave a book". */
export const gaveOut = (text) => I_GAVE.test(norm(text)) && !gaveToMe(text);

const EXPENSE_NATIVE = native([
  // Gujarati
  'ખર્ચ', 'ચૂકવ્યા', 'ચૂકવ્યું', 'ખરીદ્યા', 'ખરીદ્યું', 'ખરીદી',
  // Bengali
  'খরচ', 'দিয়েছি', 'দিলাম', 'কিনেছি', 'কিনলাম', 'পরিশোধ',
  // Tamil
  'செலவு', 'செலவழித்தேன்', 'கொடுத்தேன்', 'வாங்கினேன்', 'செலுத்தினேன்', 'செலவாகி',
  // Telugu
  'ఖర్చు', 'చెల్లించాను', 'కొన్నాను', 'ఇచ్చాను', 'ఖర్చైంది',
  // Kannada
  'ಖರ್ಚು', 'ಪಾವತಿಸಿದೆ', 'ಖರೀದಿಸಿದೆ', 'ಕೊಟ್ಟೆ', 'ಖರ್ಚಾಯಿತು',
  // Malayalam
  'ചെലവ്', 'ചെലവാക്കി', 'നൽകി', 'വാങ്ങി', 'അടച്ചു', 'ചെലവായി',
  // Punjabi
  'ਖਰਚ', 'ਖਰਚਿਆ', 'ਖਰਚੇ', 'ਦਿੱਤੇ', 'ਖਰੀਦ', 'ਭੁਗਤਾਨ',
  // Urdu
  'خرچ', 'ادا', 'خریدا', 'خرید', 'دیے', 'دیئے',
]);

/** A spending cue in a script other than Devanagari (Devanagari spending words live in indic.js `indicExpenseCue`). */
export const nativeExpenseCue = (text) => EXPENSE_NATIVE.test(norm(text));

/**
 * Is this sentence about money RECEIVED? (Does not look for an amount or at the tense: see isFutureAsk.)
 * "received 5000 from the client", "salary of 50,000 credited", "got paid 1200 for the freelance job", "sold the old phone for 9k",
 * "मुझे 5000 मिले", "पगार जमा झाला", "client ne 2000 diye", "జీతం వచ్చింది".
 */
export function incomeStrength(text) {
  const t = norm(text);
  if (!t.trim()) return 0;
  if (EXPECTING.test(t) && !/\b(?:received|credited|deposited|got paid|came in)\b/i.test(t)) return 0;
  if (gaveToMe(t)) return 2;
  if (I_GAVE.test(t)) return 0;
  if (INCOME_NATIVE.test(t) || GOT_INCOME.test(t)) return 2;
  if (INCOME_STRONG.test(t)) {
    // "paid back 500 to Ravi" is money out. "paid me", "got paid", "received" are not.
    if (MONEY_OUT.test(t) && !/\b(?:received|got paid|paid me|credited|deposited|earned|sold)\b/i.test(t)) return 0;
    return 2;
  }
  return INCOME_NOUN.test(t) && !EXPENSE_VERB.test(t) ? 1 : 0;
}

/** 2 = a receiving verb or word, 1 = only an income noun ("refund", "income": needs a clear amount to count), 0 = not income. */
export const incomeCue = (text) => incomeStrength(text) > 0;

// ---------------------------------------------------------------------------
// Income categories (the backend accepts salary, business, freelance, investment, refund, gift, other)

export const INCOME_CATEGORY_LIST = ['salary', 'business', 'freelance', 'investment', 'refund', 'gift', 'other'];

const INCOME_CATEGORY_WORDS = [
  ['refund', latin(['refund', 'refunded', 'reimbursed', 'reimbursement', 'cashback', 'cash back', 'money back', 'chargeback']), native(['रिफंड', 'परतावा', 'रीफंड', 'રિફંડ', 'রিফান্ড', 'ரீஃபண்ட்', 'రిఫండ్', 'ರಿಫಂಡ್', 'റീഫണ്ട്', 'ਰਿਫੰਡ', 'ریفنڈ'])],
  ['salary', latin(['salary', 'salaries', 'payslip', 'wages', 'stipend', 'pension', 'bonus', 'pagar', 'tankhwah', 'tankhwa', 'sallary']), native(['पगार', 'तनख्वाह', 'तनख़्वाह', 'तनखा', 'वेतन', 'सैलरी', 'सॅलरी', 'बोनस', 'पेंशन', 'पेन्शन', 'मानधन', 'પગાર', 'બોનસ', 'বেতন', 'বোনাস', 'சம்பளம்', 'ஊதியம்', 'போனஸ்', 'జీతం', 'బోనస్', 'ಸಂಬಳ', 'ಬೋನಸ್', 'ശമ്പളം', 'ബോണസ്', 'ਤਨਖਾਹ', 'ਤਨਖ਼ਾਹ', 'ਬੋਨਸ', 'تنخواہ', 'بونس'])],
  ['freelance', latin(['freelance', 'freelancing', 'freelancer', 'gig', 'consulting', 'consultancy', 'tuition', 'tuitions', 'tutoring', 'teaching', 'side hustle', 'part time job', 'part-time job']), native(['फ्रीलांस', 'फ्रीलान्स', 'फ्रीलांसिंग', 'ट्यूशन', 'ट्युशन', 'शिकवणी', 'ફ્રીલાન્સ', 'ফ্রিল্যান্স', 'ஃப்ரீலான்ஸ்', 'ఫ్రీలాన్స్', 'ಫ್ರೀಲಾನ್ಸ್', 'ഫ്രീലാൻസ്', 'ਫ੍ਰੀਲਾਂਸ', 'فری لانس'])],
  ['investment', latin(['dividend', 'dividends', 'interest', 'mutual fund', 'mutual funds', 'stocks', 'shares', 'returns', 'fd', 'fixed deposit', 'rent income', 'rental income', 'rent', 'capital gain', 'capital gains']), native(['लाभांश', 'डिविडेंड', 'ब्याज', 'व्याज', 'निवेश', 'गुंतवणूक', 'किराया', 'भाडे', 'ભાડું', 'ભાડે', 'ভাড়া', 'வாடகை', 'అద్దె', 'ಬಾಡಿಗೆ', 'വാടക', 'ਕਿਰਾਇਆ', 'کرایہ'])],
  ['business', latin(['client', 'customer', 'customers', 'sales', 'sale of goods', 'business', 'invoice', 'revenue', 'orders', 'order payment', 'commission', 'royalty', 'royalties', 'profit']), native(['क्लाइंट', 'क्लायंट', 'ग्राहक', 'व्यवसाय', 'धंदा', 'धंधा', 'बिक्री', 'विक्री', 'दुकान', 'कमिशन', 'कमीशन', 'ક્લાયન્ટ', 'ગ્રાહક', 'ધંધો', 'ক্লায়েন্ট', 'క్లయింట్', 'ക്ലയന്റ്', 'ਕਲਾਇੰਟ', 'کلائنٹ', 'ಕ್ಲೈಂಟ್', 'ব্যবসা', 'গ্রাহক', 'கிளையன்ட்', 'வாடிக்கையாளர்', 'వ్యాపారం', 'క్లయింట్', 'ವ್ಯಾಪಾರ', 'ಗ್ರಾಹಕ', 'ബിസിനസ്', 'ഉപഭോക്താവ്', 'ਕਾਰੋਬਾਰ', 'ਗਾਹਕ', 'کاروبار', 'گاہک'])],
  ['gift', latin(['gift', 'gifts', 'shagun', 'eidi', 'birthday money', 'gifted', 'tip', 'tips']), native(['गिफ्ट', 'भेट', 'शगुन', 'ईदी', 'तोहफा', 'बक्षीस', 'इनाम', 'ભેટ', 'উপহার', 'பரிசு', 'బహుమతి', 'ಉಡುಗೊರೆ', 'സമ്മാനം', 'ਤੋਹਫ਼ਾ', 'تحفہ'])],
];

/** Income category from keywords (first matching group wins) → { value, confidence }. */
export function incomeCategory(text) {
  const t = norm(text);
  for (const [category, ...res] of INCOME_CATEGORY_WORDS) {
    const hits = res.filter((re) => re.test(t)).length;
    if (hits) return { value: category, confidence: Math.min(0.7 + hits * 0.1, 0.9) };
  }
  return { value: 'other', confidence: 0.4 };
}

// Expense categories in the other Indian scripts (Hindi / Marathi live in indic.js). A small lexicon: taxi, fuel, food, medical, bills, shopping.
const NATIVE_EXPENSE_CATEGORY = [
  ['fuel', native(['પેટ્રોલ', 'ડીઝલ', 'পেট্রোল', 'ডিজেল', 'பெட்ரோல்', 'டீசல்', 'పెట్రోల్', 'డీజిల్', 'ಪೆಟ್ರೋಲ್', 'ಡೀಸೆಲ್', 'പെട്രോൾ', 'ഡീസൽ', 'ਪੈਟਰੋਲ', 'ਡੀਜ਼ਲ', 'پیٹرول', 'ڈیزل'])],
  ['travel', native(['ટેક્સી', 'ટૅક્સી', 'કેબ', 'રિક્ષા', 'બસ', 'ટ્રેન', 'ট্যাক্সি', 'ক্যাব', 'রিকশা', 'বাস', 'ট্রেন', 'டாக்ஸி', 'கேப்', 'ஆட்டோ', 'பஸ்', 'ரயில்', 'టాక్సీ', 'క్యాబ్', 'ఆటో', 'బస్సు', 'రైలు', 'ಟ್ಯಾಕ್ಸಿ', 'ಕ್ಯಾಬ್', 'ಆಟೋ', 'ಬಸ್', 'ರೈಲು', 'ടാക്സി', 'ക്യാബ്', 'ഓട്ടോ', 'ബസ്', 'ട്രെയിൻ', 'ਟੈਕਸੀ', 'ਕੈਬ', 'ਆਟੋ', 'ਬੱਸ', 'ਰੇਲ', 'ٹیکسی', 'کیب', 'رکشہ', 'بس', 'ٹرین'])],
  ['medical', native(['દવા', 'ડૉક્ટર', 'દવાખાન', 'ওষুধ', 'ডাক্তার', 'হাসপাতাল', 'மருந்து', 'டாக்டர்', 'மருத்துவமனை', 'మందుల', 'డాక్టర్', 'ఆసుపత్రి', 'ಔಷಧ', 'ವೈದ್ಯ', 'ಆಸ್ಪತ್ರೆ', 'മരുന്ന്', 'ഡോക്ടർ', 'ആശുപത്രി', 'ਦਵਾਈ', 'ਡਾਕਟਰ', 'ਹਸਪਤਾਲ', 'دوا', 'ڈاکٹر', 'ہسپتال'])],
  ['food', native(['જમવા', 'ચા', 'નાસ્તો', 'લંચ', 'ડિનર', 'ખાવા', 'খাবার', 'চা', 'লাঞ্চ', 'ডিনার', 'নাস্তা', 'சாப்பாடு', 'டீ', 'காபி', 'மதிய உணவு', 'லஞ்ச்', 'భోజనం', 'టీ', 'కాఫీ', 'లంచ్', 'టిఫిన్', 'ಊಟ', 'ಚಹಾ', 'ಕಾಫಿ', 'ಲಂಚ್', 'ತಿಂಡಿ', 'ഭക്ഷണം', 'ചായ', 'കാപ്പി', 'ഊണ്', 'ലഞ്ച്', 'ਖਾਣਾ', 'ਚਾਹ', 'ਲੰਚ', 'ਡਿਨਰ', 'کھانا', 'چائے', 'لنچ', 'ڈنر'])],
  ['utilities', native(['વીજળી', 'ભાડું', 'বিদ্যুৎ', 'ইলেকট্রিক', 'வாடகை', 'மின்சாரம்', 'విద్యుత్', 'అద్దె', 'ವಿದ್ಯುತ್', 'ಬಾಡಿಗೆ', 'വൈദ്യുതി', 'വാടക', 'ਬਿਜਲੀ', 'ਕਿਰਾਇਆ', 'بجلی', 'کرایہ'])],
  ['shopping', native(['કરિયાણું', 'કપડાં', 'মুদি', 'জামা', 'மளிகை', 'துணி', 'కిరాణా', 'బట్టలు', 'ದಿನಸಿ', 'ಬಟ್ಟೆ', 'പലചരക്ക്', 'വസ്ത്ര', 'ਰਾਸ਼ਨ', 'ਕੱਪੜੇ', 'گروسری', 'کپڑے'])],
];

export function nativeExpenseCategory(text) {
  const t = norm(text);
  for (const [category, re] of NATIVE_EXPENSE_CATEGORY) if (re.test(t)) return { value: category, confidence: 0.75 };
  return null;
}

// ---------------------------------------------------------------------------
// Personal or organizational

const ORG_EXPLICIT = latin([
  'for the company', 'for the office', 'for the org', 'for the organisation', 'for the organization', 'for the business', 'for the team', 'for the firm',
  'company expense', 'office expense', 'business expense', 'company income', 'office income', 'business income', 'organisational', 'organizational', 'organisation expense', 'organization expense', 'org expense',
]);
const PERSONAL_EXPLICIT = latin(['personal', 'personally', 'my own', 'for myself', 'private']);
const ORG_WORDS_LATIN = latin([
  'office', 'company', 'client', 'clients', 'customer', 'customers', 'vendor', 'vendors', 'supplier', 'suppliers', 'team', 'business', 'project', 'staff',
  'employee', 'employees', 'payroll', 'invoice', 'invoices', 'gst', 'gstin', 'tds', 'purchase order', 'po', 'corporate', 'department', 'colleague', 'colleagues',
  'reimbursement', 'reimburse', 'conference', 'meeting', 'boss', 'manager', 'director', 'factory', 'warehouse', 'organisation', 'organization', 'org',
  // Hinglish
  'daftar', 'dafter', 'karyalay', 'vyapar', 'vyapaar', 'dhanda', 'dhandha', 'karmchari',
]);
const ORG_WORDS_NATIVE = native([
  // Hindi / Marathi
  'दफ्तर', 'दफ़्तर', 'ऑफिस', 'ऑफ़िस', 'ऑफीस', 'कार्यालय', 'कंपनी', 'कम्पनी', 'क्लाइंट', 'क्लायंट', 'ग्राहक', 'विक्रेता', 'वेंडर', 'टीम', 'व्यवसाय', 'व्यापार', 'धंदा', 'धंधा', 'प्रोजेक्ट', 'साइट', 'स्टाफ', 'कर्मचारी', 'कामगार', 'इनव्हॉइस', 'इनवॉइस', 'इनवॉईस', 'जीएसटी', 'संस्था', 'संस्थे', 'कारखाना',
  // Gujarati
  'ઓફિસ', 'કંપની', 'ક્લાયન્ટ', 'ગ્રાહક', 'ટીમ', 'ધંધો', 'વ્યવસાય', 'સ્ટાફ', 'જીએસટી', 'ઇનવોઇસ',
  // Bengali
  'অফিস', 'কোম্পানি', 'ক্লায়েন্ট', 'গ্রাহক', 'টিম', 'ব্যবসা', 'প্রকল্প', 'কর্মচারী', 'জিএসটি', 'ইনভয়েস',
  // Tamil
  'அலுவலகம்', 'நிறுவனம்', 'கம்பெனி', 'கிளையன்ட்', 'வாடிக்கையாளர்', 'குழு', 'வணிகம்', 'ஊழியர்', 'ஜிஎஸ்டி', 'இன்வாய்ஸ்',
  // Telugu
  'ఆఫీసు', 'ఆఫీస్', 'కంపెనీ', 'క్లయింట్', 'కస్టమర్', 'టీమ్', 'వ్యాపారం', 'ఉద్యోగి', 'జీఎస్టీ', 'ఇన్వాయిస్',
  // Kannada
  'ಕಚೇರಿ', 'ಆಫೀಸ್', 'ಕಂಪನಿ', 'ಕ್ಲೈಂಟ್', 'ಗ್ರಾಹಕ', 'ತಂಡ', 'ವ್ಯಾಪಾರ', 'ಸಿಬ್ಬಂದಿ', 'ಜಿಎಸ್‌ಟಿ', 'ಇನ್‌ವಾಯ್ಸ್',
  // Malayalam
  'ഓഫീസ്', 'കമ്പനി', 'ക്ലയന്റ്', 'ഉപഭോക്താവ്', 'ടീം', 'ബിസിനസ്', 'ജീവനക്കാർ', 'ജിഎസ്ടി', 'ഇൻവോയ്സ്',
  // Punjabi
  'ਦਫ਼ਤਰ', 'ਦਫਤਰ', 'ਕੰਪਨੀ', 'ਕਲਾਇੰਟ', 'ਗਾਹਕ', 'ਟੀਮ', 'ਕਾਰੋਬਾਰ', 'ਸਟਾਫ', 'ਜੀਐਸਟੀ', 'ਇਨਵੌਇਸ',
  // Urdu
  'دفتر', 'آفس', 'کمپنی', 'کلائنٹ', 'گاہک', 'ٹیم', 'کاروبار', 'عملہ', 'جی ایس ٹی', 'انوائس',
]);
const PERSONAL_WORDS_LATIN = latin([
  'home', 'house', 'family', 'groceries', 'grocery', 'movie', 'movies', 'cinema', 'school', 'tuition fee', 'tuition fees', 'kid', 'kids', 'child', 'children',
  'wife', 'husband', 'mom', 'mother', 'dad', 'father', 'son', 'daughter', 'brother', 'sister', 'friend', 'friends', 'gym', 'salon', 'vacation', 'holiday', 'netflix',
  'emi', 'insurance', 'medicine', 'medicines', 'doctor', 'wedding', 'festival', 'diwali', 'eid', 'christmas', 'shopping', 'clothes', 'tuition', 'phone', 'old phone',
  // Hinglish
  'ghar', 'parivar', 'kirana', 'kirane',
]);
const PERSONAL_WORDS_NATIVE = native([
  'व्यक्तिगत', 'वैयक्तिक', 'निजी', 'घर', 'परिवार', 'कुटुंब', 'किराणा', 'सिनेमा', 'फिल्म', 'स्कूल', 'शाळा', 'बच्चे', 'मुले', 'पत्नी', 'पति', 'दोस्त', 'मित्र', 'जिम',
  'અંગત', 'વ્યક્તિગત', 'ઘર', 'પરિવાર', 'કુટુંબ', 'કરિયાણું', 'સ્કૂલ',
  'ব্যক্তিগত', 'বাড়ি', 'পরিবার', 'মুদি', 'স্কুল',
  'தனிப்பட்ட', 'வீடு', 'குடும்பம்', 'மளிகை', 'பள்ளி',
  'వ్యక్తిగత', 'ఇల్లు', 'కుటుంబం', 'కిరాణా', 'స్కూల్',
  'ವೈಯಕ್ತಿಕ', 'ಮನೆ', 'ಕುಟುಂಬ', 'ದಿನಸಿ', 'ಶಾಲೆ',
  'വ്യക്തിപരമായ', 'വീട്', 'കുടുംബം', 'പലചരക്ക്', 'സ്കൂൾ',
  'ਨਿੱਜੀ', 'ਘਰ', 'ਪਰਿਵਾਰ', 'ਰਾਸ਼ਨ', 'ਸਕੂਲ',
  'ذاتی', 'گھر', 'خاندان', 'گروسری', 'اسکول',
]);
/** Your own pay is personal even when the employer is named: "salary from the company credited". */
const OWN_PAY = latin(['salary', 'payslip', 'stipend', 'pension', 'bonus', 'pocket money', 'pagar', 'tankhwah']);
const OWN_PAY_NATIVE = native(['पगार', 'तनख्वाह', 'तनख़्वाह', 'तनखा', 'वेतन', 'सैलरी', 'सॅलरी', 'પગાર', 'বেতন', 'சம்பளம்', 'జీతం', 'ಸಂಬಳ', 'ശമ്പളം', 'ਤਨਖਾਹ', 'ਤਨਖ਼ਾਹ', 'تنخواہ']);
/** Money going to the people who work for you is the organisation's: "paid salaries to staff". */
const PAID_STAFF = /\b(?:paid|pay|gave|give)\s+(?:the\s+)?(?:salar(?:y|ies)|wages)\b/i;

/**
 * 'personal' | 'organizational' | null (nothing in the sentence decides it: the caller falls back to the account type).
 * @param {{ type?: 'expense' | 'income' }} [opts]
 */
export function ownershipOf(text, { type } = {}) {
  const t = norm(text);
  if (PERSONAL_EXPLICIT.test(t)) return 'personal';
  if (ORG_EXPLICIT.test(t)) return 'organizational';
  if (type === 'income' && (OWN_PAY.test(t) || OWN_PAY_NATIVE.test(t)) && !PAID_STAFF.test(t)) return 'personal';
  if (ORG_WORDS_LATIN.test(t) || ORG_WORDS_NATIVE.test(t)) return 'organizational';
  if (PERSONAL_WORDS_LATIN.test(t) || PERSONAL_WORDS_NATIVE.test(t)) return 'personal';
  return null;
}

/** Default when the words do not decide: business accounts keep money in the organisation, individuals in their own pocket. */
export const defaultOwnership = (accountType) => (accountType === 'business' ? 'organizational' : 'personal');

// ---------------------------------------------------------------------------
// Amounts in the other Indian scripts ("₹" and Latin are handled by heuristic.js parseAmount; Devanagari by indic.js)

const CUR_NATIVE = [
  '₹', 'rs.', 'rs', 'inr', 'rupees', 'rupee', 'rupaye', 'rupay',
  'રૂપિયા', 'રૂપિયાં', 'રૂ.', 'રૂ',
  'টাকা', 'রুপি', '৳',
  'ரூபாய்', 'ரூ.', 'ரூ',
  'రూపాయలు', 'రూపాయి', 'రూ.', 'రూ',
  'ರೂಪಾಯಿ', 'ರೂ.', 'ರೂ',
  'രൂപ', 'രൂ.', 'രൂ',
  'ਰੁਪਏ', 'ਰੁਪਈਏ', 'ਰੁ.', 'ਰੁ',
  'روپے', 'روپیہ', 'روپیے', 'ر.',
].map((w) => w.normalize('NFC'));
const MULT_NATIVE = {
  1000: ['k', 'thousand', 'hazaar', 'hazar', 'હજાર', 'হাজার', 'ஆயிரம்', 'వేలు', 'వేల', 'ಸಾವಿರ', 'ആയിരം', 'ਹਜ਼ਾਰ', 'ہزار'],
  100000: ['lakhs', 'lakh', 'lacs', 'lac', 'લાખ', 'লাখ', 'লক্ষ', 'லட்சம்', 'లక్ష', 'ಲಕ್ಷ', 'ലക്ഷം', 'ਲੱਖ', 'لاکھ'],
};
const MULT_LOOKUP = new Map(Object.entries(MULT_NATIVE).flatMap(([v, words]) => words.map((w) => [w.normalize('NFC').toLowerCase(), Number(v)])));
const NUM = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
const MULT = `(${alt([...MULT_LOOKUP.keys()])})`;
const CUR = `(?:${alt(CUR_NATIVE)})`;
const PRE = new RegExp(`(?:^|[^\\p{L}\\p{N}])${CUR}\\s?${NUM}(?:\\s?${MULT}${R})?`, 'iu');
const POST = new RegExp(`${L}${NUM}(?:\\s?${MULT})?\\s?${CUR}${R}`, 'iu');

/**
 * Amount written with an Indian-script currency word ("௫௦௦௦ ரூபாய்", "రూ. 2,000", "5 হাজার টাকা") or native digits.
 * → { amount, currency: 'INR', confidence, match (the text as written), start, end } or null. Devanagari is left to indic.js.
 */
export function parseNativeAmount(text) {
  const original = nfc(text);
  const s = asciiDigits(original); // 1:1 digit mapping, so indexes line up with `original`
  for (const [re, conf, preFirst] of [[POST, 0.93, false], [PRE, 0.95, true]]) {
    const m = s.match(re);
    if (!m) continue;
    const digits = m[1];
    const mult = MULT_LOOKUP.get(String(m[2] ?? '').normalize('NFC').toLowerCase()) ?? 1;
    const amount = Math.round(Number(digits.replace(/,/g, '')) * mult * 100) / 100;
    if (!(amount > 0) || amount > 10_000_000) continue;
    let start = m.index;
    let end = m.index + m[0].length;
    if (preFirst) start += m[0].length - m[0].trimStart().length + (m[0].match(/^[^\p{L}\p{N}₹৳]/u) ? 1 : 0);
    return { amount, currency: 'INR', confidence: conf, match: original.slice(start, end), start, end };
  }
  return null;
}

export { asciiDigits };
