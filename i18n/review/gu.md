# Gujarati (gu) translation: items for native review

All 2,666 strings are translated and `node i18n/tools.mjs check` reports 0 missing and 0 invalid for `gu`. Terminology is in `i18n/glossary/gu.json`. The translation is best-effort and has not been reviewed by a native speaker.

## Domain terms chosen (please confirm they match what Gujarati users expect)
- **Escalate / Escalated** is rendered as the loanword "એસ્કેલેટ કરો / એસ્કેલેટ કરેલ". There is no everyday native term. An alternative is "ઉપરી સ્તરે મોકલો".
- **Overdue** is "મુદત વીતી ગયેલ". It is accurate but long for narrow table headers and chips. "વિલંબિત" or "મુદતવીતી" would be shorter.
- **Aging / aging task** (a task carried forward many times) is "જૂનું થતું / જૂનું થઈ રહ્યું છે". This is a literal rendering and may read oddly.
- **Carry-forward / Carried forward** is "આગળ લઈ જવું / આગળ લઈ ગયેલ". It is descriptive rather than an established term.
- **Accounts** (the expense and income feature) is "હિસાબ", while **Account** (a user account) is "ખાતું". Check that the two are not confusing next to each other.
- **Post** (a position in the hierarchy) is "પદ". **Role** is "ભૂમિકા". **Hierarchy** is "પદાનુક્રમ". These are formal and may be heavy for some users.
- **Snooze** is "સ્નૂઝ કરો", a loanword.
- **Capture** (a task by voice) is "નોંધો". This is a paraphrase, not a literal translation.
- **Assignee** is "જવાબદાર વ્યક્તિ", which is wordy. Possible shorter forms are "સોંપાયેલ" or "જવાબદાર".
- **Children** (the hierarchy sub-level label) is "ઉપ-સ્તર". The English was ambiguous, so this is a guess.
- **Cr** is left unchanged. It could mean credit or crore; the context was unclear.
- **"us"** (a standalone string) is "અમને". It is probably a link fragment inside a sentence and may need the right case in context.
- **Extension** (short label) is "સમય વધારો". **Extension request** is "સમય વધારવાની વિનંતી".
- **Birthday / Anniversary** is "જન્મદિવસ / વર્ષગાંઠ". Work anniversary is "કામની વર્ષગાંઠ".

## Gendered, agreement and register
- Password strength labels are "નબળી / સામાન્ય / સારી / મજબૂત". They were chosen to agree with the feminine noun "મજબૂતી". If the labels are used without that noun, check them.
- Verbs such as "ઉમેર્યું / કાઢી નાખ્યું / બનાવ્યું" use neuter or masculine past-tense agreement. For items with other genders (for example "ખર્ચ ઉમેર્યો", "આવક ઉમેરી") I tried to agree with the object. Some compound toast messages may still disagree.
- The respectful "you" (તમે) is used throughout. Greetings use "સુપ્રભાત / શુભ બપોર / શુભ સંધ્યા / નમસ્તે".

## Fragments built from several strings (word order may break)
- " a 6-digit code to {destinationMasked}. It expires in 10 minutes." and "If an account exists for that address, we sent" are partial sentences. They were translated so they read naturally when concatenated, but the order cannot be verified without seeing the UI.
- "I agree to the " is "હું સંમત છું: ". Gujarati postpositions come after the object, so a sentence assembled from "I agree to the " + {terms} may be unnatural. The full string "I agree to the {terms} and {privacy}" is translated properly.
- Strings with trailing or leading spaces (" · Syncing…", "Due ", "Today · ", "Recording ", "Not included in totals: ") keep the spacing, but the surrounding concatenation should be checked.
- Time and date fragments such as "Today{time}", "Tomorrow{time}", "{count}d" ("{count} દિ") and "{value} h" ("{value} ક") are shortened. Check them for fit and legibility.

