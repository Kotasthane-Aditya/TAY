# Bengali (bn) – strings for native-speaker review

All 2,586 strings were translated by a non-native model pass using the glossary in `i18n/glossary/bn.json`. Treat everything as machine-quality until a native speaker has read it. These are the places where I am least sure.

## Domain terms (chosen consistently, please confirm they are what Bengali users expect)
- **Task = কাজ**, **follow-up = ফলো-আপ**, **deadline = সময়সীমা**, **due date = নির্ধারিত তারিখ**. Native alternatives like "কর্তব্য" or "ডেডলাইন" were not used.
- **Overdue = বিলম্বিত**. A more colloquial option is "সময় পেরিয়ে গেছে"; I kept the short form for badges and table headers.
- **Escalate = এসকেলেট করুন / এসকেলেশন** (loanword). A native option such as "উচ্চতর স্তরে পাঠান" is longer and may not fit buttons.
- **Extension request = সময় বাড়ানোর অনুরোধ**; "Extension" alone = "সময় বাড়ানো".
- **Post / designation = পদ**, **sub-post = অধস্তন পদ**, **"Children" (hierarchy) = অধস্তন**, **hierarchy = পদানুক্রম**. "অধস্তন" can sound a little formal or hierarchical for some users.
- **Role = ভূমিকা**, **permission = অনুমতি**, **administrator = অ্যাডমিন**, **organisation = প্রতিষ্ঠান**, **category = ক্যাটাগরি** (not "বিভাগ", which I used for **Department**).
- **Accounts (the money module) = হিসাব**, but **Account (user account) = অ্যাকাউন্ট**. Check this reads clearly in menus, for example "Accounts view" = "হিসাব দেখা".
- **Aging (task carried forward many times) = "পুরনো হওয়া"**; "Carry-forward = স্থানান্তর". Best-effort, and could be mistaken for "transfer".
- **Snooze = স্নুজ করুন** (loanword). There is no widely used Bengali word.
- **Assignee = দায়িত্বপ্রাপ্ত**. Works as a noun but may read oddly in a few sentences ("দায়িত্বপ্রাপ্তের ইমেল").
- **Turnaround (time) = সম্পন্ন করার সময়**. Descriptive paraphrase.
- **Challenge not found** (auth) = "যাচাইকরণ পাওয়া যায়নি". It is a technical term, so the wording is a guess.
- **Cr** (crore, in money formatting) = "কোটি". I assumed crore from the code (`1e7`). Please confirm there is no sibling "L"/lakh string that needs "লক্ষ".

## Gendered and plural forms
- Plural strings that mention people ("# person is waiting…") use "তিনি" (singular) and "তাঁরা" (plural) in the honorific register. Bengali has no grammatical gender, but please check that the honorific level (আপনি/তিনি/তাঁরা) is right.
- Count suffixes: "#টি" for things, "#জন" for people. Please check the combinations with other nouns, for example "{count}টি আপডেট করা যায়নি" where the noun is implied.

## Ambiguous short strings (no context available)
- "to" / "To" / "us" / "Until" / "Allowed {lowercase}" / "Snooze target" / "Flags" / "Format" / "Frequency" / "Aging" / "Source" / "Environment" were translated without seeing the UI. Word order could be wrong where they are concatenated with a variable (for example "Due ", "Was due ", "Today{time}", " a 6-digit code to {destinationMasked}…").
- Concatenated fragments to check: `" a 6-digit code…"`, `"We sent"`, `"If an account exists for that address, we sent"`, `"I agree to the "`, `"Recording "`, `"Not included in totals: "`. Bengali verb-final order means the sentence may not read correctly when joined with the neighbouring string.
- "Good afternoon" = "শুভ অপরাহ্ন" is formal. Many users would say "শুভ বিকেল".
- "Mine" = "আমার", "Done" = "হয়ে গেছে", "Fair" / "Good" / "Strong" (password strength) = "মোটামুটি" / "ভালো" / "শক্তিশালী".

