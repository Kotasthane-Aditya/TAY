# 01 · Analysis of the existing project and Android feature map

This is the Phase 1 deliverable. It was produced by reading the actual source in `web/`, `backend/` and `deploy/`,
not only the stack summary. Where the code and the existing docs disagree, **the code wins**.

## 1. What the product is

tay.co.in is a multi-tenant, AI-assisted task manager with four account shapes: **Individual**, **Employee**,
**Manager** and **Business Admin**. Permissions are dynamic RBAC (a user's `permissions[]` is computed by the server
and echoed on `/me`); the client only uses them to hide screens the server would reject anyway.

## 2. Backend facts the Android client depends on

Verified by reading `backend/src/**` and running `npm run contract:check` (**77/77 client endpoints routed**).

| Topic | Fact (source) | Android consequence |
|---|---|---|
| Base URL | `https://api.tay.co.in/api/v1` (`web/.env.production.example`, `deploy/nginx/api.tay.co.in.conf`) | Per-flavor `BuildConfig.API_BASE_URL`; HTTPS only except the dev flavor's emulator loopback |
| Access token | JWT, 15 min (`JWT_ACCESS_TTL`), `expiresAt` returned with every session | Refresh on 401 and proactively when `expiresAt` is near |
| Refresh token | 30 days, **single-use, rotated** (`auth.js` `/auth/refresh` revokes the presented token) | Refresh must be **serialised** (mutex) and the new pair stored atomically. Two parallel refreshes would log the user out |
| Refresh failure | `401 UNAUTHENTICATED` | Clear session, go to login |
| Error envelope | `{ error: { code, message, fields?, current?, requestId } }` | Single `ApiError` mapping |
| Validation status | **422** `VALIDATION_FAILED` with `fields` (not 400) | Field errors are shown inline on forms |
| Conflict | `409 VERSION_CONFLICT` with `error.current` = server copy; `409 DUPLICATE` | Offline outbox parks conflicts for the user |
| Rate limit | `429 RATE_LIMITED` (login 10/min per IP+email; OTP/register 5/min per IP) | Friendly message, no auto-retry storm |
| OTP | 6 digits, 10 min, 5 attempts. `devCode` echoed only when `EXPOSE_DEV_OTP=true` | Show the dev code only when the server returns it |
| Idempotency | `clientId` in `POST /tasks` and `POST /expenses` bodies (no header) | Outbox keeps one stable `clientId` per queued create |
| Optimistic locking | `version` required on task update/complete/snooze | Outbox rebases versions exactly as `syncEngine.ts` does |
| Query arrays | repeated or comma-separated (`asArray` in `taskCommands.js`) | Send repeated params |
| Pagination | `GET /tasks` → `{items,page,pageSize,total}`, default pageSize 200, max 500, `q` search is post-decryption | Page size 50 with infinite scroll |
| Uploads | `POST /uploads` multipart field **`file`**, 20 MB max (`MAX_UPLOAD_MB`), returns `{id,name,size,mimeType,url}` | Stream from `ContentResolver`, never read fully into memory |
| Downloads | Attachment `url` is a **short-lived signed URL** (HMAC local driver, presigned S3 in prod). `GET /files/:id` needs no bearer token | Download with a plain OkHttp call; on 403 re-fetch the task for a fresh URL |
| AI | Gemini key lives on the server. `/ai/extract`, `/ai/polish-task`, `/ai/parse-expense`, `/ai/feedback` | Android only sends text |
| **Speech-to-text** | `/ai/transcribe` returns `503 AI_UNAVAILABLE` unless the client sends `transcriptHint` (no server STT provider is wired up) | **Transcription must happen on-device** (`SpeechRecognizer`); the server only does extraction |
| Exports | There are **no** report export endpoints. The web builds PDF/XLSX in the browser | PDF/XLSX/CSV are generated on-device |
| Push | Preferences exist (`notificationPrefs.push`) but there is **no device-token endpoint** | See "Known gaps" |

## 3. Design system extracted from `web/src/index.css`

Tokens are CSS variables with a light and a dark set, plus a per-organisation `--brand` override
(`Organization.branding.primaryColor`, validated as `#rrggbb`) and an automatic black/white `--brand-fg`
(WCAG luminance, threshold 0.4). `--brand-soft` is the brand at 12 % (light) / 22 % (dark) alpha and `--brand-strong` mixes
brand with black 18 % (light) / white 25 % (dark). These are reproduced one-to-one in `core/designsystem`.

Radii: card 14 dp, controls 8 dp (`rounded-lg`), badges pill. Fonts: *Plus Jakarta Sans* (display) and *Inter* (body).
Default brand `#4f46e5`; the product mark is `brand/tay-mark.svg` (rebuilt as Android vector drawables).

## 4. Screen → Android feature map

Every web route in `web/src/routes/router.tsx` has an Android destination. Nothing is dropped.

