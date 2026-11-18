# 02 · State Management Architecture: Offline Sync, Form & Voice State

| | |
|---|---|
| **Scope** | Client state in `web/src/store/*`, local persistence in `web/src/offline/*`, transport in `web/src/api/http.ts` |
| **Related tasks** | TM-049 (offline capture), TM-050 (offline sync & conflict handling), TM-039/TM-040/TM-047/TM-048 (voice intake), TM-043 (confirmation), TM-012 (profile/settings), TM-013/TM-063 (branding) |
| **Contract version** | v1 |

---

## 1. Design principles

1. **Stores own state; components own presentation.** Components call store actions or `taskCommands`. They never call `http` directly, and they call `services.ts` only for screen-local reads.
2. **Offline-first writes.** Every task mutation goes through `runOrQueue()`. Online, it calls the API. If the app is offline or the error is retryable, the mutation is queued in the IndexedDB outbox and applied optimistically to the local cache.
3. **The server is authoritative.** The local cache is a read-through mirror. Conflicts are detected with `version` (optimistic concurrency) and settled **by the user**, never silently.
4. **AI output is never auto-saved.** Extraction results stay as editable `CandidateDraft`s or `IntakeDraft`s until the user confirms (Definition of Done rule; TM-043).
5. **Small, single-purpose Zustand stores.** There is no global Redux-style store. Cross-store calls use `useXStore.getState()`.

## 2. Store map

| Store / module | File | Responsibility | Persisted? | Where |
|---|---|---|---|---|
| `useAuthStore` | `store/authStore.ts` | Session status (`booting / anonymous / authenticated`), `user`, `organization`; `bootstrap`, `login`, `acceptSession`, `refresh`, `setUser`, `setOrganization`, `logout`; permission helpers | Tokens + cached profile | `localStorage`: `tm_access_token`, `tm_refresh_token` (`lib/tokenStorage.ts`), `tm_profile` (`{user, org}`) |
| `useUiStore` | `store/uiStore.ts` | Theme preference, sidebar collapsed, task view (list/kanban/calendar), active branding, toasts | `theme`, `sidebarCollapsed`, `taskView` | `localStorage`: `tm_ui` (zustand `persist`, `partialize`) |
| `useSyncStore` | `store/syncStore.ts` | Mirrors connectivity (`online`, `simulatedOffline`), outbox `items`, intake `drafts`, `flushing`, `lastSyncAt`; `init`, `refresh`, `syncNow`, `setSimulatedOffline`; selectors `selectPendingCount`, `selectConflicts`, `selectReviewDrafts` | No (derived from IndexedDB) | Reads Dexie `outbox`, `drafts` |
| `useTaskStore` + `taskCommands` + `fetchTasks` / `fetchTaskDetail` | `store/taskStore.ts` | A `revision` counter that views subscribe to so they refetch; offline-capable commands (create, update, setStatus, complete, snooze, remove, requestExtension); cache-aware queries | Task cache | Dexie `tasks` |
| `useIntakeStore` | `store/intakeStore.ts` | The voice/text intake state machine: transcript, interim text, audio, extraction, `CandidateDraft[]`, save results | Only offline captures | Dexie `drafts` (as `IntakeDraft`) |
| `useLookupStore` | `store/lookupStore.ts` | Reference data: categories, people (directory), teams. Loaded per session and on reconnect | Yes | Dexie `kv` key `lookups` |
| `connectivity` | `offline/connectivity.ts` | Single source of truth for "online": `navigator.onLine && !simulatedOffline`; pub/sub | No (the simulated flag is in memory) | none |
| `syncEngine` | `offline/syncEngine.ts` | Outbox enqueue/flush (FIFO), id remapping, conflict parking & resolution, draft extraction | Outbox, idMap | Dexie `outbox`, `kv.idMap` |
| `localDb` | `offline/db.ts` | Dexie database `ai-task-manager` (schema v1) | n/a | IndexedDB |
| Mock backend | `api/mock/db.ts` | Demo only: the whole "server" DB | Yes | `localStorage`: `tm_mock_db_v3` |

### 2.1 IndexedDB schema (`localDb.version(1)`)

