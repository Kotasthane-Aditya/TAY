# 03 · AI Extraction & Confirmation Screen: UI/UX Component Specification

| | |
|---|---|
| **Route** | `/app/capture/review` |
| **File** | `web/src/features/intake/ReviewExtractionPage.tsx` |
| **State** | `useIntakeStore` (`web/src/store/intakeStore.ts`): `extraction: ExtractResponse`, `candidates: CandidateDraft[]`, `status`, `error`, `savedTaskIds`, `queuedSaves` |
| **Contracts** | `ExtractRequest`, `ExtractResponse`, `TaskCandidate`, `Scored<T>`, `CreateTaskRequest` (`web/src/api/contracts.ts`); `aiApi.extract`, `aiApi.feedback` (`web/src/api/services.ts`) |
| **Related tasks** | TM-043 (confirmation screen), TM-040/TM-041/TM-042 (extraction), TM-036/TM-037 (follow-up detection/scheduling), TM-047 (continuous dictation), TM-048 (multi-language), TM-044 (prompt/model versioning), TM-046 (continuous tuning), TM-081 (KPI instrumentation), TM-049 (offline capture) |
| **Contract version** | v1 |

---

## 1. Purpose & principles

The screen shows each task the AI pulled out of a voice or text capture as a separate card. The user **reviews, corrects, includes or excludes** each task, then saves the selected ones.

1. **AI never silently saves.** Nothing is persisted until the user presses **Save**. This is a Definition of Done rule: "AI outputs are structured, reviewable and never silently saved when confirmation is required". It also applies to captures extracted in the background after an offline session: those wait as `ready_for_review` drafts.
2. **Ambiguity must be resolved by a human.** If `deadline.ambiguous === true`, saving is blocked until the user picks one of the alternatives or sets a date (`deadlineConfirmed`).
3. **Show the evidence.** Every suggestion is linked to the words it came from: a highlighted span in the transcript and the quoted phrase ("Detected from 'by Friday'").
4. **Confidence is visible and readable.** Each field has a confidence pill with a **text** label. Low confidence asks for attention ("Please check").
5. **Corrections are data.** Every field the user changes is recorded in `CandidateDraft.corrections`. The list is sent with the task (`CreateTaskRequest.extraction`) and as feedback (`aiApi.feedback`). It feeds the accuracy KPI and model tuning (TM-045, TM-046, TM-081). The model and prompt version are shown on screen (TM-044).
6. **Fast path for good extractions.** If confidence is high and nothing is ambiguous, one press of **Save** is enough.

## 2. Entry points

| # | Entry | Flow into the review screen |
|---|---|---|
| E1 | **Voice capture** `/app/capture` | Stop recording → `extract('voice')` → `status: 'review'` → navigate to `/app/capture/review` |
| E2 | **Quick-capture text** (text tab on `/app/capture`, dashboard quick-add) | Submit → `extract('text')` → `review` → navigate |
| E3 | **Offline draft review** `/app/sync` → "Review" on a `ready_for_review` `IntakeDraft` | `loadDraft(draft)` → `review` → navigate. A banner says "Captured offline on {date}" |
| E4 | **Direct URL / reload** | The intake store is in memory, so after a reload `status` is `idle`. The screen shows an empty state ("Nothing to review") with links to *Capture a task* and *Offline & sync* (if drafts exist). It **does not** call the AI. |

## 3. Layout

### 3.1 Desktop (≥ 1024 px, `lg`)

The page uses a 3-column grid (`lg:grid-cols-3`):

- **TranscriptPanel** fills `col-span-1` and is **sticky** (`top: 80px`, below the 64 px header), scrolling independently (`max-h: calc(100vh - 160px)`).
- **Candidate cards** fill `col-span-2`, stacked vertically with a 16 px gap.
- **ReviewFooter** is sticky at the bottom of the main column, with a full-width bar inside `main` (`bottom: 0`).

### 3.2 Tablet (768–1023 px)

Single column. The transcript is a collapsible panel above the cards, **expanded** by default when there are 3 or fewer candidates and collapsed otherwise.

### 3.3 Mobile (< 768 px)

- Single column. The transcript is a collapsed `<details>`-style accordion ("Transcript · 42 words").
- Cards go full width, and field rows stack (label above input).
- The **ReviewFooter is sticky above the mobile tab bar**: `bottom: calc(64px + env(safe-area-inset-bottom))`. Page bottom padding is enlarged so the last card clears both bars.
- The primary button is full width.

### 3.4 ASCII wireframes

