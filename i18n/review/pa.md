# Punjabi (pa, Gurmukhi) translation: strings for native review

All 2,747 catalog strings are translated and pass validation (0 missing, 0 invalid). The last 413 strings were added in this pass, in the same terminology and register as the earlier ones. Glossary: `i18n/glossary/pa.json`. Everything below is best-effort and should be checked by a native speaker.

## Terminology choices to confirm
- **ਅਹੁਦਾ / ਉਪ-ਅਹੁਦਾ** (post / sub-post), **ਭੂਮਿਕਾ** (role) and **ਲੜੀ** (hierarchy) are used consistently. Check that "ਅਹੁਦਾ" (job position) reads naturally for the organisation hierarchy.
- **ਜ਼ਿੰਮੇਵਾਰ ਵਿਅਕਤੀ** (assignee) is a descriptive term and is long for some labels. The same applies to **ਮਿਆਦ ਵਧਾਉਣ ਦੀ ਬੇਨਤੀ** (extension request).
- **ਏਸਕੇਲੇਟ ਕਰੋ** (escalate) is a transliteration, kept short for buttons.
- **ਅੱਗੇ ਲਿਜਾਣਾ** (carry-forward) and **ਟਾਲੋ** (snooze) are my own renderings and may not be idiomatic. This includes the help text "What is carry-forward?" and "What is snooze?".
- **ਖ਼ਰਚਾ** (Spending, a period label such as "Spending this week") and **ਖ਼ਰਚ** (expense, the entry) are both in use. Confirm the split is natural and not confusing.
- **ਤਸਦੀਕ** (verification) is used for email and OTP verification. Check that it is the everyday word. "ਪੁਸ਼ਟੀ" is the alternative.
- **ਸਹਿ-ਪ੍ਰੋਸੈਸਰ** (sub-processor) and **ਏਕੀਕਰਨ** (integration) are formal coinages used in the legal text. Check them.
- **ਸਿੰਕ ਕੇਂਦਰ** (Sync centre) and **ਟਕਰਾਅ** (sync conflict) are my choices.
- **ਉਪਯੋਗਤਾ ਸੇਵਾਵਾਂ** (Utilities) is a category name. A more colloquial term, such as "ਬਿਜਲੀ-ਪਾਣੀ ਆਦਿ", may suit better.
- **ਐਡਮਿਨ** (admin) and **ਪ੍ਰਸ਼ਾਸਕ** (administrator) are both used. The older strings, which I kept, use "ਐਡਮਿਨ" for the portal and "ਮੈਨੇਜਰ ਜਾਂ ਐਡਮਿਨ", and "ਪ੍ਰਸ਼ਾਸਕ" elsewhere. Check that mixing them is acceptable.
- **ਸਾਪੇਖ ਮਿਤੀਆਂ** (relative dates, in the language-setting help text) is formal and may be too literary.
- **ਵ੍ਹਾਈਟ-ਲੇਬਲ ਬ੍ਰਾਂਡਿੰਗ**, **ਡਾਇਜੈਸਟ** and **ਅੰਦਰੂਨੀ ਨਿਯਮ** ("built-in rules", for the offline reader) are best-effort.

## Date words
- **"Yesterday"** is rendered **ਬੀਤਿਆ ਕੱਲ੍ਹ**. In Punjabi "ਕੱਲ੍ਹ" means both yesterday and tomorrow, and the existing "Tomorrow" is plain "ਕੱਲ੍ਹ". Check whether "ਬੀਤਿਆ ਕੱਲ੍ਹ" or "ਲੰਘਿਆ ਕੱਲ੍ਹ" is preferred.
- `"Yesterday{time}"` becomes "ਬੀਤਿਆ ਕੱਲ੍ਹ{time}". I could not see how `{time}` is formatted (leading space or separator), so spacing may need a check.
- `"Wk {format}"` is "ਹਫ਼ਤਾ {format}". It is a chart label and may be longer than the English.