| Table | Primary key | Indexes | Row type | Contents |
|---|---|---|---|---|
| `outbox` | `++seq` (auto-increment, FIFO order) | `id`, `status`, `createdAt` | `OutboxItem` | Queued mutations: `{seq, id, op: OutboxOp, label, createdAt, attempts, status: 'queued'\|'syncing'\|'failed'\|'conflict', lastError?, serverCopy?}` |
| `tasks` | `id` | `updatedAt`, `dueAt`, `status` | `Task` | Read cache of server tasks, plus optimistic local tasks (`id = local_<clientId>`, `pendingSync: true`) |
| `drafts` | `id` | `status`, `createdAt` | `IntakeDraft` | Voice/text captures: `awaiting_extraction` → `ready_for_review` \| `failed`; can hold the audio `Blob` |
| `kv` | `key` | none | `KV` | `lookups` (categories/people/teams), `idMap` (`local_* → server id`) |

`OutboxOp` kinds are `task.create`, `task.update`, `task.complete`, `task.snooze`, `task.delete` and `extension.create`.

## 3. Data flow

```mermaid
flowchart LR
  subgraph UI
    V[Screens / components]
  end
  subgraph Stores
    TC[taskCommands<br/>runOrQueue]
    FT[fetchTasks / fetchTaskDetail]
    IS[useIntakeStore]
    SS[useSyncStore]
  end
  subgraph Transport
    HTTP["http.request()<br/>throws ApiError"]
  end
  subgraph Local["IndexedDB (Dexie)"]
    OB[(outbox)]
    TK[(tasks cache)]
    DR[(drafts)]
    KV[(kv: idMap, lookups)]
  end
  API[(REST API / mock server)]
  SE[syncEngine]
  CN[connectivity]

  V -->|mutate| TC
  V -->|read| FT
  V -->|capture / review| IS
  IS -->|confirm| TC
  IS -->|offline capture| DR
  TC -->|online| HTTP --> API
  TC -->|offline or retryable| OB
  TC -->|optimistic patch| TK
  HTTP -->|success| TK
  FT -->|online| HTTP
  FT -->|bulkPut| TK
  FT -->|fallback on retryable error| TK
  CN -->|online event| SE
  SE -->|FIFO flush| HTTP
  SE --> OB
  SE --> TK
  SE --> KV
  SE -->|processDrafts → aiApi.extract| DR
  SE -->|emit| SS
  SS --> V
```

### 3.1 Write path: `runOrQueue(online, {op, label, optimistic})`

1. If `connectivity.isOnline()`, call the API.
   - On success: `bump()` the task revision and return `{data, queued:false}`.
   - On an `ApiError` with `retryable === false` (validation, 403, 404, 409…): **rethrow**. Nothing is queued, and the form shows the error.
   - On a retryable error: fall through to step 2.
2. `syncEngine.enqueue(op, label)` adds a row to `outbox` with `status: 'queued'`.
3. `optimistic()` writes the expected result into `localDb.tasks` with `pendingSync: true`.
4. `bump()`, then return `{data, queued:true}`. The UI shows a "Saved offline — will sync" toast.

`ApiError.retryable` is true when `code ∈ {OFFLINE, NETWORK}`, `status >= 500` or `status === 429`.

### 3.2 Read path: `fetchTasks(query)`

1. Load every locally pending task (`pendingSync`).
2. Try `taskApi.list({pageSize: 500, ...query})`, then `bulkPut` the results into the cache.
3. **Overlay.** For any server item that has a pending local copy, show the local copy. Pending local items not in the server page (unsynced creates) are prepended. The result is `{items, total, fromCache:false}`.
4. On a retryable error, filter the whole local cache with `filterLocally()`, which mirrors the server's scope, filters and sort. The result is `{fromCache:true}`, and the UI shows a "Showing offline copy" note.

`fetchTaskDetail(id)` prefers a pending local copy over the server copy. Offline, it returns the cached task with empty `activity` and `extensions` arrays.

Views subscribe to `useTaskStore(s => s.revision)` and refetch whenever a command bumps it.

## 4. Offline queue semantics