**Desktop**

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ ← Back to capture     Review extracted tasks                       mock-heuristic-2026.10 │
│ We found 3 tasks. Check the details, then save.        Accept all suggestions (ghost)    │
├────────────────────────────┬─────────────────────────────────────────────────────────────┤
│ TRANSCRIPT (sticky)        │ ┌─────────────────────────────────────────────────────────┐ │
│                            │ │ [✓] Include   ① Task 1 of 3                 ● High conf │ │
│ ~~Um, so~~ ①[I need to send│ │ Action item  [Send the quarterly budget report to fina]✦│ │
│ the quarterly budget report│ │ Description  [I need to send the quarterly budget re…] │ │
│ to finance by Friday, it is│ │ Deadline     [Fri 10 Oct 2026, 18:00   ] ● 84% ✦       │ │
│ urgent.] Also ②[follow up  │ │              Detected from "by Friday"                  │ │
│ with the client about the  │ │ Category     [Finance ▾]  ● 90%   Tags [budget][report]│ │
│ proposal next Tuesday.]    │ │ Priority     (High)(Medium)(Low)  ● 92% ✦               │ │
│ ③[…]                       │ │ Follow-up    [ off ]                                    │ │
│                            │ └─────────────────────────────────────────────────────────┘ │
│ Ignored as small talk:     │ ┌─────────────────────────────────────────────────────────┐ │
│ ~~thanks that's it~~       │ │ [✓] Include   ② Task 2 of 3            ▲ Please check   │ │
│                            │ │ Deadline ⚠ "next Tuesday" can mean two dates:          │ │
│ Spoken in English (India)  │ │   ( ) This coming (Tue 13 Oct 2026)                     │ │
│ 0:18 · 42 words            │ │   ( ) The week after (Tue 20 Oct 2026)                  │ │
│                            │ │ Follow-up [on] "follow up with the client"  Note […]    │ │
│                            │ │   Due [Thu 9 Oct 10:00] Urgency (Medium)                │ │
│                            │ └─────────────────────────────────────────────────────────┘ │
├────────────────────────────┴─────────────────────────────────────────────────────────────┤
│ 2 of 3 selected · ⚠ 1 issue: Task 2 — choose a deadline →     [Discard]  [Save 2 tasks] │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

**Mobile**

```
┌──────────────────────────────┐
│ ←  Review tasks (3)          │
├──────────────────────────────┤
│ ▸ Transcript · 42 words      │
├──────────────────────────────┤
│ [✓] ① Task 1 of 3  ● High    │
│ Action item                  │
│ [Send the quarterly budget…] │
│ Deadline ● 84%               │
│ [Fri 10 Oct, 18:00        ]  │
│ Detected from "by Friday"    │
│ Category ● 90%               │
│ [Finance                 ▾]  │
│ Priority (High)(Med)(Low)    │
│ Tags [budget ×][report ×][+] │
│ Follow-up            [ off ] │
├──────────────────────────────┤
│ [✓] ② Task 2 of 3  ▲ Check   │
│ …                            │
├──────────────────────────────┤
│ 2 of 3 · 1 issue      [Save 2]│  ← sticky, above tab bar
├──────────────────────────────┤
│ Dash  Tasks  (＋)  Voice  Ntf │
└──────────────────────────────┘
```

## 4. Component tree

```
ReviewExtractionPage
├── ReviewHeader
│   ├── BackLink ("Back to capture" → /app/capture, keeps transcript)
│   ├── Title + summary ("We found {n} task(s)…")
│   ├── OfflineDraftBanner (when loaded from IntakeDraft)
│   ├── ModelBadge (modelVersion · promptVersion, tooltip with latencyMs)
│   └── AcceptAllButton (ghost; see §8.4)
├── TranscriptPanel (sticky / collapsible)
│   ├── TranscriptText
│   │   ├── CandidateSpan × N  (numbered colour marker ①②③, <mark>)
│   │   └── DiscardedText      (struck through, "Ignored as small talk")
│   └── TranscriptMeta (language label, duration, word count)
├── CandidateList
│   └── CandidateCard × N
│       ├── CardHeader: IncludeCheckbox · Marker · "Task i of n" · CardConfidenceSummary
│       ├── FieldRow[title]        TextInput            + ConfidencePill + AiSparkle + EditedBadge + ResetLink
│       ├── FieldRow[description]  Textarea (auto-grow) + EditedBadge + ResetLink
│       ├── DeadlineField
│       │   ├── DateTimeInput + ConfidencePill + "Detected from “{phrase}”"
│       │   ├── AmbiguityChooser (radio group of alternatives + "Pick another date")
│       │   └── QuickDeadlineChips (when none detected)
│       ├── FieldRow[category]     Select (active categories from lookupStore)
│       ├── FieldRow[tags]         ChipInput
│       ├── FieldRow[priority]     SegmentedControl High/Medium/Low
│       ├── FollowUpSection
│       │   ├── Switch + cue quote ("“waiting on legal approval”")
│       │   └── (on) Note · Due datetime · Urgency segmented · AfterDeadlineWarning
│       └── FieldRow[assignees]    AssigneePicker  (only if hasPermission(user,'task.assign'))
├── ReviewFooter (sticky)
│   ├── SelectionCount ("{k} of {n} selected")
│   ├── BlockingIssueList (links focus the offending field)
│   ├── DiscardButton (secondary)
│   └── SaveButton (primary: "Save {k} task(s)")
└── DoneState (replaces list when status==='done')
```

