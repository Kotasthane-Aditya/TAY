# Tamil (ta) translation: strings for native-speaker review

All 2,666 catalog strings are translated (best-effort, by a non-native translator). Glossary: `i18n/glossary/ta.json`.

## Domain terms chosen (please confirm they match common Tamil app usage)
- **Follow-up** = பின்தொடர்தல் (verb: பின்தொடர்). Alternatives: தொடர் நடவடிக்கை.
- **Escalate / Escalated** = உயர்த்து / உயர்த்தப்பட்டது. Chosen for brevity; "உயர்த்து" alone can read as "raise" and may be ambiguous. A longer option is "உயர்நிலைக்கு அனுப்பு".
- **Overdue** = காலம் கடந்தது (status). "தாமதமானது" is a possible alternative.
- **Aging / aging alert threshold** = நீண்டநாள் நிலுவை. Invented compound for "tasks carried forward too many times"; no standard term.
- **Carry-forward / Carried forward** = முன்கொண்டுசெல்லல் / முன்கொண்டுசெல்லப்பட்டது. Formal and a bit long.
- **Post (organisation position)** = பதவி, versus **Role (permission set)** = பங்கு. "பங்கு" can also mean "share"; confirm it reads as "role" in this UI.
- **Reports to** = பதிலளிக்க வேண்டியவர் / "{name}-க்குப் பதிலளிக்க வேண்டும்". Best effort; "மேலதிகாரி" may be more natural for a label.
- **Reporting manager** = மேற்பார்வை மேலாளர்.
- **Extension request** = காலநீட்டிப்பு கோரிக்கை; **Request extension** = காலநீட்டிப்பு கோரு.
- **Attachments** = இணைப்புக் கோப்புகள், **Link** = இணைப்பு, to avoid clash between "attachment" and "link".
- **Join link** = சேர்வதற்கான இணைப்பு (long; shorten if it overflows buttons).
- **Turnaround time** = நிறைவு நேரம் (average time from creation to completion).
- **Snooze** = ஒத்திவை; **Reschedule** = மறுதிட்டமிடு.
- **Accounts** (income/expenses feature) and **Account** (user account) both = கணக்கு(கள்). The source does not distinguish them.
- **Spending** = செலவினம், **Spent** = செலவழித்தது.
- **Fair** (password strength) = சராசரி. "ஓரளவு" may be better. **Good** = நன்று, **Strong** = வலுவானது, **Weak** = பலவீனமானது.
- Kept as transliterated loanwords: டாஷ்போர்டு (dashboard), ஆஃப்லைன்/ஆன்லைன், புஷ், லோகோ, வார்ப்புரு (template, native term), சிஸ்டம் (for the "System" theme and "System roles").
- **Light / Dark** (theme) = ஒளி / இருள்; **Theme** = தோற்றம் (the same word is used for "Appearance").

## Short labels that may be unclear or ambiguous (source gives no context)
- `Due from` / `Due to` = நிறைவு தேதி முதல் / வரை (assumed a due-date range filter). `From` = தொடக்கம், `To` = முடிவு, `to` = வரை, `us` = எங்களை.
- `Cr` left unchanged (assumed "Credit" abbreviation).
- `Children` = கீழ்நிலைகள் (hierarchy children).
- `Board` = பலகை; `Flags` = குறியீடுகள்; `Frequency` = அடிக்கடி (may need "எத்தனை முறை" or "இடைவெளி").
- `Allowed {lowercase}` = அனுமதிக்கப்பட்டது {lowercase}; the word order for the injected placeholder may be wrong.
- `Pick the date`-style placeholders such as `{phrase}` in "No expenses {phrase}", "Income {phrase}", "Spending {phrase}", "No {nounPlural} {phrase}." and "Moved to {label}" assume the injected English-origin text; Tamil word order may need changing once the real inserted phrases are known.
- `{verb} {from} → {to}` is unchanged; verbs injected at runtime (`changed`, `becomes`) are translated separately as ஆகிறது / மாற்றப்பட்டது and may not match.
- `Today · ` was rejected by `merge` (not an English source string, trailing-space variant), so it has no entry; check whether the code still uses it.