## Legal and policy text (long, formal)
- Terms of Use and Privacy Policy paragraphs, including DPDP Act, grievance officer, governing law, liability, "as is" and sub-processor clauses. Terminology such as "ডেটা ফিডিউশিয়ারি", "সাব-প্রসেসর" and "এখতিয়ার" needs review by someone with legal-Bengali knowledge. The source strings are themselves marked "pending legal review".

## Kept in English on purpose
- Product and brand names (tay, Google Calendar, Outlook Calendar, Microsoft Teams, Excel, PDF, CSV, Gemini, UPI, SMS, OTP, AI, API), code identifiers (`employee.manage`, `task.view_all`, …) and the enum words in "Source must be text, voice or form", "Type must be department, project or client" and "Channels must be push, email or sms".
- Language names written in their own script (English, हिन्दी, मराठी) were left as in the source.
- Digits: numbers inside translated sentences use Bengali numerals (১, ২, ৩) in running text, but placeholders and values such as "20 MB", "200 KB", "256 px" and codes keep Latin digits. Please decide whether the app should use Bengali numerals everywhere (a policy decision, not a translation one).

## Length
- Possibly too long for buttons or tabs: "সেভ করে আরেকটি যোগ করুন", "পুনরায় বরাদ্দ / এসকেলেট করুন", "ক্যালেন্ডার থেকে নতুন সময় ঠিক করা হয়েছে", "সর্বোচ্চ স্তরের পদ যোগ করুন".

## Small fixes applied
- "Due date (latest)" and "Due date (soonest)" were re-submitted with clearer wording ("সবচেয়ে দূরেরটি আগে" / "সবচেয়ে কাছেরটি আগে").

## Second pass (146 strings added after the first pass; 2026-12-03)
- **Validator limitation:** `{count, plural, one {Person} other {People}}` and `{count, plural, one {Post} other {Posts}}` have no `#`, so `tools.mjs` treats the branch words as placeholders and rejects any translation. They were left in English (same as the other languages). Intended Bengali: `{count, plural, one {ব্যক্তি} other {ব্যক্তি}}` and `{count, plural, one {পদ} other {পদ}}`. Fix the validator (or add `#`) to translate them.
- **Whole-sentence rewrites of earlier fragments** ("We sent a 6-digit code to {destinationMasked}…", "If an account exists for that address, we sent…", "Not included in totals: {list}") are now complete sentences, so the concatenation concerns noted above no longer apply to them.
- **"Approved/Rejected by {name} {when}"**: written as "{name} {when} অনুমোদন/প্রত্যাখ্যান করেছেন". Fine if {when} is like "2 days ago" or a date; check the real value reads naturally.
- **"Member since {date} · Joined {name} on {joined}"**: assumes {name} is the organisation; reads "{joined} তারিখে {name}-এ যোগ দিয়েছেন".
- **"Wants to join as"** = "এই পদে যোগ দিতে চান" assumes a post/designation follows. **"Move to"** = "এখানে সরান" (label before a picker). **"Organizational"** = "প্রাতিষ্ঠানিক" and **"Accounts type"** = "হিসাবের ধরন" were translated without UI context.
- **"Dictate a task"** = "বলে কাজ লিখুন" (no short native verb for dictate). **"Collapse all / Expand all"** = "সব গুটিয়ে নিন / সব প্রসারিত করুন".
- **"{text}. Open sync center."** uses "সিঙ্ক কেন্দ্র" for "sync center"; check against how the screen is named elsewhere (the screen is called "অফলাইন ও সিঙ্ক").
- **Example placeholders** (e.g. "Assign Q3 report to Priya by Friday") keep "Q3 report" in Latin and use Bengali for the rest; role names Director/Manager in the post explanation are left in English as examples.
- **"Your expenses are not affected… pull to refresh"** = "নিচে টেনে রিফ্রেশ করুন" (pull-down gesture); confirm wording.
- **Legal draft notices** ("working draft … not yet legally binding") use "আইনজীবীর পর্যালোচনা" for "review by counsel"; needs legal-Bengali review.
- Bengali digits are used inside running text ("৩০ দিন", "৬ সংখ্যার কোড", "১০ মিনিট"), consistent with the first pass.