### 4.1 Component details

**ReviewHeader**

- Title: "Review extracted tasks".
- Subtitle: "We found {n} task(s) in what you said. Check the details, then save." For `source: 'text'` it reads "…in your text…".
- `ModelBadge` is a small muted chip: `{modelVersion} · {promptVersion}`. Its `title` is "Extracted in {latencyMs} ms". It is shown so that support and QA can tie a screenshot to a model version (TM-044).

**TranscriptPanel**

- Renders `useIntakeStore.transcript`.
- For each candidate *i*, the panel finds `candidate.sourceText` in the transcript (case-insensitive, first unused occurrence) and wraps it in `<mark data-candidate={id}>` using the candidate's colour from a fixed palette:
  1. brand
  2. info
  3. success
  4. warning
  5. danger-soft
  6. then the cycle repeats

  The **numbered marker** (①, ②…) comes before each span. If a `sourceText` can't be found (normalisation differences), it isn't highlighted, and the card shows its `sourceText` as a quote instead.
- **Discarded text.** `extraction.discardedText` is rendered **struck through** (`line-through text-subtle`). Its caption is "Ignored as small talk", and it has a tooltip: "The assistant didn't find a task here. If that's wrong, add a task manually." Filler words removed by the model are not marked individually.
- **Linking.**
  - When a span is hovered or focused, the matching card gets `ring-2 ring-[candidate colour]` and scrolls into view (`scrollIntoView({block:'nearest'})`, no animation under reduced motion).
  - When a card is hovered or focused, the span is highlighted with a stronger background.
  - Spans are focusable (`tabindex=0`, `role="button"`, `aria-label="Show task {i}: {title}"`). Enter or Space moves focus to that card's title input.
- An **excluded** candidate's span is shown with a dashed underline and reduced opacity.
- Meta line: "Spoken in {language label} · {m:ss} · {words} words", or "Typed · {words} words".

**CandidateCard**

- **Include checkbox.** Label: "Include this task". It is checked by default. When unchecked, the card collapses to its header plus the title (read-only, `opacity-60`), and the card is skipped by validation and save.
- **Header.** Marker + "Task {i} of {n}" + `CardConfidenceSummary`, which shows the lowest field confidence among title, deadline, category and priority as a pill.
- **Low-confidence card.** If any field is below 0.6, or the deadline is ambiguous, the card gets `border-warning` and the header shows "▲ Please check".

**FieldRow (generic)**

Each row has:

- the label;
- the input;
- a **ConfidencePill**;
- an **AI sparkle** ✦, shown while the value still equals the AI suggestion, with tooltip "AI suggested";
- an **"Edited" badge**, shown once the value differs from `original`;
- a **"Reset to AI suggestion"** link, shown when edited, which restores the `original` value.

**ConfidencePill** (thresholds apply to field confidence, 0..1):

| Confidence | Tone | Text (always visible) | Extra |
|---|---|---|---|
| `≥ 0.80` | success | "High · 92%" | none |
| `0.60 – 0.79` | warning | "Check · 74%" | none |
| `< 0.60` | warning, with the field outlined `border-warning` | "Low · 45%" | Helper text under the field: "Please check — the assistant isn't sure." |

The pill uses an icon as well as colour (●/▲/!) so it doesn't rely on colour alone. Pills are hidden for fields with no confidence (description) and for fields the user has already edited (it's the user's value now).

**DeadlineField**

- The input is `datetime-local` in the **user's timezone** (`user.timezone`), converted with `toLocalInput` / `fromLocalInput` (`lib/format.ts`).
- Caption: `Detected from “{deadline.phrase}”`, shown when `phrase` is present.
- **Ambiguous** (`deadline.ambiguous === true`):
  - A warning callout: "⚠ “{phrase}” can mean two dates. Choose one:"
  - A radio group built from `deadline.alternatives[]`, each `{label, value}`. Labels come from the server, for example "This coming (Tue Oct 13 2026)". The client re-formats the date part in the user's locale.
  - A final "Pick another date" radio reveals the date-time input.
  - No option is pre-selected. Choosing one sets `dueAt = value` and `deadlineConfirmed = true`. If the chosen value differs from `original.deadline.value`, `dueAt` is recorded as a correction.
- **None detected** (`!deadline.value`):
  - Quick chips: **Today 6 PM** · **Tomorrow 9 AM** · **This Friday 6 PM** · **Next week** (next Monday 9 AM) · **No deadline**.
  - All are computed in the user's timezone. "This Friday" means the next Friday, or today if today is Friday and it's before 6 PM.
  - Choosing a chip records a `dueAt` correction, except **No deadline**, which keeps `dueAt` undefined and records nothing.
