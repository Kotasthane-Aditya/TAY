# Urdu (ur) review notes

All 2,586 strings are translated (machine-assisted, best effort). A native Urdu speaker should review the points below. Glossary: `i18n/glossary/ur.json`.

## Domain terms (chosen, but worth confirming)
- **Escalate / Escalated**: "بالا افسر کو بھیجیں" / "بالا افسر کو بھیجا گیا". Descriptive and long; a shorter everyday term may be preferable for buttons.
- **Follow-up**: kept as the loanword "فالو اپ" (common in Urdu app usage); there is no widely used single native word.
- **Overdue**: "تاخیر شدہ". Understandable but slightly formal; "مقررہ وقت سے تاخیر" is an alternative.
- **Aging (tasks)** and **Carry-forward**: "پرانے ہوتے کام" and "آگے بڑھانا". Best-effort calques; the concept is niche.
- **Snooze**: "موخر کریں" (postpone). Fits the meaning but is not the usual app word.
- **Turnaround time**: "تکمیلی وقت". Coined; a native speaker may prefer another phrase.
- **Post (designation)**: "عہدہ", with "منصب" used once in prose. **Role**: "کردار". Confirm that the two are clearly distinct for users.
- **Administrator**: "منتظم" in prose, "ایڈمن" in short labels and role names ("ایڈمن ڈیش بورڈ"). Check this mix is acceptable.
- **Accounts (finance feature)**: "حسابات"; **Account (user account)**: "اکاؤنٹ". Possible confusion where both appear on the same screen.
- **Capture (voice/task entry)**: "درج کریں" / "اندراج". "Capture" has no neat Urdu equivalent.
- **Sub-post / Children (hierarchy)**: "ذیلی عہدہ" / "ذیلی".
- **Data fiduciary / controller** (privacy policy): "ڈیٹا فِڈیوشری / کنٹرولر" is transliterated. **Legal texts** (privacy policy, terms, limitation of liability) are best-effort and need legal and native review. The source itself says it is pending counsel review.

## Gender and register
- **Greeting email template** "Hi {first},…": "{first} صاحب/صاحبہ، السلام علیکم،". The "صاحب/صاحبہ" hedge is clumsy because gender is unknown. Consider dropping it or using the plain name.
- **Greetings**: "Hi {name}," became "{name}، السلام علیکم،". "Good afternoon, {name}" became "دوپہر بخیر، {name}". Confirm the tone.
- **First-person strings** such as "I agree to the…" ("میں اتفاق کرتا ہوں") and "Which languages can I speak in?" ("میں … بول سکتا ہوں؟") use the masculine form. A gender-neutral rewrite may be wanted. "I forgot my password" is also masculine ("میں … بھول گیا").
- **"{name} (me)"**: "{name} (میں)". Acceptable but may read oddly.
- **Yesterday**: "گزشتہ کل" ("کل" alone means both yesterday and tomorrow). **Tomorrow**: "کل". Check both.

## Mixed script, RTL and punctuation
- Placeholders such as `{name}`, `{org}` and `{count}` and Latin product names (tay, tay.co.in, Google, Gemini, Excel, PDF, CSV) are kept intact. Their position in sentences was chosen by hand; please check the mixed-direction rendering in the app.
- Strings with `→` (for example "Settings → Integrations") became "ترتیبات ← انٹیگریشنز", with the arrow reversed for RTL reading order. Please check how it renders.
- Language endonyms in "Auto detects English, हिन्दी and मराठी…" are kept in their own scripts, as in the English source. Other language names in prose are in Urdu (ہندی، مراٹھی…).
- Leading and trailing spaces are preserved. Truncated fragment strings such as "I agree to the " (a following link), " a 6-digit code to {destinationMasked}…", "Due " and "Recording " depend on how the UI concatenates them. In RTL layouts the word order may need adjusting.
- Strings such as "{count}d" and "{count}h" (day and hour suffixes) became "{count}د" and "{count}گ". These are unusual abbreviations; consider "{count} دن" or "{count} گھنٹے", or keep the Latin d/h.
- Imperative short labels such as "Add", "Close" and "Save" use the polite "-یں" form.
- "Cr" (credit) was left unchanged.

## Length
- Some button and menu labels are long: "تاخیر اور بالا افسر کو بھیجنا", "کام بالا افسر کو بھیجیں", "منظور کریں اور رسائی دیں". Check that they fit on phone screens.

## Plurals
- Urdu nouns for "task" and "role" are the same in singular and plural ("کام", "کردار"). The `one` and `other` branches are therefore identical for several strings. This is intentional.

## Update (second pass: about 238 new strings)
Terminology follows the glossary. New glossary entries: urgency "فوریت", access role "رسائی کا کردار", entry "اندراج", sync conflict "تنازع", "ضم کریں" for merge.
- **`{count, plural, one {Person} other {People}}` and `{count, plural, one {Post} other {Posts}}`**: left in ENGLISH. The merge validator reads the words inside the branches as placeholders and rejects any translation. Urdu equivalents would be "شخص / افراد" and "عہدہ / عہدے". Either change the source to use `#`, or relax the validator.
- **"{urgency} urgency"** became "{urgency} فوریت" (for example "اعلیٰ فوریت"). Check that the placeholder is filled with an Urdu word. "High priority / Medium priority / Low priority" are "اعلیٰ / درمیانی / کم ترجیح".
- **"Top of the organisation"**: "تنظیم کی چوٹی" is literal; "تنظیم کی اعلیٰ ترین سطح" may sound more natural.
- **"Wants to join as"**: "اس حیثیت سے شامل ہونا چاہتا ہے" uses the masculine form. The person's gender is unknown.
- **Work-anniversary email** ("Congratulations on completing {years} years at {org}"): keeps the clumsy "صاحب/صاحبہ" greeting used in the birthday email. "{years}" is the same in singular and plural.
- **Plural branches that are identical in Urdu** ("کام", "ترجیح", "سال", "بار", "منٹ پہلے", "فلٹر لاگو"): this is intentional.
- **"{verb} {from} → {to}"** uses "←" for RTL. Check it renders correctly with a placeholder in front.
- **"becomes" / "changed"** are diff words ("بدل کر" / "تبدیل ہوا"). They are best-effort, because the context (a list of suggested changes) is unclear.
- **"Escalate tasks" / "Reassign tasks" / "Show escalated tasks"**: long phrases ("بالا افسر کو بھیجے گئے کام دکھائیں") that may not fit in a toggle label.
- **"Flag a task as aging ... carried forward 1 time"**: written as "1 بار" (no plural form is needed).
- **Dictation**: "بول کر لکھوائیں" is used, as in the earlier strings.
- **Draft privacy policy and terms of use notices** ("working draft ... not yet legally binding"): "قانونی مشیر" for counsel and "پابند کن" for binding. Needs legal and native review.
- **"Level {n} · reports to {parent}"**: "سطح {n}". Check how this appears in the hierarchy view.
- **"(Read with built-in rules.)"**: "بلٹ اِن قواعد" is best-effort wording for the offline rule-based parser.