| Concern | Behaviour | Code |
|---|---|---|
| **Ordering** | Strict FIFO by `seq`. Only items with `status ∈ {queued, failed}` are attempted. | `syncEngine.flush()` |
| **Single flight** | A module-level `flushing` flag; concurrent `flush()` calls return straight away. | `flush()` |
| **Retryable error** | The item goes back to `queued`, `lastError` is set, and the loop **breaks**. Later items wait, which keeps causal order (for example, update-after-create). | `if (err.retryable) … break` |
| **Non-retryable error** | The item is marked `failed` and the loop **continues**. The user sees it in the Sync center (`/app/sync`) and can discard it. Failed items are retried on the next flush. | `status: 'failed'` |
| **Conflict** | On `409 VERSION_CONFLICT`, the item is marked `conflict` with `serverCopy = err.current`. The loop continues. Conflicts are **not** retried automatically. | `status: 'conflict'` |
| **Idempotent create** | `taskCommands.create` generates `clientId = uid('c')`. The server maps `clientId → taskId` and returns the original task on a retry, so a retry never makes a duplicate. | `CreateTaskRequest.clientId`, `db.clientIds` |
| **Temp id remap** | An offline-created task gets the id `local_<clientId>`. After its `task.create` syncs, `setIdMapping(localId, serverId)` writes to `kv.idMap`, and the local row is replaced with the server task. Later ops whose `taskId` starts with `local_` are resolved through `resolveId()`. If the mapping doesn't exist yet, `resolveId` throws a retryable `NETWORK` error, which keeps the item queued. | `resolveId()`, `setIdMapping()` |
| **Version for remapped ops** | When `task.update` or `task.complete` targets a `local_*` id, the engine first runs `GET /tasks/:id` to read the fresh server `version`, because the optimistic local version is `0`. | `execute()` |
| **Delete of a never-synced task** | If no mapping exists, `task.delete` is a no-op. Normally the create is earlier in the FIFO and syncs first. | `execute()` |
| **Optimistic concurrency** | Every `UpdateTaskRequest`, `CompleteTaskRequest` and `SnoozeTaskRequest` carries the `version` the user saw. The server answers 409 with `current` if they differ. | `checkVersion()` (server) |
| **Attempts** | `attempts` goes up on every try. There is no max-attempt or back-off; the 30 s interval is the back-off. | `flush()` |

### 4.1 Conflict resolution (user-driven, Sync center `/app/sync`)

| Action | Engine call | Effect |
|---|---|---|
| **Keep mine** | `syncEngine.keepMine(seq)` | Rewrites `op.body.version = serverCopy.version`, sets the item back to `queued` and flushes. Local field values win (last writer wins on the fields the user changed). |
| **Use server** | `syncEngine.useServer(seq)` | Writes `serverCopy` into the `tasks` cache and deletes the outbox item. |
| **Discard** | `syncEngine.discard(seq)` | Deletes the outbox item. The cache is left as is (see §12). |

The Sync center shows a field-by-field comparison of the local op's `body` against `serverCopy` (title, status, dueAt, priority, assignees). It also shows the conflict's `lastError` ("This task was changed on another device").

## 5. Connectivity & sync triggers

**Connectivity** comes from `connectivity.isOnline() = !simulatedOffline && navigator.onLine`.

- The `window` `online` and `offline` events trigger `emit()`, which runs only when the value changes.
- **Simulated offline** (`setSimulatedOffline(true)`) is a developer/QA toggle, exposed in the Sync center and in the offline banner ("Go back online"). The flag lives in memory, so a reload resets it.
- `http.request()` checks `connectivity.isOnline()` **before** every call and throws `ApiError(0,'OFFLINE')`. Simulated offline is therefore watertight.

**Sync triggers** (`syncEngine.start()`, called from `useSyncStore.init()` in `App.tsx`):

| Trigger | Mechanism |
|---|---|
| App start | `void this.flush()` straight away |
| Reconnect | A `connectivity.subscribe` callback flushes when the value turns `online` |
| Periodic | `setInterval(flush, 30_000)` while the app is open |
| Manual | `useSyncStore.syncNow()` ("Sync now" button), `keepMine()` |
| Draft extraction | `processDrafts()` runs at the end of every flush |

`syncEngine.subscribe` feeds `useSyncStore.refresh()`. That refresh reloads the `items` and `drafts`, updates `flushing`, and sets `lastSyncAt` when a flush ends.

## 6. Voice / text intake state machine (`useIntakeStore`)