- **Inferred from follow-up** (the server set the deadline from the follow-up date and `phrase` is absent, with confidence about 0.35): caption "Suggested from the follow-up — no deadline was mentioned". The pill shows Low.
- **Past date** (in the past relative to now): inline warning "This date is in the past." This is not blocking, so overdue tasks can still be logged.

**Category** is a select of active categories from `useLookupStore.categories`, with a "No category" option.

- If `category.categoryId` is set, it is preselected.
- If only `category.label` is set (a keyword match with no category of that name in the org), the select defaults to "No category" and shows the hint: "Suggested: “{label}” — no matching category".
- Changing the select records a `categoryId` correction.
- The helper text says the number will be generated on save: "Number will be generated on save (e.g. FIN-0004)", using `category.prefix` and `nextSequence`.

**Tags** is a chip input. It takes lowercase, trims, de-dupes, allows at most 10 tags of up to 30 characters each, and accepts Enter or comma to add and Backspace on an empty input to remove the last chip. Any change records `tags`.

**Priority** is a segmented control (High / Medium / Low, `role="radiogroup"`). A change records `priority`.

**FollowUpSection** (TM-036/TM-037)

- Switch label: "Schedule a follow-up". It defaults to `followUp.required`.
- When the AI detected a cue, the quote "Detected: “{followUp.cue}”" appears next to the switch with a confidence pill.
- When on, it shows:
  - **Note**: a text input, default `followUp.note`; an empty note saves as "Follow up".
  - **Due**: a datetime, default `followUp.dueAt`, **required while on**.
  - **Urgency**: segmented High/Medium/Low, default `followUp.urgency ?? 'medium'`.
- **AfterDeadlineWarning.** If `followUpDueAt > dueAt`: "Follow-up is after the deadline. Move it earlier so it's useful." This blocks saving (see §6). It has a one-tap fix: "Set to halfway", which uses the midpoint between now and the deadline, the same as the server heuristic.
- Any change to the switch, note, due or urgency records `followUp`. The saved follow-up's `aiGenerated` flag is then `false`.

**AssigneePicker** is shown only when `hasPermission(user, 'task.assign')`.

- It is a multi-select from `useLookupStore.people` (active only), defaulting to `[me]`.
- Changes record `assigneeIds`.
- Users without `task.assign` don't see the field. Tasks are always self-assigned for them, and the server would reject anything else with 403.

**ReviewFooter**

- "{k} of {n} selected".
- **BlockingIssueList.** One line per issue, for example "Task 2 — choose a deadline". Each line is a button that focuses the field.
- Buttons: **Discard** (secondary) and **Save {k} task(s)** (primary). Save is disabled when k = 0 or issues exist. While saving, the label is "Saving…" with a spinner and `aria-busy`.

**DoneState**

- Online save: "✓ {k} task(s) saved", followed by a list linking each saved task to `/app/tasks/{id}`.
- Offline save (`queuedSaves > 0`): "✓ {k} task(s) saved on this device. They'll sync when you're back online." Links go to `/app/sync`, because `local_*` ids have no detail page.
- Buttons: **Capture more** → `reset()` + `/app/capture` (primary), and **Go to tasks** → `/app/tasks`.

## 5. Field mapping: UI ← `TaskCandidate` → `CreateTaskRequest`

| UI field | Source in `TaskCandidate` | `CandidateDraft` field | Target in `CreateTaskRequest` | Confidence shown | Correction key |
|---|---|---|---|---|---|
| Include | none (default `true`) | `include` | task is created only if `true`; `aiApi.feedback.accepted` | n/a | none |
| Action item | `actionItem.value` | `title` | `title` (trimmed) | `actionItem.confidence` | `title` |
| Description | `description` (full sentence when it differs from the title) | `description` | `description` (`''` → omitted) | none | `description` |
| Deadline | `deadline.value`, `.phrase`, `.confidence`, `.ambiguous`, `.alternatives` | `dueAt`, `deadlineConfirmed` | `dueAt` (ISO-8601 UTC) | `deadline.confidence` | `dueAt` |
| Category | `category.categoryId`, `.label`, `.confidence` | `categoryId` | `categoryId` (server allocates `number`) | `category.confidence` | `categoryId` |
| Tags | `tags.value`, `tags.confidence` | `tags` | `tags` | `tags.confidence` | `tags` |
| Priority | `priority.value`, `priority.confidence` | `priority` | `priority` | `priority.confidence` | `priority` |
| Follow-up on/off | `followUp.required`, `.cue`, `.confidence` | `followUpEnabled` | `followUp` present only if enabled **and** due is set | `followUp.confidence` | `followUp` |
| Follow-up note | `followUp.note` | `followUpNote` | `followUp.note` (`''` → "Follow up") | none | `followUp` |
| Follow-up due | `followUp.dueAt` | `followUpDueAt` | `followUp.dueAt` | none | `followUp` |
| Follow-up urgency | `followUp.urgency` | `followUpUrgency` | `followUp.urgency` | none | `followUp` |
| none | none | none | `followUp.aiGenerated = !corrections.includes('followUp')` | n/a | n/a |
| Assignees | none (default `[currentUser.id]`) | `assigneeIds` | `assigneeIds` | none | `assigneeIds` |
| none | none | none | `source: 'voice'` (see §12, gap 1) | n/a | n/a |
| none | `extraction.extractionId`, `candidateId` | `corrections` | `extraction: {extractionId, candidateId, corrections}` | n/a | n/a |
| none | none | none | `clientId` (generated in `taskCommands.create`) | n/a | n/a |