## Strings built from fragments or placeholders (grammar may not fit every value)
- `"{rule} (met)"` and `"{rule} (not met)"` give "(ਪੂਰੀ ਹੋਈ)" and "(ਪੂਰੀ ਨਹੀਂ ਹੋਈ)". The feminine form assumes `{rule}` is a feminine noun ("ਲੋੜ"). It may not agree for every rule.
- `"Approved by {name} {when}"`, `"Rejected by {name} {when}"` and `"Was due {date}"` assume `{when}` / `{date}` read as "<time> ਮਨਜ਼ੂਰ ਕੀਤਾ ਗਿਆ". For relative phrases such as "2 hours ago" this should read "2 ਘੰਟੇ ਪਹਿਲਾਂ", but I could not verify it.
- `"Done {from} → {to}"`, `"Updated {from} → {to}"` and `"Rescheduled {from} → {to}"` are short status-history lines. Check word order next to the arrow.
- `"Filled from what you said: {fields}. {review}"` and `"{text}. Open sync center."` join sentences from parts.
- The `"Spending {from} – {to}"`, `"No expenses {from} – {to}"` and `"Nothing received {from} – {to}."` families are written without a verb for a date range. They read as headings, such as "{from} – {to} ਖ਼ਰਚਾ". The word order for "ਲਈ"/"ਵਿੱਚ" varies between the near-duplicate English keys.
- `"Workload across {count} active people. Busiest: {name} with {open} open and {overdue} overdue."` is a long assembled sentence for screen readers and summaries.
- `"Level {n} · reports to {parent}"` and `"Member since {date} · Joined {name} on {joined}"`: word order was rearranged around the placeholders.
- `"us"` is translated "ਸਾਡੇ". It is used only in "Join {org} on {app}:" when there is no organisation name, so it reads "ਸਾਡੇ ਨਾਲ ਜੁੜੋ". Check that the combined sentence is correct.
- `"{count, plural, one {# minute before} other {# minutes before}}"` has the same Punjabi text in both branches ("ਮਿੰਟ ਪਹਿਲਾਂ"), which is correct because the noun does not inflect after a number.

## Gendered forms
- **"Which languages can I speak in?"** uses the slash form "ਸਕਦਾ/ਸਕਦੀ ਹਾਂ". A neutral rephrasing may be preferred.
- **"You’ve read everything. Nice work."** and **"You are all caught up"** are rendered "ਤੁਸੀਂ ਸਭ ਕੁਝ ਦੇਖ ਚੁੱਕੇ ਹੋ" and "ਸ਼ਾਬਾਸ਼!". "Caught up" is idiomatic in English. A more natural Punjabi phrasing, such as "ਤੁਸੀਂ ਸਭ ਕੁਝ ਨਿਪਟਾ ਲਿਆ ਹੈ", may be better.
- **"Wishing you a very happy birthday…"** is a greeting. Check that the register is right for a workplace message.
- **Greetings** "ਜੀ ਆਇਆਂ ਨੂੰ" ("Welcome") and "ਵਾਪਸ ਜੀ ਆਇਆਂ ਨੂੰ" ("Welcome back") are standard Punjabi, but check "Welcome back".

## Legal text (needs review by a native speaker and by counsel)
The Terms of Use and Privacy Policy sentences are in a formal register. Check the legal vocabulary: **ਗੋਪਨੀਅਤਾ ਨੀਤੀ**, **ਸਹਿ-ਪ੍ਰੋਸੈਸਰ**, **ਕੰਮ-ਚਲਾਊ ਖਰੜਾ** (working draft), **ਕਾਨੂੰਨੀ ਸਲਾਹਕਾਰ** (counsel), **ਮੁਅੱਤਲ ਜਾਂ ਸਮਾਪਤ** (suspend or terminate), **ਸੀਮਤ ਲਾਇਸੰਸ** (limited licence), **ਗੰਭੀਰ ਉਲੰਘਣਾ** (material breach), **ਮਲਕੀਅਤ** (ownership) and **ਬਾਲਗ਼ ਹੋਣ ਦੀ ਉਮਰ** (age of majority). Strings to look at:
- "We do not sell personal data. We share it only with…"
- "We may use trusted AI sub-processors under contracts…"
- "You retain ownership of the tasks, recordings…"
- "You may stop using the Service and request deletion…"
- "We aim for high availability but do not guarantee uninterrupted service…"
- "You are responsible for the tasks you save… safety-critical, legal or medical deadlines" ("safety-critical" is rendered "ਸੁਰੱਖਿਆ ਪੱਖੋਂ ਨਾਜ਼ੁਕ")
- "When you allow voice transcription, your recordings are sent to Google’s Gemini service…"
- The two "working draft" disclaimers (privacy policy and terms of use).
- The bullet fragments "use automated means to create accounts…", "upload unlawful, infringing or malicious content…" and "withdraw consent, for example…". They follow a lead-in such as "You agree not to:", which I rendered "ਤੁਸੀਂ ਇਹ ਨਾ ਕਰਨ ਲਈ ਸਹਿਮਤ ਹੋ:". I wrote the bullets as verbal nouns ("...ਵਰਤਣਾ", "...ਅੱਪਲੋਡ ਕਰਨਾ"). Check that they read correctly under that lead-in.

## Length
Likely to be long on small screens: "Verification code, {entered} of {total} digits entered" (screen-reader label), "Uploads need a connection", "Use server version", "Voice & form task capture" (heading) and "Voice capture and AI suggestions".

## Kept in English by design
Q3, UPI, API, CSV, PDF, Excel, OS, SMS, OTP, Gemini, Google, Microsoft 365, Outlook.com, INR, PNG/JPG/SVG, the example `PREFIX-1234` and `com.example.app`, the date format `yyyy-mm-dd`, and the sheet name "Tasks". The sheet name stays in English because it must match the template.
