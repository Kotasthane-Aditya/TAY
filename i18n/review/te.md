# Telugu (te) — strings for native-speaker review

Machine-assisted translation, best-effort. All 2,666 catalog strings are translated and pass `tools.mjs check`. Glossary: `i18n/glossary/te.json`.

## Domain terms chosen (confirm these are what Telugu users of work apps expect)
* **task = పని / పనులు** (not the loanword "టాస్క్"). "Task manager" is kept as "టాస్క్ మేనేజర్" because it is a product/screen name.
* **post / designation = పదవి** (position in the hierarchy), **role = పాత్ర**, **hierarchy = శ్రేణి**. "పదవి" can sound formal or political; alternatives are "హోదా" or "స్థానం".
* **Children** (hierarchy sub-levels) = "ఉప-స్థాయిలు" and **sub-post = ఉప-పదవి**: best guess, short label with little context.
* **escalate = ఉన్నతస్థాయికి పంపండి** (a long phrase, may be too wide for buttons). A short alternative would be "పై స్థాయికి".
* **overdue = గడువు దాటింది** (status), "గడువు దాటిన/దాటినవి" in counts. **aging = పాతబడుతున్నవి**, **carry-forward = తరలింపు**: unusual product terms, best-effort.
* **follow-up = ఫాలో-అప్** (loanword, as commonly used in apps). **snooze = స్నూజ్**, **OTP / email / password = OTP / ఈమెయిల్ / పాస్‌వర్డ్**.
* **Accounts (income/expense feature) and user account both = ఖాతా/ఖాతాలు.** This is the same Telugu word, so the feature name and the login account are not distinguishable.
* **administrator = అడ్మినిస్ట్రేటర్ / అడ్మిన్, manager = మేనేజర్** (loanwords). Native options "నిర్వాహకుడు" are gendered, so I avoided them.
* **Capture (task capture) = నమోదు** (record/enter). "Capture task" = "పనిని నమోదు చేయండి".
* **Turnaround time = పూర్తి సమయం**: approximate term.

## Idioms and register
* Polite "-ండి" imperative for buttons and "మీరు" for you. Greetings use "నమస్కారం {name} గారూ" for the e-mail template ("Hi {name}"). Confirm that "గారూ" is right for a workplace tone.
* "Nothing slips" = "ఏదీ చేజారదు", "Your rough book" = "మీ రఫ్ నోట్‌బుక్", "Enjoy the breathing room" = "కాస్త విశ్రాంతి తీసుకోండి": idiomatic and worth a check.
* "Good morning / afternoon / evening" = శుభోదయం / శుభ మధ్యాహ్నం / శుభ సాయంత్రం.

## Sentence fragments (word order may not compose in Telugu)
These English strings are fragments that the UI joins with other text. Telugu is verb-final, so the join may read oddly. Please check them in the running UI:
* "I agree to the " = "నేను అంగీకరిస్తున్నాను: " (followed by links). The full form `I agree to the {terms} and {privacy}` is translated in proper word order.
* "If an account exists for that address, we sent" + " a 6-digit code to {destinationMasked}. It expires in 10 minutes." + "We sent" were rewritten so that the verb ends the first fragment ("…మేము పంపాము:") and the second fragment has no verb. This is a workaround; ideally the UI should use the full `…{destination}…` sentence, which is also translated.
* " Verifying your email completes…", "Your saved tasks are still available —", " — add them so nobody is missed." and similar leading/trailing fragments.
* "No {nounPlural} {phrase}.", "No expenses {phrase}", "Spending {phrase}", "Income {phrase}", "No upcoming {noun}", "The {noun} will sync…": the inserted word is English-generated and the placeholder is placed where the Telugu syntax allows. Case endings (e.g. "{name}కు", "{org}లో") are attached directly to placeholders and may look wrong after names ending in certain sounds.
* "Today{time}", "Tomorrow{time}", "Yesterday{time}", "Today · ", "Welcome back".
* "us" = "మాకు" and "to" / "To" = "వరకు" as stand-alone words (context unknown).

## Gender and plural handling
* Telugu plural differences are small; both ICU branches mostly use the same noun with "# మంది" for people. Branches for "one" use "# సభ్యుడు" (masculine). A neutral "సభ్యులు" may be better for "Member".
* "{count, plural, one {# మందికి} other {# మందికి}}" (people without joining date) is identical in both branches by design.

## Technical content kept in English on purpose
* Spreadsheet column names and values in bulk-upload help ("title, description, category, priority, due date, assignee emails, tags", "High, Medium or Low", the "Tasks" sheet, `yyyy-mm-dd`): the template stays English. If the template is later localised, these strings must follow.
* Permission codes (`employee.manage`, `task.view_all` …), `PREFIX-1234`, `HR-0042`, `INR`, `com.example.app`, `#4f46e5`, ticket ids (`TM-063`), "Tablabs Technology Pvt. Ltd., Ahmednagar, Maharashtra, India" (company/proper noun), "Cr", "SMS", "UPI", "Ctrl K", Gemini, Excel, CSV, PDF, Outlook, Google Calendar, Microsoft Teams.
* Language names inside auto-detect strings ("English, हिन्दी and मराठी") are left in their own scripts as in the source.

## Length concerns
Likely too long for compact buttons or tabs: "ఉన్నతస్థాయికి పంపండి", "గడువు పొడిగింపు అభ్యర్థన", "ఆమోదించి యాక్సెస్ ఇవ్వండి", "సేవ్ చేసి మరొకటి జోడించండి", "తిరిగి కేటాయించండి / ఉన్నతస్థాయికి పంపండి". Telugu script is also taller than Latin, so check line height in the UI.

## Legal text
Privacy policy and terms paragraphs (data fiduciary, DPDP Act, limitation of liability, governing law, sub-processors, retention) are translated in plain formal Telugu but have NOT been reviewed by a lawyer or a Telugu legal translator. The source itself is marked "pending legal review".

## Note on one rejected entry
`"Today · "` was rejected by the merge (not an English source string any more, because en.json changed while I worked); the current catalog does not need it.