This diagram is drawn from the comment block in `web/src/store/intakeStore.ts`:

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> listening: start (mic)
  listening --> paused: pause
  paused --> listening: resume
  listening --> extracting: stop → extract('voice')
  idle --> extracting: typed text → extract('text')
  extracting --> review: candidates > 0
  extracting --> error: 0 candidates / AI_UNAVAILABLE / validation
  extracting --> queued: offline or retryable error → IntakeDraft(awaiting_extraction)
  review --> saving: confirm()
  review --> idle: discard / reset()
  saving --> done: all creates returned (online or queued)
  saving --> review: non-retryable error (error message shown)
  error --> idle: reset()
  queued --> idle: reset()
  done --> idle: reset() ("Capture more")
```

| State | Entered by | Data present |
|---|---|---|
| `idle` | initial, `reset()` | `language` (kept across resets) |
| `listening` / `paused` | VoiceCapturePage, driving the Web Speech API + MediaRecorder | `transcript` (final), `interim`, `startedAt` |
| `extracting` | `extract(source)` | the request is in flight |
| `review` | extraction OK, or `loadDraft(d)` | `extraction`, `candidates: CandidateDraft[]`, `draftId?` |
| `saving` | `confirm()` | none |
| `done` | all creates finished | `savedTaskIds`, `queuedSaves` |
| `queued` | offline capture | `draftId` |
| `error` | short text, no candidates, AI error | `error` (user-facing copy) |

### 6.1 Rules

- **`extract(source)`.**
  - If the text is shorter than 3 characters, it goes to `error`.
  - Otherwise it builds `ExtractRequest {text, language, timezone: user.timezone, referenceTime: now, source, multi: true}`.
  - Offline, it calls `queueOffline()` and puts an `IntakeDraft` (`awaiting_extraction`, including the audio `Blob` and `durationMs`) into Dexie `drafts`. The state becomes `queued`.
  - On a retryable API error it does the same.
  - On `AI_UNAVAILABLE` it shows "The AI service is unavailable. Use the form instead — your text has been kept."
- **`referenceTime` is captured when the user speaks**, not when the draft is processed. "Tomorrow" spoken offline on Monday still resolves to Tuesday when it syncs on Wednesday.
- **`processDrafts()`** runs after each flush and calls `aiApi.extract` for every `awaiting_extraction` draft.
  - On success the draft becomes `ready_for_review` with its `extraction`. **No task is created.**
  - On a non-retryable error the draft becomes `failed`.
  - The `sync` badge counts `ready_for_review` drafts.
- **`loadDraft(d)`** turns `d.extraction.candidates` into `CandidateDraft`s and enters `review`. After a successful `confirm()`, the draft is deleted.
- **`toDraft(candidate, userId)`.** Maps `TaskCandidate` → `CandidateDraft`:
  - `include: true`
  - `assigneeIds: [me]`
  - `deadlineConfirmed: !deadline.ambiguous`
  - `corrections: []`
  - `original` kept for "Reset to AI suggestion"
- **`updateCandidate(id, patch, field?)`** merges `patch`. When `field` is given, it adds the field to `corrections`, once per field.
- **`confirm()`.**
  - Blocks when an included candidate has no title or an unconfirmed deadline.
  - Otherwise it calls `taskCommands.create` **sequentially** for each included candidate with `source:'voice'` and `extraction:{extractionId, candidateId, corrections}`.
  - While online, it sends `aiApi.feedback` for **every** candidate, including excluded ones (`accepted:false`). This is best effort.
  - It deletes the source draft.

The full screen behaviour is in doc 03.

## 7. Form state approach

- **Local component state for forms.** `TaskFormPage` and the admin forms keep field values in `useState` or a reducer. They are not in global stores, because form state is ephemeral and route-scoped.
- **Validation in two layers.** Client checks run on blur and submit: required title, priority enum, valid date, follow-up before the deadline. Server `422 VALIDATION_FAILED` with `fields: Record<path,string>` is mapped onto inputs by key (`title`, `dueAt`, `organization.name`, `branding.primaryColor`, …). `ApiError.fields` holds the map.
- **Edit forms load through `fetchTaskDetail(id)`**, which works offline. They submit through `taskCommands.update(task, patch)` with the loaded `task.version`.
- **Deadline change on an assigned task.** The form asks for a `changeReason`, which is stored in the deadline log (TM-026/TM-066).
- **Dropdown data** (categories, people, teams) comes from `useLookupStore`. `AppShell` force-reloads it on mount and whenever `online` changes. The IndexedDB `kv.lookups` copy keeps dropdowns filled when offline.
- **Drafts of free text.** The intake transcript lives in `useIntakeStore` (memory) and is persisted only as an `IntakeDraft` when the app is offline. If extraction fails with `AI_UNAVAILABLE`, the transcript stays in the store so the form can be prefilled from it.
- **Uploads** (`uploadApi.upload`) require the network. Attachments are not queued offline: the form disables the upload control while offline and explains why.

## 8. Auth bootstrap (incl. offline boot)

```mermaid
sequenceDiagram
  participant App
  participant Auth as authStore
  participant LS as localStorage
  participant API
  App->>Auth: bootstrap()
  Auth->>LS: tm_access_token?
  alt no token
    Auth-->>App: status=anonymous
  else token
    Auth->>API: GET /me
    alt 200
      API-->>Auth: {user, organization}
      Auth->>LS: tm_profile = {user, org}
      Auth->>Auth: applyBranding(org.branding)
      Auth-->>App: status=authenticated
    else retryable (offline/5xx) and cached profile
      Auth->>LS: read tm_profile
      Auth-->>App: status=authenticated (cached user, stale permissions)
    else otherwise (401, no cache)
      Auth->>LS: clear tokens
      Auth-->>App: status=anonymous
    end
  end
