# Hindi (hi) translation: strings for native review

All 2,586 catalog strings are translated and pass validation. The strings below are the ones a native speaker should check. Glossary: `i18n/glossary/hi.json`.

## Terminology choices to confirm
- **एस्केलेट करें / एस्केलेशन** (escalate / escalation) is a transliteration. A native term such as "उच्च स्तर पर भेजें" exists but is long for buttons.
- **असाइनी** (assignee) is a loanword and may read oddly. Alternatives are "जिसे सौंपा गया" or "कार्यकर्ता".
- **समय-सीमा पार** is used for "Overdue" and **समय-सीमा** for "Deadline". "Due date" is **नियत तिथि** and "Due" is **देय**. Check that these read as distinct and natural.
- **समय वृद्धि / समय बढ़ाने का अनुरोध** (extension request) is a descriptive rendering. Check that it is clear in product context.
- **पद** (post/designation), **भूमिका** (role) and **पदानुक्रम** (hierarchy) are used consistently. Confirm that "पद" (the job position in the hierarchy) is not confused with the verb "post".
- **आगे बढ़ाना** (carry-forward) and **पुराने होते कार्य** (aging tasks) are my own coinages and may not be idiomatic.
- **पूर्णता समय** (turnaround time) is a literal rendering.
- **फ़ॉलो-अप, डैशबोर्ड, ऑफ़लाइन, सिंक, इंटीग्रेशन, बल्क अपलोड, इंपोर्ट/एक्सपोर्ट** are kept as loanwords, as is common in Hindi apps.
- **अनुमत सूची** is used for "whitelist". The terms "ऑडिट लॉग" and "सूचना नियम" are also best-effort.
- **कार्यभार** (workload), **प्रविष्टि** (entry/capture) and **दर्ज करें** (capture) are best-effort. The nav label "Capture" is rendered as "दर्ज करें".

## Strings assembled from fragments, where Hindi word order cannot be fully respected
- Android: `"I agree to the "` + link + `" and "` + link. I used "मैं इनसे सहमत हूँ: ". The separator " and " is hard-coded English in `AuthBits.kt` and is not in the catalog, so the Hindi UI will show "... and ...". Code fix needed: make " and " a translatable string, or use one sentence with placeholders as the web does.
- Android: `"We sent"` / `"If an account exists for that address, we sent"` + `" a 6-digit code to {destinationMasked}..."` are translated as "हमने" / "यदि उस पते का कोई खाता है, तो हमने" + " {destinationMasked} पर 6 अंकों का कोड भेजा है…". This works only if the pieces are joined in that order.
- Android: `CelebrationsLogic.kt` joins parts with the English word " and " before " — add them so nobody is missed."
- `"Due "` and `"Was due "` are translated as "देय: " and "देय था: ", followed by a date.
- Fragment-style strings whose use I could not see: `"No {nounPlural} {phrase}."`, `"Income {phrase}"`, `"Spending {phrase}"`, `"Allowed {lowercase}"`, `"No {lowercase} yet"`, `"No upcoming {noun}"`, `"{kind} contents"`. Gender, number and word order may be wrong for some noun/phrase combinations.
- `"us"` (translated "हमें") and `"to"` / `"To"` / `"Until"` ("तक") were translated with no context.
- `"{label} ..."` data-category lines (Privacy Policy) assume `{label}` is a bold label such as "Account data:". I fixed one entry that read badly.

## Gendered forms
- First-person questions use slash forms, e.g. "सकता/सकती हूँ" ("Can I sync…", "Can I upload…", "Which languages can I speak in?", "I forgot my password"). Hindi apps often rephrase to avoid the slash. Native reviewers may prefer a neutral phrasing.
- "Welcome back" is rendered "वापसी पर स्वागत है". "Hi {name}" is "नमस्ते {name}".
- Greetings: "Good morning" is "सुप्रभात", "Good afternoon" is "नमस्कार" and "Good evening" is "शुभ संध्या". Hindi has no standard "good afternoon".

