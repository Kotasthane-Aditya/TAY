# Malayalam (ml) translation: strings for native review

All 2,685 strings are translated (best-effort, by a non-native translator). Glossary: `i18n/glossary/ml.json`. Please have a native speaker review the following.

## Domain terms chosen (check these first, as they appear everywhere)
- **Task = "ടാസ്ക്"** (loanword). Native options such as "ജോലി" or "ചുമതല" are ambiguous ("ജോലി" also means job or work), so the loanword was kept. Written without a ZWNJ ("ടാസ്ക്", not "ടാസ്‌ക്"); a native reviewer may prefer the ZWNJ form.
- **Deadline / Due date = "അവസാന തീയതി"**; **Overdue = "കാലാവധി കഴിഞ്ഞു / കാലാവധി കഴിഞ്ഞത്"**. This is natural but long for narrow table headers. "Due" alone is also "അവസാന തീയതി".
- **Escalate = "ഉയർന്ന തലത്തിലേക്ക് അയയ്ക്കുക"** ("send to a higher level"). It is long for button labels and may need shortening, for example "ഉയർത്തുക". There is no short everyday Malayalam term for "escalate" in apps.
- **Extension request = "സമയം നീട്ടാനുള്ള അഭ്യർത്ഥന"**; the action "Request extension" is "സമയം നീട്ടാൻ അഭ്യർത്ഥിക്കുക". These are long.
- **Assign / Reassign = "ഏൽപ്പിക്കുക / വീണ്ടും ഏൽപ്പിക്കുക"**, **Assignee = "ചുമതലക്കാരൻ"** (masculine form used generically; "ചുമതലക്കാർ" for plural). Gender neutrality is a concern.
- **Post / designation = "തസ്തിക"**, sub-post "ഉപതസ്തിക". "Hierarchy" is "ശ്രേണി". Confirm that employees will understand "തസ്തിക" as their job title.
- **Accounts (the income and expense section) = "കണക്കുകൾ"**, while a user account is "അക്കൗണ്ട്". Check that both read clearly side by side.
- **Pending = "തീർപ്പാക്കാത്തത്"** (unresolved or undecided). For tasks, a plainer "ബാക്കിയുള്ളത്" might sound more natural.
- **Employee = "ജീവനക്കാരൻ"** (masculine singular), plural "ജീവനക്കാർ". Gendered singular forms appear in a few places, for example "ജീവനക്കാരൻ്റെ ...", "ചുമതലക്കാരൻ്റെ മാനേജർ".
- **Carry-forward = "മുന്നോട്ട് കൊണ്ടുപോകൽ"**; **Aging = "പഴക്കം ചെന്നത്"**; **Snooze = "സ്നൂസ്"** (transliterated); **Capture = "ക്യാപ്ചർ"**; **Turnaround = "പൂർത്തീകരണ സമയം"**; **Whitelist = "വൈറ്റ്‌ലിസ്റ്റ്"**. These are best-effort. A native product term may exist for some of them.
- **Join link = "ചേരാനുള്ള ലിങ്ക്"**.
- **Sync = "സിങ്ക്"**, **Conflict = "പൊരുത്തക്കേട്"**, **Offline/Online** are transliterated.

## Register, grammar and idiom
- Sentences use the plain respectful register, with no "താങ്കൾ" and no explicit "നിങ്ങൾ" in most prompts. Imperatives such as "...ചെയ്യുക" are used throughout. Confirm that this tone suits the product.
- Plural branches: `one` and `other` are often identical in form (for example "# ദിവസം", "# വർഷം", "# മണിക്കൂർ"), because Malayalam does not pluralise nouns after numerals the way English does. Both branches are kept as the plural syntax requires.
- Possessives and suffixes after placeholders, such as "{name}-ന്", "{org}-ൽ", "{email}-ലേക്ക്", use a hyphen. If the placeholder value ends in a Latin letter, the hyphen is the common convention. A native reviewer should confirm the suffix choice (ന് / ൻ്റെ / ൽ / ലേക്ക്) reads naturally, especially for names such as "{name}-ൻ്റെ".
- Greetings: "Good morning/afternoon/evening" use "സുപ്രഭാതം / ശുഭ മധ്യാഹ്നം / ശുഭ സായാഹ്നം". "ശുഭ മധ്യാഹ്നം" is somewhat formal.
- Birthday and anniversary messages ("ജന്മദിനാശംസകൾ", "ജോലി വാർഷിക ആശംസകൾ") and the greeting email body were written freely, so please check the tone.

## Legal and long-form text (needs native and legal review)
Privacy Policy and Terms of Use paragraphs are translated faithfully but read as formal translations. They are marked in the source as working drafts pending legal review:
- the "Disclaimers and limitation of liability" paragraph ("The Service is provided “as is”...")
- the "You may stop using the Service..." termination paragraph
- the DPDP-related rights ("nominate another person to exercise your rights...", "lodge a complaint with the Data Protection Board of India...")
- "Governing law" (Ahmednagar courts)
- the "We do not sell personal data..." sub-processor paragraph, and the AI-training paragraph ("We may use trusted AI sub-processors...")
- the company legal-name string "Tablabs Technology Pvt. Ltd., ..." (company name kept in Latin; only the place names were transliterated: അഹമ്മദ്നഗർ, മഹാരാഷ്ട്ര, ഇന്ത്യ)