```

- **`logout()`** calls `POST /auth/logout` (best effort), clears the tokens and `tm_profile`, clears `localDb.tasks`, resets branding and sets `anonymous`.
- **Global 401.** `setUnauthenticatedHandler` clears the tokens and sets `anonymous`.
- There is **no refresh-token flow** in v1. `refreshToken` is stored but never used, and the session lasts `expiresAt` (12 h in the mock).

## 9. Theming & branding state

- **Tokens.** `web/src/index.css` declares CSS variables on `:root`, with dark overrides under `[data-theme='dark']`:
  - surfaces: `--bg`, `--surface`, `--surface-2/3`, `--border`, `--border-strong`
  - text: `--fg`, `--muted`, `--subtle`
  - status: `--danger/-soft`, `--success/-soft`, `--warning/-soft`, `--info/-soft`
  - brand: `--brand`, `--brand-fg`, `--brand-soft`, `--brand-strong`

  Tailwind v4 `@theme inline` maps them to utilities (`bg-surface`, `text-muted`, `bg-brand`…).
- **Theme.**
  - `uiStore.theme ∈ {light, dark, system}` is persisted in `tm_ui`.
  - `applyThemeToDom()` sets `<html data-theme>`. It runs in `main.tsx` **before** the first render, so there is no flash.
  - A `matchMedia('(prefers-color-scheme: dark)')` listener follows the OS while the preference is `system`.
- **Branding** (`uiStore.applyBranding(branding?)`):
  - validates `primaryColor` against `/^#[0-9a-f]{6}$/i`, with fallback `#4f46e5`;
  - sets `--brand`;
  - sets `--brand-fg = contrastText(color)` from WCAG relative luminance: `L > 0.4` → `#111827`, otherwise `#ffffff`;
  - sets `document.title = branding.appName ?? 'TaskPilot AI'`.

  `--brand-soft` and `--brand-strong` are derived with `color-mix`, so they follow the brand colour automatically in both themes.
- **When branding applies.**
  - On `setUser` / `setOrganization` (login, `/me`, org settings save).
  - It is reset on logout and at app start.
  - The org logo (`branding.logoDataUrl`) appears in the sidebar header.
- `prefers-reduced-motion` turns off animations globally.

## 10. Sequence diagrams

### 10.1 Offline create, then sync