### 5.1 Validation rules (client)

| # | Rule | Severity | Message |
|---|---|---|---|
| V1 | Included candidate needs a non-blank title (max 200 chars) | Blocking | "Task {i} — add a title" |
| V2 | `deadline.ambiguous` and not `deadlineConfirmed` | Blocking | "Task {i} — choose a deadline" |
| V3 | Follow-up on and no due date | Blocking | "Task {i} — pick a follow-up date or turn it off" |
| V4 | Follow-up due after the deadline | Blocking | "Task {i} — follow-up is after the deadline" |
| V5 | At least one candidate included | Blocking (Save disabled) | "Select at least one task to save" |
| V6 | Deadline in the past | Warning | "This date is in the past." |
| V7 | Any field confidence below 0.6 and not edited | Warning (card outline) | "Please check" |

V1 and V2 are also enforced in `useIntakeStore.confirm()`. V3 and V4 are UI-level: the store would silently drop a follow-up with no date. The server re-validates `title`, `priority` and `dueAt`, and returns 422 with `fields`. Those errors are shown on the matching card.

## 6. States

| State | Trigger (`intakeStore.status` / data) | UI |
|---|---|---|
| **Loading / extracting** | `status === 'extracting'` (arrived from E1/E2 before the response) | Skeleton: transcript placeholder plus 2 skeleton cards, and the live text "Finding tasks in what you said…" (`aria-live="polite"`). Back stays enabled. |
| **Review** | `status === 'review'` and candidates exist | Normal layout |
| **Validation-blocked** | `review` + ≥1 blocking issue | Footer issue list; Save disabled; offending fields `aria-invalid` with inline messages |
| **Saving** | `status === 'saving'` | Inputs read-only; Save shows a spinner and "Saving…"; Discard disabled |
| **Done** | `status === 'done'`, `queuedSaves === 0` | DoneState (online), focus moves to the heading |
| **Done, offline/queued** | `status === 'done'`, `queuedSaves > 0` | DoneState with the offline copy and a link to `/app/sync` |
| **Error (save)** | `confirm()` failed non-retryably → `status` back to `review`, `error` set | Error alert at the top of the list: "Couldn't save: {message}". Fields keep their edits; server field errors map to cards |
| **Empty / no candidates** | `extract` returned 0 candidates → `status: 'error'` with the "No task found…" copy | Shown on the capture page; if reached here: empty state + "Edit text" + "Use the form" |
| **AI unavailable** | `ApiError.code === 'AI_UNAVAILABLE'` → `status: 'error'` | "The AI service is unavailable. Use the form instead — your text has been kept." The button **Open task form** goes to `/app/tasks/new` with title/description prefilled from the transcript |
| **Nothing to review** | `status ∈ {idle, queued, error}` with no candidates (reload or direct URL) | Empty state, links to `/app/capture` and `/app/sync` |
| **Offline during review** | `connectivity` goes offline while reviewing | Banner: "You're offline. Saving will store the tasks on this device and sync later." Save stays enabled |

## 7. Interaction details & keyboard map

| Key / gesture | Context | Action |
|---|---|---|
| `Tab` / `Shift+Tab` | page | Order: header → transcript spans → card 1 (include → title → … → follow-up → assignees) → card 2 … → footer issues → Discard → Save |
| `Enter` / `Space` | transcript span | Focus that card's title |
| `Space` | include checkbox | Toggle include |
| `←` / `→` | priority / urgency segmented, ambiguity radios | Move the selection |
| `Enter` / `,` | tag input | Add tag |
| `Backspace` | empty tag input | Remove the last tag |
| `Ctrl/⌘ + Enter` | anywhere in the page | Save (when enabled) |
| `Esc` | inside an input | Revert the uncommitted text in that input |
| `Alt + ↓` / `Alt + ↑` | inside a card | Jump to the next / previous card |
| Click "Reset to AI suggestion" | edited field | Restore the `original` value |
| Click a footer issue | footer | Scroll to and focus the field |

Unsaved-changes guard: if the user leaves with edits (any `corrections`) and has not saved, the screen asks "Discard {n} reviewed task(s)?". Use React Router `useBlocker` (or the equivalent). **Discard** calls `reset()`. An offline-loaded draft is **not** deleted on discard. It stays in the Sync center.

