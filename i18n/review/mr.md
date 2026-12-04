# Marathi (mr) — strings for native review

All 2,586 catalog strings are translated (best-effort by a non-native reviewer pass). Glossary: `i18n/glossary/mr.json`.

## Domain terms chosen (please confirm these fit how Indian Marathi-speaking users talk about the product)
- **Task = कार्य**, **Follow-up = पाठपुरावा**, **Deadline = अंतिम मुदत**, **Overdue = मुदत उलटलेले** (long; may be tight on narrow chips/badges — consider "विलंबित").
- **Escalate = वरिष्ठांकडे पाठवा** (long paraphrase; no short native single word). Short buttons may overflow.
- **Aging (tasks) = रखडलेली**, **Carry-forward = पुढे नेणे**: these are product concepts with no standard Marathi term.
- **Extension request = मुदतवाढ विनंती**, **Snooze = स्नूझ करा** (loanword kept; "पुढे ढकला" is an alternative).
- **Post/designation (hierarchy) = पद**, **Hierarchy = पदानुक्रम**, **Role = भूमिका**, **Employee = कर्मचारी**, **Manager = व्यवस्थापक**, **Administrator/Admin = प्रशासक**.
- **Accounts (expenses/income module) = खाती**, **Income = उत्पन्न**, **Expense = खर्च**. "खाती" could be misread as "user accounts" (also खाते); a native speaker may prefer "हिशेब".
- **Turnaround (time) = पूर्णता वेळ**: literal; consider "पूर्ण होण्यास लागलेला वेळ".
- **Assignee = नियुक्त व्यक्ती** is a bit stiff but gender-neutral.
- **Capture (task capture) = नोंदवा / नोंद**: chosen over a transliteration.
- **Dictate = बोलून सांगा** (voice input).
- Tech loanwords kept in Devanagari: डॅशबोर्ड, सिंक, ऑफलाइन/ऑनलाइन, पासवर्ड, ईमेल, टॅग, टेम्पलेट, इंटिग्रेशन्स, वर्कस्पेस, डिव्हाइस, ब्राउझर.

## Strings with placeholders whose surrounding grammar is a guess
These depend on what the code substitutes; word order/case endings may be wrong for some values.
- `Allowed {lowercase}`, `No {lowercase} yet`, `No {nounPlural} {phrase}.`, `No expenses {period}`, `No expenses {phrase}`, `Spending {phrase}`, `Income {phrase}`, `{status} by {name} {when}`, `Show {lowercase} tasks`, `No {lowercase} requests`, `No {lowercase} follow-ups`, `Export {noun} as CSV`, `The {noun} will sync…`: Marathi needs case endings/gender agreement with the substituted noun or phrase; I could not know the values. Prefer building these from separate full sentences.
- `{count}d` / `{count}h` / `{value} h` use abbreviations "दि." / "ता." (check width and convention).
- `Wk {format}` uses "आठ." for week (abbreviation is non-standard).

## Concatenated fragments (translated so that fragments read correctly in Marathi order when joined)
- `If an account exists for that address, we sent` + ` a 6-digit code to {destinationMasked}. It expires in 10 minutes.` -> "त्या पत्त्यावर खाते असल्यास, आम्ही" + " {destinationMasked} वर 6 अंकी कोड पाठवला आहे…". `We sent` + same fragment -> "आम्ही" + " … वर … पाठवला आहे". Verify the join looks right on screen.
- `I agree to the ` + {terms} + ` and ` + {privacy}: translated as "मी सहमत आहे: " followed by the links; Marathi needs a postposition after the linked noun ("…ला सहमत"), which a fragment split cannot express. Best fixed by turning it into one string with `{terms}` and `{privacy}` (the longer variant `I agree to the {terms} and {privacy}` is already translated as "…ला सहमत आहे").
- `Due `, `Was due `, `Recording `, `Today · `: trailing-space fragments; the date/time follows.