## Plural handling
- Gujarati nouns often do not change form between one and other, so many `one`/`other` branches are identical (for example "# વર્ષ", "# ખર્ચ"). This is intentional.
- For "{dob, plural, …} no date of birth — add them…" and the similar joiner strings, I used the genitive ("# કર્મચારીની / # કર્મચારીઓની જન્મતારીખ નથી"). Please check these read well.

## Placeholders and code-like text
- Permission identifiers (employee.manage, task.view_all, and so on) and the sheet name "Tasks" are kept in English because they must match the product.
- Some keys use odd placeholder names (for example `{aPI_BASE_URL}`, `{vERSION_NAME}`, `{let}`, `{it}`). They are untouched.

## Length and UI fit
- Long labels worth a visual check on a phone: "કાર્યો ફરીથી સોંપો", "સમય વધારવાની વિનંતી", "મુદત વીતી ગયેલ", "આગળ લઈ જવાના સેટિંગ્સ સાચવ્યા", "મંજૂર કરો અને ઍક્સેસ આપો".

## Legal and policy text
- The Terms of Use and Privacy Policy sections (for example "Disclaimers and limitation of liability", "Governing law", "Data retention", DPDP rights) are a faithful but non-lawyer translation. The English source is itself marked as a draft pending legal review. A legal or native reviewer should check the Gujarati before it is shown to users.

## Mixed-script strings
- The strings "Auto detects English, हिन्दी and मराठी…" and "Auto-detect works for English, हिन्दी and मराठी…" keep the Devanagari language names as in the source so each language shows in its own script.

## Update 2026-12-03: batch of 146 new strings
- **Two plural strings not merged**: `{count, plural, one {Person} other {People}}` and `{count, plural, one {Post} other {Posts}}` are rejected by `tools.mjs merge`. The validator reads the English branch words `{Person}`, `{Post}` as placeholders (the branches contain no `#`), so no non-English translation can pass. Intended Gujarati: "{count, plural, one {વ્યક્તિ} other {લોકો}}" and "{count, plural, one {પદ} other {પદો}}". The tool or the English keys need a fix (for example `# person`), then these can be merged.
- **Urgency** (High/Medium/Low urgency) is rendered "તાકીદ", separate from Priority "પ્રાથમિકતા". Check that users see these as distinct, or whether the English is meant to be the same concept.
- **"Dictate a task"** is "બોલીને કાર્ય લખાવો"; "Fill form" is "ફોર્મ ભરો". Both are best-effort for short buttons.
- **"{rule} (met) / (not met)"** (password rules) is "(પૂર્ણ થયું) / (પૂર્ણ થયું નથી)". Check the wording against the rule text it follows.
- **"Organizational"** is "સંસ્થાકીય" and **"Top of the organisation"** is "સંસ્થામાં સૌથી ઉપર"; the context (hierarchy level) was inferred.
- **"Who reports to whom"** and **"Level {n} · reports to {parent}"** use "રિપોર્ટ કરે છે", matching the existing sub-post strings.
- **"Wants to join as"** is "આ તરીકે જોડાવા માંગે છે". It sits before a post name, so the order may need a visual check.
- **Time and sentence fragments**: "{count, plural, one {# minute before}...}" is "# મિનિટ પહેલા"; "# hour overdue" is "# કલાક મુદત વીતી ગઈ". "Pull to refresh" is "રિફ્રેશ કરવા નીચે ખેંચો".
- **Example phrases** (e.g. "Assign Q3 report to Priya by Friday") are translated in Gujarati word order with "Q3" kept; native users may phrase voice commands differently.
- **Privacy Policy / Terms draft notices** use "મુસદ્દો" (draft) and "કાનૂની સલાહકાર" (counsel); non-lawyer translation.
- **"Average hours..." / "Overdue = ..." chart notes** are literal; "Overdue =" reuses the long form "મુદત વીતી ગયેલ".