```mermaid
sequenceDiagram
  actor U as User
  participant F as TaskFormPage
  participant TC as taskCommands
  participant SE as syncEngine
  participant IDB as IndexedDB
  participant API
  U->>F: Save "Pay electricity bill"
  F->>TC: create({title,…})
  TC->>TC: clientId = c_ab12…
  TC->>TC: connectivity.isOnline() = false
  TC->>SE: enqueue({kind:'task.create', body})
  SE->>IDB: outbox.add(seq=7, status=queued)
  TC->>IDB: tasks.put({id:'local_c_ab12…', pendingSync:true, version:0})
  TC-->>F: {data, queued:true}
  F-->>U: Toast "Saved offline — will sync"
  Note over U,API: …connection restored…
  SE->>SE: online event → flush()
  SE->>API: POST /tasks {clientId:'c_ab12…', …}
  API-->>SE: 200 Task {id:'t_8f3…', number:'PERS-0003', version:1}
  SE->>IDB: kv.idMap['local_c_ab12…'] = 't_8f3…'
  SE->>IDB: tasks.delete('local_c_ab12…'); tasks.put(server task)
  SE->>IDB: outbox.delete(7)
  SE-->>U: badge cleared, lists refetch
  Note over SE,API: Retry after a lost response → same clientId → server returns the same task (no duplicate)
```

### 10.2 Conflict on update

```mermaid
sequenceDiagram
  actor A as Employee (phone, offline)
  actor M as Manager (web)
  participant SE as syncEngine
  participant API
  participant SC as Sync center
  A->>SE: update(HR-0002, {status:'in_progress'}, version 1) → queued
  M->>API: PATCH /tasks/t_2 {dueAt, version:1}
  API-->>M: 200 (version 2)
  Note over A: back online
  SE->>API: PATCH /tasks/t_2 {status:'in_progress', version:1}
  API-->>SE: 409 VERSION_CONFLICT {current: Task v2}
  SE->>SE: outbox item → status=conflict, serverCopy=v2
  SE-->>SC: badge "1 conflict"
  A->>SC: Review conflict
  alt Keep mine
    SC->>SE: keepMine(seq) → body.version=2, queued
    SE->>API: PATCH /tasks/t_2 {status, version:2}
    API-->>SE: 200 (version 3)
  else Use server
    SC->>SE: useServer(seq) → cache = v2, item deleted
  end
```

### 10.3 Offline voice capture, then review

```mermaid
sequenceDiagram
  actor U as User
  participant VC as VoiceCapturePage
  participant IS as intakeStore
  participant IDB as IndexedDB drafts
  participant SE as syncEngine
  participant AI as /ai/extract
  participant RV as ReviewExtractionPage
  U->>VC: Dictate "Send budget report to finance by Friday…"
  VC->>IS: stop → extract('voice')
  IS->>IS: offline
  IS->>IDB: put IntakeDraft{status:'awaiting_extraction', transcript, audio, referenceTime}
  IS-->>VC: status=queued ("Saved on this device. We'll extract tasks when you're back online.")
  Note over SE: reconnect → flush() → processDrafts()
  SE->>AI: POST /ai/extract {text, timezone, referenceTime (original), multi:true}
  AI-->>SE: ExtractResponse (candidates)
  SE->>IDB: draft.status = 'ready_for_review' (NO task created)
  SE-->>U: Sync badge +1 ("1 capture ready to review")
  U->>RV: Sync center → Review
  RV->>IS: loadDraft(d) → status=review
  U->>RV: edit, confirm deadline, Save 2 tasks
  RV->>IS: confirm() → taskCommands.create ×2 → aiApi.feedback ×n
  IS->>IDB: drafts.delete(d.id)
```

## 11. Swapping to Flutter / other clients

The architecture is framework-neutral. Ports should keep the **contracts** (doc 04) and the **outbox semantics** (§4) exactly the same.

| Web concept | Flutter equivalent | Notes |
|---|---|---|
| Zustand store (`useAuthStore`, `useSyncStore`, …) | BLoC/Cubit (or Riverpod `Notifier`) per store | Keep one store per concern; `revision` → a stream event |
| `taskCommands.runOrQueue` | Repository method returning `Result<T, queued>` | Same retryable rules |
| Dexie `outbox` / `tasks` / `drafts` / `kv` | Drift/sqflite tables, or Hive boxes / Isar collections | `seq` must be monotonic (an autoincrement PK) |
| `localStorage` (`tm_access_token`, `tm_profile`, `tm_ui`) | `flutter_secure_storage` for tokens; `shared_preferences` for UI prefs/profile | Tokens must be in secure storage on mobile (TM-064) |
| `connectivity.ts` | `connectivity_plus` plus a reachability ping | Include a simulated-offline debug flag |
| 30 s interval + online event | `WorkManager` / `background_fetch` + connectivity stream | Background sync is allowed on mobile; keep FIFO |
| Web Speech API + MediaRecorder | `speech_to_text` + `record` packages | Same `ExtractRequest`; send audio to `/ai/transcribe` when on-device STT is unavailable |
| React Router + guards | `go_router` with a `redirect` callback (auth → onboarding → permission) | Reuse the `homePathFor` logic and the `nav.ts` tables |
| CSS variables + `applyBranding` | `ThemeData`/`ColorScheme.fromSeed(brand)` + `ThemeExtension` | Same contrast rule for `onPrimary` |
| `uid('c')` clientId | `uuid` v4 | Must be unique per create |