## Gendered / honorific forms
- Neutral, polite register throughout (verbs in the polite imperative: "-ங்கள்" for sentences addressed to the user, bare stem for short button labels such as சேர், நீக்கு, சேமி). Please check whether button labels should use the polite form.
- Person nouns use neutral forms (நபர், உறுப்பினர், பணியாளர்) without gender marking; "அவர்" and "அவர்கள்" are used for singular and plural third person.

## Length risks
- Tamil text is typically 20 to 40 percent longer than English. Check these on a phone screen: "சேர்வதற்கான இணைப்பு", "நீண்டநாள் நிலுவை எச்சரிக்கை வரம்பு", "முன்கொண்டுசெல்லல் & நீண்டநாள் நிலுவை", "காலநீட்டிப்பு கோரிக்கைகள்", the bulk-actions row, and tab labels such as "ஒத்திசைவு மையம்".
- Time abbreviations use "நா" for days and "ம" for hours (e.g. `{count}d` and `{count}h`); confirm these abbreviations are understood.

## Legal and policy text (best-effort, needs legal and native review)
- Terms of Use, Privacy Policy and DPDP/GDPR passages (data fiduciary = தரவு நம்பகப் பொறுப்பாளர், grievance officer = குறைதீர் அதிகாரி, sub-processors = துணைச் செயலாக்குநர்கள், limitation of liability) are translated faithfully but have not been checked by a lawyer. The source itself says these are drafts pending legal review.

## Other notes
- Voice-language list strings use Tamil names for languages in running text (ஆங்கிலம், இந்தி, மராத்தி …) but keep the native-script names `English`, `हिन्दी`, `मराठी` where the source shows them as examples of auto-detect.
- Permission identifiers (`employee.manage`, `task.view_all`, …), example e-mails and `PREFIX-1234`-style formats were left in English.
- Example sentences (for example "Spent 450 on a cab", "Send Q3 budget report to finance") were localised as sample dictation, with amounts and the `Q3` label kept.

## Update 2026-12-03: 146 newly added strings (catalog now 2,751/2,751)
- **Validator limitation (not translated):** `{count, plural, one {Person} other {People}}` and `{count, plural, one {Post} other {Posts}}` are left identical to English. `tools.mjs` reads the bare branch words (no `#`) as placeholders, so any Tamil text is rejected. Intended Tamil: `{count, plural, one {நபர்} other {நபர்கள்}}` and `{count, plural, one {பதவி} other {பதவிகள்}}`. Fix the validator or add `#` to the English keys, then re-translate.
- `Organizational` (short label) = நிறுவனம் சார்ந்தது; no context, may be a filter/tag name. Existing `Organizational tasks` = நிறுவனப் பணிகள்.
- `Top of the organisation` = நிறுவனத்தின் உச்சநிலை; `Who reports to whom` = யார் யாருக்குப் பதிலளிக்கிறார்கள். Best effort for hierarchy-screen wording.
- `Wants to join as` = இவ்வாறு சேர விரும்புகிறார் (3rd-person singular, gender-neutral; may need a plural-safe form).
- `Moved to In progress` / `Moved to Pending` use the quoted status words “செயலில்” / “நிலுவையில்”, which read slightly stiff.
- Spending/Income period phrases (`this month`, `last 30 days`, `{from} – {to}`) are separate full strings, so word order is natural; the ones without a trailing noun (for example "இந்த மாதம் வருமானம்") are terse headings.
- `{text}. Open sync center.` uses the bare imperative `திற` (button style); sentences addressed to the user use `-வும்`.
- `Your expenses are not affected ... pull to refresh` = இழுத்துப் புதுப்பிக்கவும்; confirm this matches the Android gesture wording.
- `Urgent reminders by text message...` extended with "அதைச் சுயவிவரத்தில் சேர்க்கவும்" for "Add one under Profile".
- `Level {n} · reports to {parent}` = நிலை {n} · {parent}-க்குப் பதிலளிக்கும் (same "reports to" caveat as above).
- Draft-notice strings for Terms and Privacy follow the existing wording; still need legal review.
