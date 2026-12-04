# 02 – Heuristic provider: Hindi / Marathi / Hinglish

Scope: `backend/src/ai/heuristic.js` (hooks, additive) and `backend/src/ai/indic.js` (vocabulary and helpers).
Tests: `backend/test/heuristic-indic.test.js`. The English path is unchanged; it still runs for every text with no
Devanagari and no unambiguous romanised Hindi/Marathi word.

## Honest status

**The number-word tables (1-99, Hindi and Marathi), the weekday/month/part-of-day vocabulary, the tense cue lists
and the urgency lists were written from the author's own knowledge and have NOT been reviewed by a native speaker.**
Marathi 41-99 and the less common spelling variants are the most likely to contain mistakes. Treat this provider as a
best-effort fallback for when Gemini is off or failing, not as a reference implementation of either language.

## How it works

* Handling is driven by the **text**, never by the `language` parameter (`hasIndic()`: any Devanagari character, or an
  unambiguous romanised word such as `subah`, `baje`, `udya`, `parso`; `kal` alone does not count because it is also a
  name). A Hindi sentence sent with `en-IN`, `auto` or an unknown language works.
* Parsing runs on a **normalised copy** of the text (`norm()`): Devanagari digits to ASCII, nukta dropped (`ज़`=`ज`),
  chandrabindu to anusvara (`पाँच`=`पांच`), `ू`=`ु`, `ी`=`ि`, `ळ`=`ल`, `ऱ`=`र`, Latin lower-cased. Every character is
  mapped 1:1 or dropped and an index map is kept, so matched phrases are cut from the **original** text.
  Titles, descriptions and `deadline.phrase` keep the user's script and digits. Nothing is ever translated.
* `resolveDeadline` (same signature and result shape as before) first lets the Indic resolver find day / clock / part of
  day. If the Indic resolver found no day word, the existing English resolver (chrono) runs on a copy of the text in which
  the Indic phrases are blanked out, so English words in the same sentence still count ("Friday सकाळी 10 वाजता").
  If the Indic resolver has a day, English words are not used for the day (no double counting). If it found nothing, the
  English path runs on a digit-normalised copy.
* `strip` (non-contract, removed before the response) is now either a string (English) or a list of phrases (Indic);
  `extractAction` removes the phrases whole-word from the original title and tidies commas.

## Supported

| Area | Supported |
| --- | --- |
| Digits | Devanagari `०-९` in dates, times and amounts. |
| Days | Marathi आज, उद्या, काल, परवा, आत्ता/आता, पुढच्या/या आठवड्यात, महिन्याच्या शेवटी; Hindi आज, कल, परसों/परसो, अभी, अगले हफ्ते/सप्ताह, इस हफ्ते, महीने के अंत तक; romanised aaj, udya, kal, parso, parva. |
| Weekdays | सोमवार, मंगळवार/मंगलवार, बुधवार, गुरुवार/गुरूवार, शुक्रवार, शनिवार, रविवार (+ इतवार, बृहस्पतिवार), Marathi locative (`सोमवारी`), `तक/को/पर्यंत` tails; prefixes पुढच्या/अगले (= "next", ambiguous like English "next Friday", confidence 0.55 with two alternatives), या/इस (this), गेल्या/पिछले (past, no deadline for tasks). |
| Dates | `N तारखेला`, `N तारीख को` (N digits or number word), `N <month name>` (Marathi and Hindi month names). Rolls to the next month / year when the day has passed. |
| Parts of day | सकाळी/सुबह 09:00, दुपारी/दोपहर 14:00, संध्याकाळी/शाम (को) 18:00, रात्री/रात (को) 21:00 (night is our choice; English has no convention), English morning/afternoon/evening/night. Day without time = 18:00. |
| Clock | `10 वाजता`, `दहा वाजता`, `दस बजे`, `10:30 बजे`, `साडेचार`/`साढ़े चार` (4:30), `सव्वा/सवा पाच` (5:15), `पावणे सहा` (5:45), `डेढ़` (1:30), `ढाई` (2:30), hour words 1-12, `5pm`, `10 am`, `17:30`, `at 5`; part of day + bare number (`संध्याकाळी 5`). |
| AM/PM | From the part of day: afternoon/evening 1-11 add 12, night 6-11 add 12 and 12 = midnight (start of next day), night 1-5 = after midnight (next day), morning as written. With no part of day, 1-6 is read as PM and the confidence is lowered by 0.1; 7-12 as written. |
| Numbers | Words 1-99 for Hindi and Marathi with variants (पाँच/पांच/पाच, छह/छः/सहा, नौ/नऊ ...), Marathi hundreds `दोनशे`, multipliers सौ/शे, हजार/हज़ार, लाख, करोड/कोटी, fractions साडे/साढ़े, सवा/सव्वा, पावणे/पौने, डेढ़/दीड, ढाई/अडीच. `पाच हजार`=5000, `एक लाख`=100000, `ढाई हजार`=2500, `साडेतीन हजार`=3500, `एक लाख पचास हजार`=150000. |
| Amounts | `रुपये/रुपया/रु./रू/₹/Rs/INR` before or after the number; a number expression with a multiplier but no currency (`एक लाख का पेमेंट`, confidence 0.8). Used by `parseAmount`, therefore by expenses. In task text the amount stays in the title (candidates have no amount field) and is never read as a time. Amounts above 1 crore are rejected, as in English. |
| Priority | high 0.92: लगेच, तातडीने, तातडीचं/तातडी, तुरंत, फौरन, ताबडतोब, अर्जंट/अर्जेंट, बहुत/अत्यंत जरूरी; high 0.7: लवकर, जल्दी, जरूरी/ज़रूरी, महत्त्वाचं; low 0.85: निवांत, आराम से, घाई नाही, जल्दी नहीं. The strong cues and low cues are removed from the title. English cues still work. |
| Tense / ambiguity | see below. |
| Expenses | Cue words खर्च, खरेदी, खरीद..., Indic categories (पेट्रोल, टॅक्सी/टैक्सी, चहा/चाय, जेवण/खाना, औषध/दवा, क्लाइंट ...), payment words (रोख/कैश, UPI apps, कार्ड), date words as above. |
| Splitting | `।`, `.`, and the connectors आणि मग, और फिर, तसेच, त्यानंतर, इसके बाद, उसके बाद, साथ ही, याशिवाय, इसके अलावा, plus the English ones. Plain `और`/`आणि` is not a split, like English "and". |
| Small talk / fillers | धन्यवाद, शुक्रिया, नमस्कार ...; leading अरे, तर, मग, कृपया, और फिर ... |