## Items kept in English deliberately
AI, API, OTP, SMS, UPI, PDF, CSV, Excel, Gemini, Google Calendar, Outlook Calendar, Microsoft Teams, GST, DPDP, TLS/AES, permission identifiers such as `task.assign`, and the autonyms English / हिन्दी / मराठी in the voice-language hints. Date format hints (`YYYY-MM-DD`, `PREFIX-1234`) are unchanged.

## Likely length problems on phone screens
"ഉയർന്ന തലത്തിലേക്ക് അയയ്ക്കുക" (Escalate), "സമയം നീട്ടാൻ അഭ്യർത്ഥിക്കുക", "ടാസ്ക് വീണ്ടും ഏൽപ്പിക്കുക", "പൂർത്തിയായതായി അടയാളപ്പെടുത്തുക" (Mark complete / Mark done) and the status chips "കാലാവധി കഴിഞ്ഞു" and "പുരോഗതിയിൽ" are longer than the English. Please check them in the Android UI and table headers.

## Short strings that may be context-dependent
- "Due" (alone) and "Due " (with trailing space) are both "അവസാന തീയതി"; the trailing space was preserved.
- "to / To" is "വരെ" and "From" is "മുതൽ". These work for date ranges but not for other uses.
- "Children" (hierarchy) is "ഉപ-വിഭാഗങ്ങൾ" ("sub-categories"), a guess because the context was missing.
- "Fair" (password strength) is "ശരാശരി", "Good" is "നല്ലത്", "Weak" is "ദുർബലം" and "Strong" is "ശക്തം".
- "Nothing slips", "Nice work!", "Got it" and similar microcopy were adapted loosely.
- "Cr" is kept as is (credit abbreviation).
- "Challenge not found. Start again." was translated as "വെരിഫിക്കേഷൻ കണ്ടെത്തിയില്ല", interpreting "challenge" as the OTP verification challenge. Confirm this reading.
- "Pick what fits best today" and "Your rough book" ("നിങ്ങളുടെ കുറിപ്പ് പുസ്തകം") are idiomatic guesses.

## Rejected during merge
One entry was rejected: "Your saved tasks are still available —". The English key had been replaced by a `{link}` variant in `en.json` mid-run; the new key was translated, so nothing is missing.

## Update 2026-12-03: 77 newly added strings (now 2,751/2,751 translated)
Terminology follows the glossary above. Please check:
- **Plural-only noun labels left in English.** `{count, plural, one {Person} other {People}}` and `{count, plural, one {Post} other {Posts}}` are intentionally unchanged. The merge validator treats the bare words `Person`/`People`/`Post`/`Posts` inside the branches as placeholders and rejects any translated text (the same entries are unchanged in other languages). Preferred Malayalam is `{count, plural, one {വ്യക്തി} other {ആളുകൾ}}` and `{count, plural, one {തസ്തിക} other {തസ്തികകൾ}}`; the tool or the code should be adjusted to allow these, otherwise users see English.
- "Dictate a task" / "Type or dictate": "പറഞ്ഞു നൽകുക" ("say it to enter"). There is no short established app term; "ശബ്ദത്തിലൂടെ നൽകുക" is an alternative.
- "Built-in rules" = "ഇൻബിൽറ്റ് നിയമങ്ങൾ" (offline rule-based parsing): a transliterated loanword; check that it is understood.
- "Top of the organisation" and "Who reports to whom" (hierarchy tab): "സ്ഥാപനത്തിൻ്റെ ഏറ്റവും മുകളിൽ", "ആർ ആർക്ക് റിപ്പോർട്ട് ചെയ്യുന്നു". The tone is somewhat literal.
- "Organizational" (no context; probably a type or scope label) = "സ്ഥാപനപരം". "Accounts type" = "കണക്കുകളുടെ തരം". Both are guesses.
- "Wants to join as" = "ഇങ്ങനെ ചേരാൻ ആഗ്രഹിക്കുന്നു" (shows the post a joiner requested); check that it reads naturally as a label.
- Plural branches with identical `one`/`other` forms (hours overdue, minutes before): Malayalam does not pluralise after numerals.
- Hours/minutes: "# മണിക്കൂർ കാലാവധി കഴിഞ്ഞു" and "# മിനിറ്റ് മുമ്പ്" were written as chip or label text; check fit.
- Example sentences ("Assign Q3 report to Priya by Friday", "Spent 450 on a cab") were localised into natural Malayalam; "Q3" and "5pm" were kept as "Q3" and "വൈകിട്ട് 5".
- "Your expenses are not affected… pull to refresh": "താഴേക്ക് വലിച്ച് റിഫ്രെഷ് ചെയ്യുക" (pull-to-refresh gesture wording) is best-effort.
- "A post is a job title…": "തസ്തിക" is explained as "ജോലിപ്പേര്"; confirm that this explanation is clear to non-office users.
- Suffix "-ന്" after placeholders ("{parent}-ന്", "{name}-നുള്ള") follows the earlier convention.

Merge rejections this round: the two plural labels above (placeholder-validator limitation; kept unchanged in English). No other rejections.