| Web route | Android destination | Package |
|---|---|---|
| `/login` `/register` `/verify-otp` `/forgot-password` `/reset-password` | Login, Register, VerifyOtp, ForgotPassword, ResetPassword | `feature/auth` |
| `/onboarding` | Onboarding (Individual vs Business, language, timezone, org) | `feature/auth` |
| `/join/:token`, `/join/submitted` | Join, JoinSubmitted (deep link `https://tay.co.in/join/<token>`, `tay://join/<token>`) | `feature/join` |
| `/about` `/contact` `/terms` `/privacy` `/support` `/app/help/:doc` | About, Contact (support ticket), Terms, Privacy, Support center | `feature/staticpages` |
| `/app` | Personal dashboard | `feature/dashboard` |
| `/app/tasks` (list / kanban / calendar) | Tasks (List, Board, Calendar, filters, search) | `feature/tasks` |
| `/app/tasks/new`, `/app/tasks/:id/edit` | Task form (incl. "Improve with AI") | `feature/tasks` |
| `/app/tasks/:id` | Task detail (snooze, extension request, complete + proof, activity, comments, follow-up, assign) | `feature/tasks` |
| `/app/capture`, `/app/capture/review` | Voice/Text capture, AI review & confirmation | `feature/capture` |
| `/app/follow-ups` | Follow-ups | `feature/tasks` |
| `/app/expenses` | Expenses rough book (+ quick add, form, charts, voice) | `feature/expenses` |
| `/app/extensions` | My extension requests | `feature/tasks` |
| `/app/insights` | Productivity insights | `feature/dashboard` |
| `/app/notifications` | Notifications | `feature/notifications` |
| `/app/sync` | Offline & sync center (queue, conflicts, drafts) | `feature/sync` |
| `/app/settings` | Settings (profile, notifications, appearance, categories, integrations, developer) | `feature/settings` |
| `/admin` | Admin dashboard | `feature/admin/dashboard` |
| `/admin/tasks`, `/admin/tasks/assign`, `/admin/tasks/bulk` | Org task manager, Assign, Bulk upload (CSV/XLSX, dry run) | `feature/admin/tasks` |
| `/admin/extensions` | Extension approvals | `feature/admin/tasks` |
| `/admin/reports` | Reports (charts, PDF, Excel, CSV) | `feature/admin/reports` |
| `/admin/celebrations` | Birthdays & anniversaries | `feature/admin/people` |
| `/admin/employees` `/admin/teams` `/admin/roles` | Employees, Teams, Roles & permissions | `feature/admin/people` |
| `/admin/hierarchy` | Hierarchy, Join link, Join requests (3 tabs) | `feature/admin/people` |
| `/admin/categories` `/admin/notification-rules` `/admin/organization` | Categories, Notification rules, Organisation & branding | `feature/admin/org` |

Route guards map to: `RequireAuth` (session gate in `AppNavHost`), `RequireOnboarded` (redirect to onboarding),
`GuestOnly` (bounce signed-in users), `RequirePermission(perms any-of, accountType)` (`PermissionGate` composable +
the same `NavCatalog` the drawer uses), and `homePathFor` (`Destination.homeFor(user)`).

## 5. Web capability → Android implementation

| Web | Android |
|---|---|
| Zustand stores | `ViewModel` + `StateFlow`, immutable UI state |
| Dexie (outbox, tasks, expenses, drafts, kv) | Room (`OutboxEntity`, `TaskEntity`, `ExpenseEntity`, `DraftEntity`, `KvEntity`) |
| `syncEngine.ts` (FIFO, id remap, version rebase, conflict park) | `OutboxProcessor` + `SyncWorker` (WorkManager, network constraint, exponential backoff) |
| `navigator.onLine` + dev toggle | `NetworkMonitor` (ConnectivityManager callback, validated-network check) + dev toggle |
| localStorage tokens | Android Keystore AES-256-GCM key + ciphertext in DataStore |
| Web Speech API | `SpeechRecognizer` (continuous restart loop, partial results, offline-pack aware) |
| MediaRecorder + Web Audio analyser | `MediaRecorder` for the audio draft + RMS from `SpeechRecognizer.onRmsChanged` for the visualiser |
| Recharts | Compose `Canvas` charts (bar, line/trend, donut) in `core/designsystem/charts` (no third-party chart dependency) |
| jsPDF + autotable | `android.graphics.pdf.PdfDocument` with a small paginating table renderer |
| SheetJS | Hand-written minimal SpreadsheetML writer/reader on `java.util.zip` (no Apache POI: it is ~20 MB and not Android-safe) |
| Theme + org branding via CSS variables | `ThemeController` (DataStore) + `BrandPalette` derived from the org colour at runtime |

## 6. Known gaps and the smallest backward-compatible fixes

1. **Push notifications (FCM).** No endpoint registers a device token. *Shipped now:* an in-app inbox, plus a periodic
   WorkManager poll of `GET /notifications` that raises local system notifications for new unread items, and local
   reminder notifications scheduled from each task's `reminderAt`. *Proposed backend change (not applied, because it needs
   Firebase credentials and a decision from you):* `POST /devices { token, platform }` and `DELETE /devices/:token`, plus
   an FCM sender in `backend/src/queues.js`. Existing endpoints and the web app are unaffected.
2. **Server speech-to-text.** Not implemented upstream; Android transcribes on-device. Audio-only captures made while
   offline therefore cannot be transcribed later: Android refuses to save an audio-only draft and offers text instead.
3. **Verified app links.** `https://tay.co.in/join/<token>` opens the app only after `tay.co.in` serves
   `/.well-known/assetlinks.json` with the release signing certificate fingerprint (template in `docs/05`). Until then the
   custom scheme `tay://join/<token>` and the "Paste join link" field work.
4. **Staging API** is not defined anywhere in the repo; the staging flavor reads `tay.stagingApiUrl` (default is a
   placeholder host).