## Past / future ambiguity (कल, परवा, परसों)

`tenseOf()` looks for past cues (होतो/होती, केला, गेलो, भेटलो, किया, था/थी, गया, आया ...) and future / obligation cues
(ठेव, करायचं, भेटायचं, पाहिजे, भेटू, करना, रखना, चाहिए, होगा, `-ेगा/-ूंगा` ...).

| Evidence | Task | Expense (`spentOn`) |
| --- | --- | --- |
| Past only | No deadline (`confidence 0`, no `value`) | Past reading |
| Future only | Future reading | Future reading (capped at tomorrow, like English) |
| None or conflicting | `ambiguous: true`, `value` = future reading, `confidence 0.55`, `alternatives` = both readings (labels `Tomorrow (...)` / `Yesterday (...)`, `Day after tomorrow (...)` / `Day before yesterday (...)`, sorted by date, the time of day applied to both) | Past reading, `spentOn.confidence 0.55` (the expense contract has no `alternatives`) |

`उद्या` and `काल` are never ambiguous. Weekdays without a prefix are future for tasks unless the sentence is past tense
(then no deadline) and the most recent past occurrence for expenses.

A sentence that is only future / obligation ("रमेशला ... द्यायचे आहेत") is never routed to expenses, even with ₹, so
"pay X" stays a task. Both labels in `alternatives` are English (the label is a short UI hint, the `value` is what counts).

## Not supported / known limits

* Dialects and spoken-form spellings beyond the listed variants; speech-to-text spellings that differ (e.g. `दस` as `दश`).
* Ordinal dates other than `N तारीख/तारखेला` and `N month` (no `month N` order, no `दूसरी तारीख` ordinals, no years).
* Relative spans: "३ दिवसांनी", "दो हफ्ते बाद", "आज से तीन दिन में". "आठवड्याच्या शेवटी" and "next week" are the only week phrases;
  `next week` is simply +7 days at 18:00 (confidence 0.6).
* Hours without a clock word or part of day ("मीटिंग पाच") are not times. `बजे` after a word number above 12 is read as 24h if <= 24.
* Hindi `सौ` and Marathi `शे` compounds beyond the listed forms (`सव्वाशे`, `पाचहजार` joined) and numbers over 1 crore.
* Marathi 100-999 spoken compounds other than `<n>शे`; "ek-no-ek" style numbers in Latin letters beyond 1-12.
* Romanised (Latin script) Hinglish is minimal: day words, parts of day, `baje`, numbers 1-12, a few tense/urgency words.
  Romanised weekday and month names are only partly covered.
* `शाम` and `संध्या`-like words can also be names; a bare `शाम` is treated as "evening". `संध्या` alone is not a part of day.
* Tense detection is cue based; verbs outside the lists give "no evidence" (which is safe: the result is flagged ambiguous).
  `आई` (mother) and similar homographs are deliberately not cues. Marathi dative `-ना/-ला` names are not read as verbs.
* English words inside an Indic day ("पुढच्या Friday") are not combined; the English path alone handles "next Friday".
* Follow-up detection (`waiting on ... approval`), tags and categories use English keyword lists only (a handful of
  Devanagari category keywords were added: पेमेंट, भुगतान, क्लाइंट, मुलाखत ...). Tags are never produced for Hindi/Marathi words.
* Task candidates carry no amount field, so an amount in a task is only preserved in the title / description.
* Input longer than 1500 characters is only scanned for dates and amounts in its first 1500 characters (performance guard).
* Locale labels for ambiguity alternatives and the `phrase` of week/month phrases ("end of month", "next week") are English.