## Length and UI fit
- Short labels such as "एस्केलेट करें" and "समय बढ़ाने का अनुरोध करें" are long for narrow buttons and tabs. "Extension"/"Extension approved" use the shorter "समय वृद्धि".
- Duration units are abbreviated "घं." and "दिन" (for `{count}h` / `{count}d` / `{value} h`). Confirm the abbreviation.
- `Cr` is rendered "करोड़" (crore) in compact amounts. Check that it fits, or whether "क." / "Cr" is preferred. Any "L" for lakh (if present in the code) is not covered by this catalog.

## Legal and policy text (best-effort, needs a legal or native review)
The Terms of Use and Privacy Policy sentences, for example "डेटा प्रतिधारण", "अस्वीकरण और दायित्व की सीमा", "डेटा फ़िड्युशियरी / नियंत्रक", "शिकायत अधिकारी" and the DPDP Act references. These are formal register and the legal vocabulary is approximate. The source itself says it is pending legal review.

## Other
- Mixed-script lines were kept as in the source. Names such as "हिन्दी", "मराठी" and "English" are kept. In "Dictate in English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali…" I wrote each language in its own script (ગુજરાતી, தமிழ், తెలుగు, বাংলা). Check that this is what product wants.
- Relative-date strings that fill a placeholder (`{relative}`, `{when}`, `{period}` used as "{period} कोई खर्च नहीं") assume the English-language fragments are replaced by Hindi ones elsewhere. Their grammar may be off.
- Placeholder-only grammar, such as "{name} को सूचित कर दिया गया है", assumes `{name}` is a person or object name. Postposition choice ("को", "में", "से") cannot adapt to the noun's gender.
- "TM-063", "TM-xxx" tickets, permission identifiers (`task.assign`), API/OAuth terms and file names are left in English.
- The Terms of Use brand name "Tablabs" and the company address are kept in Latin script. Only the city name "Ahmednagar" is rendered in Devanagari ("अहमदनगर").

## Update 2026-12-03 (238 newly added strings)
- `"{count, plural, one {Person} other {People}}"` and `"{count, plural, one {Post} other {Posts}}"` are left in English. The validator (`placeholders()` in `i18n/tools.mjs`) treats plain branch text such as `{Person}` as placeholders and rejects any translation. Needed: either a validator fix or a source change (e.g. `# person`). Hindi would be "व्यक्ति / लोग" and "पद / पद".
- `"becomes"` / `"changed"` (translated "बदलकर" / "बदला गया") have no context. Check them where they are shown (looks like a before/after diff).
- Sentences that embed a plural before fixed text (`{dob, plural, one {# कर्मचारी की} other {# कर्मचारियों की}} जन्म तिथि दर्ज नहीं है …`): grammar assumes the count is followed directly by the noun "कर्मचारी". Check that it reads naturally.
- Short time units `{days}d` = "{days} दिन" and `{hours}h` = "{hours} घं." (same abbreviation as before).
- "Dictate a task" = "बोलकर कार्य दर्ज करें" and "Fill form" = "फ़ॉर्म भरें". "Filled from what you said" = "आपके बोले अनुसार भरा गया".
- "तात्कालिकता" is used for "urgency" and "प्राथमिकता" for "priority" ("उच्च तात्कालिकता" / "उच्च प्राथमिकता"). Check that these are distinguishable enough.
- "Overdue = due in that period and still overdue or finished late" is rendered with "समय-सीमा पार = …"; the notation is a best-effort rendering of a chart legend.
- The "working draft" legal disclaimers (Privacy Policy and Terms of Use) use "कार्यरत मसौदा" and "कानूनी सलाहकार" (counsel). Needs legal/native review.
- Offline and sync banner phrases ("ऑफ़लाइन · सिंक हो रहा है…") assume a short status-bar width.