## 8. Accessibility

1. **Labels.** Every input has a visible `<label>`. Card fields are labelled with their task, for example `aria-label="Deadline, task 2"` or `aria-describedby` pointing at the card heading.
2. **Headings.** The page `h1` is "Review extracted tasks". Each card is a `section` with `aria-labelledby` pointing at an `h2` "Task {i} of {n}: {title}".
3. **Confidence as text.** Pills render "High · 92%"; the screen reader gets "AI confidence high, 92 percent". Colour is never the only signal: there are icons, text and a `border-warning` **plus** the helper text.
4. **Live regions.**
   - `aria-live="polite"` announces "Finding tasks…", "Found 3 tasks" and "2 of 3 selected".
   - `aria-live="assertive"` announces blocking errors on Save, plus the save result: "3 tasks saved" or "3 tasks saved on this device".
5. **Ambiguity.** Uses `role="radiogroup"` with `aria-required="true"` and `aria-invalid` while unresolved.
6. **Focus management.**
   - On entering review, focus goes to the `h1`.
   - On a blocked save, focus goes to the first offending field.
   - On done, focus goes to the DoneState heading.
   - After **Capture more**, focus goes to the capture page's primary control.
7. **Reduced motion.** Under `prefers-reduced-motion`, scrolling and highlight transitions are instant (global CSS rule in `index.css`).
8. **Targets.** At least 44×44 px on touch. Segmented options are at least 40 px tall.
9. **Contrast.** Brand-coloured buttons use `--brand-fg`, computed from luminance (doc 02 §9). Transcript highlight colours use the `*-soft` tokens with `--fg` text.
10. **Language.** The transcript container has `lang={language}` so screen readers pronounce non-English dictation correctly (TM-048).

## 9. Responsive breakpoints

| Breakpoint | Layout |
|---|---|
| `< 640px` (`sm`) | Single column; transcript collapsed; field labels stacked; footer above the tab bar; Save full width; ModelBadge in an overflow "Details" sheet |
| `640–767px` | Same as mobile, with field labels inline for short fields (priority, category) |
| `768–1023px` (`md`) | Single column; transcript collapsible (expanded when 3 or fewer candidates); footer sticky at the bottom (no tab bar from `lg` up, but the tab bar is still present below `lg`, so keep the offset) |
| `≥ 1024px` (`lg`) | Two columns (1/3 transcript sticky, 2/3 cards); sidebar visible; footer sticky inside main |
| `≥ 1400px` | Content max width 1400 px (`main` container) |

## 10. Copy deck

| Key | String |
|---|---|
| `title` | Review extracted tasks |
| `subtitle.voice` | We found {n} task(s) in what you said. Check the details, then save. |
| `subtitle.text` | We found {n} task(s) in your text. Check the details, then save. |
| `offlineDraft.banner` | Captured offline on {date}. The assistant extracted these when you reconnected. |
| `back` | Back to capture |
| `acceptAll` | Accept all suggestions |
| `transcript.title` | Transcript |
| `transcript.discarded` | Ignored as small talk |
| `transcript.meta.voice` | Spoken in {language} · {duration} · {words} words |
| `transcript.meta.text` | Typed · {words} words |
| `card.include` | Include this task |
| `card.position` | Task {i} of {n} |
| `card.check` | Please check |
| `field.title` | Action item |
| `field.description` | Description |
| `field.deadline` | Deadline |
| `field.deadline.detected` | Detected from “{phrase}” |
| `field.deadline.ambiguous` | “{phrase}” can mean two dates. Choose one: |
| `field.deadline.other` | Pick another date |
| `field.deadline.none` | No deadline found. Pick one: |
| `chips` | Today 6 PM · Tomorrow 9 AM · This Friday 6 PM · Next week · No deadline |
| `field.deadline.fromFollowUp` | Suggested from the follow-up — no deadline was mentioned |
| `field.deadline.past` | This date is in the past. |
| `field.category` | Category |
| `field.category.unmatched` | Suggested: “{label}” — no matching category |
| `field.category.number` | Number will be generated on save (e.g. {prefix}-{seq}) |
| `field.tags` | Tags |
| `field.priority` | Priority |
| `field.followUp` | Schedule a follow-up |
| `field.followUp.detected` | Detected: “{cue}” |
| `field.followUp.note` | What to follow up on |
| `field.followUp.due` | Follow up on |
| `field.followUp.urgency` | Urgency |
| `field.followUp.afterDeadline` | Follow-up is after the deadline. Move it earlier so it’s useful. |
| `field.followUp.halfway` | Set to halfway |
| `field.assignees` | Assign to |
| `pill.high` / `pill.check` / `pill.low` | High · {pct}% / Check · {pct}% / Low · {pct}% |
| `field.lowHelp` | Please check — the assistant isn’t sure. |
| `badge.ai` | AI suggested |
| `badge.edited` | Edited |
| `link.reset` | Reset to AI suggestion |
| `footer.count` | {k} of {n} selected |
| `footer.issue.title` | Task {i} — add a title |
| `footer.issue.deadline` | Task {i} — choose a deadline |
| `footer.issue.followUpDate` | Task {i} — pick a follow-up date or turn it off |
| `footer.issue.followUpAfter` | Task {i} — follow-up is after the deadline |
| `footer.none` | Select at least one task to save |
| `button.discard` | Discard |
| `button.save` | Save {k} task(s) |
| `button.saving` | Saving… |
| `confirm.leave` | Discard {n} reviewed task(s)? |
| `done.online` | {k} task(s) saved |
| `done.offline` | {k} task(s) saved on this device. They’ll sync when you’re back online. |
| `done.more` | Capture more |
| `done.tasks` | Go to tasks |
| `extracting` | Finding tasks in what you said… |
| `error.save` | Couldn’t save: {message} |
| `error.empty` | No task found in that. Try describing the action, e.g. “Send the report to Priya by Friday”. |
| `error.ai` | The AI service is unavailable. Use the form instead — your text has been kept. |
| `button.openForm` | Open task form |
| `empty.title` | Nothing to review |
| `empty.body` | Capture a task by voice or text, or review captures saved while you were offline. |
| `offline.banner` | You’re offline. Saving will store the tasks on this device and sync later. |

