# Translator brief (used for every language)

You translate the user interface of **tay**, an AI task manager used in India (tasks, deadlines, follow-ups, extension requests,
reports, expenses and income "Accounts", organisations, employees, managers and administrators), from **English** into one language.
The source is `i18n/catalog/en.json` (`{ "English text": "English text" }`); you produce `i18n/catalog/<code>.json`
(`{ "English text": "translation" }`).

## Workflow (loop until finished)
1. `cd "/home/aditya/TAY project/Code" && node i18n/tools.mjs todo <code> 200` writes the next 200 untranslated strings to `i18n/work/<code>.todo.json` and prints how many remain.
2. Read that file, translate every value, and write the result with the Write tool to `i18n/work/<code>.done.json` as VALID JSON (`{ "English text": "translation", ... }`, same keys, escape quotes and backslashes).
3. `node i18n/tools.mjs merge <code>` validates and merges. It REJECTS entries whose `{placeholders}` or plural structure differ from the English; fix and re-submit the rejected ones.
4. Repeat until `todo` reports 0 remaining. Finish with `node i18n/tools.mjs check` (your language must show 0 missing, 0 invalid).
Strings may be added to `en.json` while you work: if `todo` reports new ones after you think you are done, translate them too.
Before the first batch, write a **glossary** of the ~60 most important terms for this language (task, follow-up, deadline, overdue, escalated, extension request, approve/decline, dashboard, organisation, employee, manager, administrator, category, notification, sync/offline, accounts, income, expense, report, settings, profile, sign in/out, password, OTP, assign, reassign, priority High/Medium/Low, status Pending/In progress/Completed/Overdue, team, hierarchy, join link, bulk upload, export…) to `i18n/glossary/<code>.json` (`{ "English term": "chosen translation" }`) and then use those terms **consistently everywhere**.

## Quality rules
* Natural, professional, correct grammar, in the native script of the language. Not word-for-word, not transliterated English: if a good native term exists in everyday product use, use it. Keep widely used loanwords where native speakers actually use them in apps (for example OTP, email, password where that is the norm in that language).
* Keep **unchanged**: `{placeholders}` (never translate the name inside braces), the ICU plural syntax `{count, plural, one {…} other {…}}` (translate only the texts inside the branches; every language here uses the categories `one` and `other`; keep `#` for the number), the product name **tay**, brand/product names (Google, Excel, PDF, CSV, QuickBooks, Gemini), acronyms (OTP, API, URL, QR, GST), emoji, numbers, and the `⟦ ⟧` characters if any.
* Keep leading/trailing spaces and the sentence-final punctuation style natural for the language (Hindi/Marathi may use `।`; Urdu uses `۔` and `؟`; keep `…`, `?`, `!`).
* Short UI labels (buttons, tabs, table headers) must stay short. Menu and button text should fit a phone screen: avoid long paraphrases.
* Never translate identifiers, enum values, file names, URLs, e-mail addresses or things that look like code. If a string is only an acronym, number, symbol or proper noun, return it unchanged.
* Tone: polite and clear, neutral register (use the respectful form of "you" that is standard for software in that language).
* Error/validation messages and confirmation prompts must read naturally as a complete sentence.
* Do not edit any file except `i18n/work/<code>.done.json`, `i18n/catalog/<code>.json` (via merge), `i18n/glossary/<code>.json` and `i18n/review/<code>.md`.

## Self-review
After the last batch, list in `i18n/review/<code>.md` (a short Markdown file) the strings you are least sure about and why (domain terms, idioms, gendered forms, length), so a native speaker can review them. Be honest: say where the translation is best-effort.