## 12. Edge cases & known gaps

1. **Sequential offline updates to the same server task conflict with themselves.** The optimistic `patchCache` doesn't raise `version`, so two queued `task.update`s both carry version *n*. The first succeeds (server goes to *n+1*), and the second gets 409. Fix: track `baseVersion + pendingOps` locally, or have the engine rewrite the next op for the same task to the version the previous response returned.
2. **`task.snooze` on a `local_*` id doesn't re-read `version`**, unlike update and complete. The queued snooze carries version `0` and conflicts.
3. **Logout clears only `localDb.tasks`.** `outbox`, `drafts` and `kv` (idMap, lookups) survive. If another user signs in on the same device, the previous user's queued ops will flush **under the new user's token**. Fix: clear every table on logout (warn first if items are pending), or key the tables by `userId`.
4. **Discard / failed items leave `pendingSync` copies in the cache.** The overlay in `fetchTasks` keeps showing local changes that will never sync. Fix: on discard, refetch the task or remove the `pendingSync` flag.
5. **Partial failure in `intake.confirm()`.** If candidate 2 of 3 fails with a non-retryable error, candidate 1 is already saved and the store goes back to `review` with all candidates still included. Retrying creates candidate 1 again with a **new** `clientId`. Fix: drop saved candidates from the list, or keep a per-candidate `clientId`.
6. **AI feedback is lost offline.** `aiApi.feedback` is sent only while online and is not queued. Corrections still travel inside `CreateTaskRequest.extraction`, so the server can rebuild them.
7. **Offline voice drafts with no transcript.** If browser STT was unavailable and only audio was captured, `processDrafts` calls `/ai/extract` with empty text. That gives a 422 and the draft is marked `failed`. It should call `/ai/transcribe` first.
8. **Permissions in an offline boot come from the cached profile** and may be stale. The server is still authoritative when the queued ops sync. Expect 403 → `failed` items.
9. **No max retry / back-off** for items that fail with a 5xx: they are retried every 30 s for as long as the app is open.
10. **Uploads can't be queued.** Attachments and proof files need the network.

## 13. Test checklist

- [ ] Simulated offline: create a task → it appears with a "pending sync" marker, the outbox has 1 item, and the badge shows 1.
- [ ] Go online → the item syncs within 1 s, the `local_*` row is replaced by the server row with a number, and the badge clears.
- [ ] Kill the response after the server commits (throttle, then retry): the same `clientId` gives no duplicate task.
- [ ] Offline create → offline edit → online: the update targets the server id (idMap) and succeeds.
- [ ] Offline create → offline delete → online: the task ends up deleted on the server.
- [ ] Two devices edit the same task: one gets a conflict. "Keep mine" ends with the local values at version+1. "Use server" ends with the cache equal to the server and the item gone.
- [ ] A retryable error in the middle of the queue: later items are **not** sent (FIFO kept).
- [ ] A 422 on a queued item: the item is marked failed, later items still sync, and Discard removes it.
- [ ] Offline voice capture → the draft is `awaiting_extraction`; online → `ready_for_review`; review & save; draft deleted; **no task created before the user confirms**.
- [ ] `referenceTime` keeps the time of capture ("tomorrow" spoken yesterday resolves to today).
- [ ] An offline boot with a cached profile reaches `/app`, and the task list shows the cached data with a `fromCache` note.
- [ ] A 401 from any endpoint signs the user out and redirects to `/login?next=`.
- [ ] Branding: setting `#fde047` (light yellow) gives `--brand-fg: #111827`; `#4f46e5` gives white.
- [ ] Theme `system` follows an OS change without a reload, and the theme is applied before first paint.
- [ ] Lookups are available offline (category/assignee dropdowns are filled).
- [ ] Logout with pending outbox items (regression test for gap 3).
