# Kannada (kn) - strings for native-speaker review

Best-effort translation of the last ~80 strings; terminology follows `i18n/glossary/kn.json` and the existing catalog.

## Domain terms
- **post / sub-post = ಹುದ್ದೆ / ಉಪ-ಹುದ್ದೆ** (job title in the hierarchy), consistent with the existing catalog. Check that ಹುದ್ದೆ reads as "job title" and not "government post".
- **Level {n} · reports to {parent} = "ಹಂತ {n} · {parent} ಗೆ ವರದಿ ಮಾಡುತ್ತಾರೆ"** - the verb form is the neutral honorific plural.
- **Top of the organisation = "ಸಂಸ್ಥೆಯ ಅತ್ಯುನ್ನತ ಹಂತ"** - may be wordy.
- **Organizational = ಸಾಂಸ್ಥಿಕ**, **Accounts type = "ಖಾತೆಗಳ ಪ್ರಕಾರ"** ("Accounts" is the expense/income module here, not user accounts).
- **Withdraw = ಹಿಂಪಡೆಯಿರಿ** (withdrawing a request), **Wants to join as = "ಈ ಹುದ್ದೆಯಲ್ಲಿ ಸೇರಲು ಬಯಸುತ್ತಾರೆ"**.
- **Built-in rules = ಅಂತರ್ನಿರ್ಮಿತ ನಿಯಮಗಳು** (the offline rule-based parser); "ಅಂತರ್ನಿರ್ಮಿತ" may feel formal.
- **Dictate = "ಧ್ವನಿಯಲ್ಲಿ ಹೇಳಿ"** (say it by voice); **Voice input = "ಧ್ವನಿ ಇನ್‌ಪುಟ್"**; **sync center = "ಸಿಂಕ್ ಕೇಂದ್ರ"**.
- **Expand all / Collapse all = ಎಲ್ಲವನ್ನೂ ವಿಸ್ತರಿಸಿ / ಕುಗ್ಗಿಸಿ**, matching the existing sidebar strings.

## Grammar with placeholders / plurals
- `{from} to {to}` -> "{from} ರಿಂದ {to}" and "...ರಿಂದ {to} ವರೆಗೆ": the postposition after a placeholder (ರಿಂದ, ಗೆ) is attached with a space, because the value can be a date or name; sandhi is not applied.
- `{count, plural, one {# hour overdue} ...}` -> "ಗಡುವು ಮೀರಿ # ಗಂಟೆ(ಗಳು)" is a short label form; check it reads naturally. The plural "# ನಿಮಿಷಗಳ ಮೊದಲು" (one: "# ನಿಮಿಷ ಮೊದಲು") follows the existing catalog.
- "{count, plural, one {# person is waiting}...}": "ವ್ಯಕ್ತಿ"/"ಜನರು" with honorific verb "ಕಾಯುತ್ತಿದ್ದಾರೆ".
- "{names} ಎಂಬ ಹೆಸರಿನ ಒಬ್ಬರಿಗಿಂತ ಹೆಚ್ಚು ಜನರಿದ್ದಾರೆ" and the example "ಪ್ರಿಯಾ ಅವರಿಗೆ ನಿಯೋಜಿಸಿ": the example sentences were reordered to Kannada verb-final order, with the name "Priya" transliterated and "Q3" kept.
- "Filled from what you said: {fields}. {review}" -> "ನೀವು ಹೇಳಿದ ಮಾತಿನಿಂದ ತುಂಬಿಸಲಾಗಿದೆ: ..." is a literal-ish rendering.

## Known limitation: two strings left in English
`{count, plural, one {Person} other {People}}` and `{count, plural, one {Post} other {Posts}}` are kept identical to the English source. `tools.mjs` treats the bare words in the branches (no `#`) as placeholders and compares them with `\w`, which cannot match Kannada script, so any Kannada translation is rejected. The other languages appear to have the same workaround. The intended Kannada text is:
- `{count, plural, one {ವ್ಯಕ್ತಿ} other {ಜನರು}}`
- `{count, plural, one {ಹುದ್ದೆ} other {ಹುದ್ದೆಗಳು}}`
These need a validator fix (or a manual catalog edit) to take effect.

## Long text
- "A post is a job title, like Director or Manager. Each post has an access role ..." is a long help text; length is fine for a help panel but not checked on a phone layout.
- "Your expenses are not affected. Ask your administrator to update the server, then pull to refresh." - "pull to refresh" rendered as "ರಿಫ್ರೆಶ್ ಮಾಡಲು ಎಳೆಯಿರಿ"; confirm that this gesture wording is common.

## Legal text
No legal strings were in this batch.