The strings in the store (`error.empty`, `error.ai`, "Every included task needs a title.", "Confirm the highlighted deadlines before saving.") are already implemented in `intakeStore.ts`. The UI may show the per-card versions above instead.

## 11. Analytics & feedback events (TM-044 / TM-046 / TM-081)

| Event | When | Payload | Transport |
|---|---|---|---|
| **AI feedback** | After a successful `confirm()`, **once per candidate** (included and excluded) | `{extractionId, candidateId, corrections: EditableField[], accepted: include}` | `POST /ai/feedback` (`aiApi.feedback`). Best effort, online only |
| **Task provenance** | Each created task | `CreateTaskRequest.extraction = {extractionId, candidateId, corrections}` | Travels with `POST /tasks` (including queued offline creates). The server stores it with the task and the audit log entry ("Task created via voice (AI, 2 correction(s))") |
| **Model/prompt version** | Displayed | `extraction.modelVersion`, `promptVersion`, `latencyMs` | Shown in ModelBadge. The server keeps them keyed by `extractionId` |

KPI derivations (server-side):

- **Task accuracy** = share of accepted candidates without a `title` correction.
- **Deadline accuracy** = share without a `dueAt` correction, counting only candidates that had a detected deadline.
- **Follow-up detection accuracy** = share without a `followUp` correction.
- **Correction rate** per field and per prompt version.
- **Rejection rate** = `accepted:false` share.

Track these **separately** for each `promptVersion`, `modelVersion` and `language`, as the developer plan §12 requires.

`EditableField` values are `title`, `description`, `dueAt`, `categoryId`, `tags`, `priority`, `followUp` and `assigneeIds`.

## 12. Edge cases

| Case | Expected behaviour |
|---|---|
| **Multi-task dictation** (TM-047) | `ExtractRequest.multi: true`. The server splits on sentence breaks and on "and then / also / after that / one more thing…". Each part becomes a card with a numbered transcript span |
| **Ambiguous "next Friday"** | The server returns `ambiguous: true`, `confidence 0.55` and two `alternatives` ("This coming…", "The week after…"). The card is blocked until the user picks one (V2) |
| **Timezone** | `ExtractRequest.timezone = user.timezone` and `referenceTime = time of speech`. The server resolves relative dates in that zone and returns UTC ISO. The UI renders in `user.timezone`. Day-only phrases default to **18:00 local**, and "morning" to 09:00. If the device timezone differs from the profile timezone, show the zone abbreviation next to the time ("18:00 IST") |
| **Follow-up after deadline** | The server already caps the follow-up at the halfway point between now and the deadline. If the user then moves the deadline earlier, V4 blocks saving and offers "Set to halfway" |
| **All candidates excluded** | Save is disabled ("Select at least one task to save"). Discard is still available. Feedback is sent only on save, so a full rejection by discarding gives no feedback event. Optional: send `accepted:false` for all on Discard |
| **Offline save** | `taskCommands.create` queues each task (`queued: true`). DoneState uses the offline copy. Feedback is **not** sent (online only), but corrections travel in `extraction` with the queued create |
| **Saved from an offline draft** | The `IntakeDraft` is deleted after a successful confirm. If the save fails, the draft remains |
| **Very long transcript** (> 2 000 words, or > 20 candidates) | The transcript panel scrolls on its own. Cards are rendered progressively (virtualised after 20). The header gets "Collapse all" and "Expand all". Clicking a span always scrolls its card into view |
| **Low confidence everywhere** | Every card has a warning outline and "Please check". The header shows "The assistant wasn't confident about these. Please review each one." Nothing is blocked except V1–V5 |
| **Category label without an org category** | The select shows "No category" plus the "Suggested: …" hint. The task saves uncategorised, with no number |
| **Deadline inferred from follow-up** | Low pill and the "Suggested from the follow-up…" caption |
| **Duplicate transcript fragments** | Spans are matched to the first *unused* occurrence. If there is no match, the card falls back to a quote |
| **User without `task.assign`** | No assignee field. If a draft was created by a user who has since lost the permission, the save is still self-assigned |
| **Role changed mid-review** | The server may return 403 for non-self assignees. The error is shown on that card and the rest are unaffected |
| **Partial save failure** | See doc 02 §12, gap 5. The page should remove successfully saved candidates from the list before showing the error |
| **Language** | The transcript is shown with `lang`. Extraction uses `ExtractRequest.language`. Date phrases in other languages are the server's responsibility |