## Legal text (Terms of Use, Privacy Policy, liability, jurisdiction, DPDP/GDPR rights)
Translated faithfully but not reviewed by counsel or a native legal translator. Terms used: "अस्वीकरण आणि दायित्व मर्यादा", "डेटा फिड्युशरी / नियंत्रक", "उप-प्रक्रियाकर्ते", "अधिकारक्षेत्र", "तक्रार निवारण अधिकारी". Please have a native speaker check register and legal precision.

## Left in English on purpose
- Brand/product and technical tokens: tay, tay.co.in, Tablabs, Google Calendar, Outlook Calendar, Microsoft Teams, Gemini, Excel, PDF, CSV, GST, UPI, API, OAuth, SMS, OTP; permission identifiers (`employee.manage`, `task.view_all`, …); the Excel sheet name "Tasks" inside the bulk-upload hint; `yyyy-mm-dd`; `PREFIX-1234`; `true`/`false`.
- `Cr` (accounting credit/Crore abbreviation, context unclear): left unchanged; check meaning.
- Language names inside voice strings (`हिन्दी`, `मराठी`) were already native script in the source and kept; `English` kept there for consistency.

## Tone / register
Used the respectful standard software register ("तुम्ही"). Marked-gender forms avoided where possible; first-person FAQ questions use masculine forms ("मी… करू शकतो का?", "मी माझा पासवर्ड विसरलो") — a native reviewer may want a neutral phrasing.

## Length-sensitive labels to check on a phone screen
"वरिष्ठांकडे पाठवा", "मुदत उलटलेले", "प्रवेश भूमिका", "सामील होण्याची लिंक", "पुन्हा नियुक्त करा / वरिष्ठांकडे पाठवा", tab/column headers such as "सरासरी पूर्णता वेळ".

## Humour/idiom
"Everything on your plate" -> "तुमच्या ताटातील सर्व काही" (idiom carried over literally), "Your rough book" -> "तुमची रफ वही", "Nothing slips" -> "काहीही सुटत नाही": please confirm they sound natural.

## Update 2026-12-03 (final batch: 248 new strings)
All strings now translated (0 missing, 0 invalid). Glossary extended (post/sub-post, access role, urgency, assistant, etc.). Please review:
- `{count, plural, one {Person} other {People}}` is "व्यक्ती" in both branches (someone else wrote it; "लोक" is the alternative for the plural).
- Long ICU plural strings with grammatical agreement (`{dob, plural, …} no date of birth …`, `{joined, plural, …}`): used genitive forms "कर्मचाऱ्याची / कर्मचाऱ्यांची", "जणाची / जणांची". Check natural flow.
- Placeholder-dependent sentences (`Approved by {name} {relative}`, `Rejected by {name} {when}`, `requested {time}`): word order assumes the substituted value is a phrase such as "2 hours ago"; "requested {time}" = "{time} विनंती केली" may read oddly.
- Fragments for date ranges and periods ("{from} – {to} साठी", "गेल्या 30 दिवसांत") use "साठी" for "for" and "मध्ये/त" for "in"; may be inconsistent with older strings (`No expenses {phrase}`).
- `{years, plural, … at {org}}` -> "{org} मध्ये # वर्ष(े)": nested placeholder inside plural branch, verify rendering.
- "Wants to join as" -> "यांना असे सामील व्हायचे आहे": best-effort; label depends on layout (person name precedes?).
- "Top of the organisation" -> "संस्थेचे सर्वोच्च स्तर": check meaning in the hierarchy screen.
- "Missing: {fields}" -> "गहाळ: …" (alternative "अनुपस्थित"/"आवश्यक"). "Rescheduled" -> "पुन्हा नियोजित".
- "Accounts type" -> "खात्यांचा प्रकार" (see earlier note on "खाती").
- Draft-notice strings ("working draft … not legally binding … counsel"): "वकिलांच्या पुनरावलोकनानंतर" – legal register unverified.
- `{rule} (met)`/`(not met)` -> "(अट पूर्ण)"/"(अट अपूर्ण)" (screen-reader labels).
- Abbreviations `{days}d` -> "दि.", `{hours}h` -> "ता." (width/convention).
- "Spending" and "Expenses" both translate to "खर्च" (same as before).