## 13. Step-by-step user flow

1. The user opens **Voice assistant** (`/app/capture`), or uses the sidebar's "Capture task" button or the mobile tab.
2. The user picks a language (it defaults to `user.language`) and taps the mic. The state goes `idle → listening`, and a live interim transcript appears.
3. The user dictates several tasks, optionally pausing and resuming (`paused ↔ listening`).
4. The user taps **Stop**. The audio and transcript are kept, and `extract('voice')` runs (`status: 'extracting'`).
5. **If offline**, the capture is saved as an `IntakeDraft` (`awaiting_extraction`) and the user sees "Saved on this device…". The flow resumes at step 7 once the app is back online and the user opens the Sync center.
6. The server returns `ExtractResponse`. The candidates are mapped to `CandidateDraft`s, `status` becomes `review`, and the app navigates to `/app/capture/review`.
7. *(Offline path)* The sync engine extracts the draft, which becomes `ready_for_review` and raises the sync badge. The user opens **Offline & sync** and taps **Review**, which calls `loadDraft()` and opens the screen with the offline banner.
8. The screen shows the transcript with numbered highlights, and one card per candidate. Small talk appears struck through.
9. The user scans each card's confidence pills. Cards marked "Please check" have a warning outline.
10. The user corrects fields as needed: title, description, category, tags or priority. Each edit shows **Edited** and is added to `corrections`.
11. For an **ambiguous deadline**, the user picks one of the two alternatives or a custom date, which sets `deadlineConfirmed`.
12. For a candidate with **no deadline**, the user taps a quick chip or leaves "No deadline".
13. The user reviews the **follow-up** suggestion: keeps it, edits the note, date or urgency, or switches it off. A follow-up after the deadline must be fixed.
14. *(Managers/admins)* The user optionally assigns the task to others with the assignee picker.
15. The user unchecks **Include** on any candidate that isn't a real task.
16. The footer shows "{k} of {n} selected" and any blocking issues. Tapping an issue jumps to its field.
17. The user presses **Save {k} task(s)** (or `Ctrl+Enter`). The status becomes `saving`.
18. Each included candidate is created through `taskCommands.create`: online immediately, or queued offline with `clientId` idempotency. The server allocates category numbers (e.g. `FIN-0004`) and records the AI provenance and correction count in the audit log.
19. Feedback is sent for every candidate (`accepted` true or false, plus `corrections`). Any source draft is deleted.
20. **DoneState** appears with links to the new tasks, or to the Sync center if they were queued. Focus moves to the confirmation heading.
21. The user taps **Capture more** (reset → `/app/capture`) or **Go to tasks** (`/app/tasks`).

## 14. Known gaps (store ↔ spec)

1. **`source` is hard-coded to `'voice'`** in `intakeStore.confirm()`, even for typed text. `TaskSource` has no `'text'` value. Recommend adding `'text'`, or passing `extraction`'s `source` through.
2. **`acceptAll()` sets `deadlineConfirmed: true` on every candidate.** That bypasses the "ambiguous deadlines must be chosen" rule. The Accept-all button should only set `include: true` for all. Alternatively, `acceptAll` should leave ambiguous candidates unconfirmed.
3. **There is no store API to undo a correction.** "Reset to AI suggestion" restores the value, but `updateCandidate` only ever *adds* to `corrections`. Add a `resetField(id, field)` action that restores `original` and removes the field from `corrections`. Otherwise the KPI over-counts corrections.
4. **V3 and V4 are not enforced in `confirm()`.** A follow-up with no date is silently dropped, and a follow-up after the deadline is saved as is. The UI must enforce them, and ideally the store should as well.
5. **Feedback is online-only and not queued** (doc 02 §12, gap 6).
6. **`TaskCandidate.description`** is the whole source sentence (filler included) in the mock. The real model should return a cleaned description, or omit it.
