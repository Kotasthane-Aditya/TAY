# 04 · API Service-Layer Contracts (Frontend Integration)

| | |
|---|---|
| **Contract version** | **v1** |
| **Types** | `web/src/api/contracts.ts` (requests/responses/errors), `web/src/types/models.ts` (domain models) |
| **Client** | `web/src/api/http.ts` (transport, `ApiError`), `web/src/api/services.ts` (typed service objects) |
| **Reference behaviour** | `web/src/api/mock/server.ts`. This in-process mock is the executable specification; the backend must reproduce its rules. NLP heuristics are in `web/src/api/mock/nlp.ts`, seed data in `web/src/api/mock/db.ts` |
| **Related tasks** | TM-004 (API contract & error standards), TM-009, TM-011, TM-013–TM-017, TM-019–TM-021, TM-024–TM-027, TM-034–TM-043, TM-054–TM-063, TM-066 |

---

## 1. Conventions

### 1.1 Transport

| Topic | Rule |
|---|---|
| **Base URL** | `VITE_API_BASE_URL` (in `web/.env`), with any trailing `/` removed. Every path below is relative to it, for example `VITE_API_BASE_URL=https://api.example.com/api/v1` → `POST https://api.example.com/api/v1/auth/login`. If it is **empty**, the client uses the in-process mock (`env.useMock`) |
| **Format** | JSON in, JSON out. `Content-Type: application/json` and `Accept: application/json`. Uploads use `multipart/form-data` (§11, §13) |
| **Auth** | `Authorization: Bearer <accessToken>` on every non-public endpoint. Public endpoints: `POST /auth/login`, `/auth/register`, `/auth/otp/verify`, `/auth/otp/resend`, `/auth/password/forgot`, `/auth/password/reset`, `/support/tickets` |
| **Success status** | `200` everywhere in the mock. The client accepts **any 2xx**; `201 Created` is fine for creates, and `204` is handled as an empty body |
| **Dates** | ISO-8601 in **UTC** with `Z` (`"2026-10-10T12:30:00.000Z"`). The server stores and compares UTC |
| **Timezone** | `User.timezone` and `Organization.timezone` are IANA names (`Asia/Kolkata`). Relative-date resolution (AI extraction, "day-only = 18:00 local", bulk `dueDate` without time) uses the **request's or user's timezone**. Clients render in `user.timezone` |
| **Query arrays** | Repeated keys: `?status=pending&status=overdue`. The server must **also** accept comma-separated values (`status=pending,overdue`); the mock's `asArray()` does both. Empty or `null` params are not sent |
| **Booleans in query** | Strings `"true"` / `"false"` (e.g. `GET /extensions?mine=true`) |
| **IDs** | Opaque strings. The seed uses prefixes (`u_`, `t_`, `cat_`, `ext_`, `org_`, `role_`). The backend may use UUIDs, but clients never parse ids. **Exception:** ids starting with `local_` are client-only temp ids and never reach the server (doc 02) |
| **Pagination** | `Page<T> = { items: T[], page: number, pageSize: number, total: number }`. `page` is 1-based. `GET /tasks` defaults to `pageSize=200`, max 500. Other list endpoints return plain arrays in v1 |

### 1.2 Error envelope

Every non-2xx response has this body:

```ts
interface ApiErrorBody {
  error: {
    code: ErrorCode
    message: string                    // human readable, safe to show in UI
    fields?: Record<string, string>    // field path → message (422, some 409/400)
    current?: unknown                  // 409 VERSION_CONFLICT: server's current copy
    traceId?: string                   // correlation id (recommended for real backend)
  }
}
```

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Please fix the highlighted fields",
    "fields": { "title": "Title is required", "priority": "Choose a priority" },
    "traceId": "6f1c2a9e0d3b"
  }
}
```

| `ErrorCode` | HTTP | When | Client behaviour (`ApiError.retryable`) |
|---|---|---|---|
| `VALIDATION_FAILED` | 422 | Field validation; also an unknown role or self-deactivation | Show `fields` inline. Not retryable |
| `UNAUTHENTICATED` | 401 | Missing, expired or unknown token; inactive user; wrong login credentials | Global handler signs out (except on `/auth/login`). Not retryable |
| `FORBIDDEN` | 403 | Missing permission; business account required; deactivated account at login | Toast or `Forbidden` view. Not retryable |
| `NOT_FOUND` | 404 | Unknown resource **or not visible to the caller**; unknown route | Empty state. Not retryable |
| `VERSION_CONFLICT` | 409 | `version` mismatch on a task mutation; `current` holds the server copy | Offline queue → conflict state. Not retryable |
| `DUPLICATE` | 409 | Unique-constraint or state conflicts: email already registered, number override in use, prefix in use, extension already pending or decided, category or role still in use | Inline message. Not retryable |
| `INVALID_OTP` | 400 | Wrong, expired or unknown OTP or reset token | Inline on the code field |
| `RATE_LIMITED` | 429 | Too many requests (real backend; the mock never sends it) | **Retryable** |
| `AI_UNAVAILABLE` | 503 | STT/LLM provider down or not configured | Retryable by status (≥ 500). Intake shows "Use the form instead" |
| `INTERNAL` | 500 | Unhandled server error | **Retryable** |
| `OFFLINE` *(client only)* | 0 | `connectivity.isOnline() === false`. The request is never sent | **Retryable**, goes to the outbox |
| `NETWORK` *(client only)* | 0 | `fetch` threw (DNS, CORS, connection reset) | **Retryable** |

`ApiError.retryable` is `code ∈ {OFFLINE, NETWORK} || status >= 500 || status === 429`. Only retryable failures are queued by the offline outbox.

### 1.3 Concurrency & idempotency

- **Optimistic concurrency.** Every `Task` has `version: number`, starting at 1 and going up by one on every server-side mutation. `PATCH /tasks/:id`, `POST /tasks/:id/snooze` and `POST /tasks/:id/complete` take `version`. If it doesn't equal the stored version, the server returns `409 VERSION_CONFLICT` with `error.current = <Task>`. If `version` is omitted, the check is skipped; clients must always send it. Every mutating task endpoint (assign, attachments, follow-up, extension approval) bumps `version` and `updatedAt`.
- **Idempotent create.** `CreateTaskRequest.clientId` is a client-generated unique key. The server keeps `clientId → taskId`. If the same `clientId` arrives again, the server **returns the original task with 200** and doesn't create a new one, even if the body differs. Keep the mapping for at least 30 days.
- **Overdue derivation on read.** Every task read (list, detail, dashboards, reports, extension lists) applies `refreshStatus()`: `status := 'overdue'` when `status ≠ completed && dueAt < now`. This change doesn't bump `version`. Moving `dueAt` into the future on an overdue task (through PATCH, snooze or extension approval) sets `status := 'pending'`.

### 1.4 Visibility rules (applied before permission checks)

`visibleTasks(user)` includes a task when **any** of these hold:

- `task.createdBy === user.id`;
- `task.assigneeIds` includes `user.id`;
- `user.orgId && task.orgId === user.orgId && user` has `task.view_all`.

A task that isn't visible gives **404**, not 403.

---

## 2. Auth

### `POST /auth/login` (public)

**Request** `LoginRequest`: sign in with an email address **or** a phone number, plus the password.
```json
{ "email": "employee@acme.test", "password": "Demo@1234" }
{ "phone": "+91 98200 11111", "password": "Demo@1234" }
```
The server also accepts the value as `identifier` and decides by its shape: an `@` means email, otherwise it must be a phone number (7 to 15 digits; spaces, dashes, dots, brackets and `+` allowed). Phone numbers are matched on their last 10 digits, so `+91 98200 11111`, `098200-11111` and `9820011111` are the same number. Phone is optional at sign-up, so a person who never gave one signs in with email.

**Response** `AuthSession`
```json
{
  "accessToken": "tok_3f9a1c2b7d4e",
  "refreshToken": "ref_8b2c0e9a1f5d",
  "expiresAt": "2026-10-08T00:15:00.000Z",
  "user": {
    "id": "u_emp1", "name": "Anita Desai", "email": "employee@acme.test",
    "accountType": "business", "role": "employee", "roleId": "role_employee",
    "permissions": ["task.create"], "orgId": "org_acme", "departmentId": "cat_hr", "managerId": "u_mgr",
    "active": true, "onboarded": true, "language": "en-IN", "timezone": "Asia/Kolkata",
    "avatarColor": "#db2777",
    "notificationPrefs": { "push": true, "email": true, "sms": false, "dailyDigest": true },
    "createdAt": "2026-06-09T06:45:00.000Z"
  },
  "organization": {
    "id": "org_acme", "name": "Acme Industries", "industry": "Manufacturing", "size": "51-200",
    "branding": { "appName": "Acme Tasks", "primaryColor": "#4f46e5" },
    "whitelist": [{ "id": "wl_1", "name": "Outlook Mail", "identifier": "com.microsoft.outlook", "enabled": true }],
    "timezone": "Asia/Kolkata",
    "carryForward": { "enabled": true, "period": "daily", "agingThreshold": 3 },
    "createdAt": "2026-03-21T06:45:00.000Z"
  }
}
```
**Errors**
- 422 `VALIDATION_FAILED`: `fields.identifier` is "Enter your email or phone number" (empty) or "Enter a valid email or phone number" (neither shape); `fields.password` is "Password is required".
- 401 `UNAUTHENTICATED` "Incorrect email or password" (email) or "Incorrect phone number or password" (phone). Don't reveal which part was wrong.
- 403 `FORBIDDEN` "This account has been deactivated. Contact your administrator."

**Server notes.** Email matching is case-insensitive and trimmed. A phone number is not unique across accounts (it is free text on the profile), so every account with that number is tried and the one whose password matches signs in. The login rate limit is keyed on IP plus the email or phone typed. Session TTL is 12 h in the mock. `organization` is omitted for individuals. The client does **not** fire its global 401 handler for this path.

### `POST /auth/register` (public)

**Request** `RegisterRequest`
```json
{ "name": "Neha Kulkarni", "phone": "+91 98220 12345", "email": "neha@example.com", "password": "Secur3Pass" }
```
The **phone number is required; the email is optional** (omit it or send `""`). There is **no confirm-password field and, by default, no verification step**: the account is active and signed in straight away.

**Response (default, instant sign-up)** `{ "kind": "session", "session": AuthSession }` with `user.onboarded: false` (the client continues to onboarding). With `REQUIRE_SIGNUP_VERIFICATION=true` on the server the response is the `OtpChallenge` below instead (no `kind`; clients check for `kind === "session"` first) and the account is activated by `POST /auth/otp/verify`.

`OtpChallenge` (verification mode)
```json
{ "challengeId": "otp_a1b2c3d4e5f6", "channel": "sms", "destinationMasked": "+••••••••2345", "expiresAt": "2026-10-07T12:25:00.000Z" }
```
`channel` is `sms` or `email`: the code goes by SMS whenever an SMS provider is configured (`SMS_PROVIDER`), otherwise to the email if one was given, otherwise by SMS (in development the code is only logged and echoed as `devCode`; in production without a provider the request answers 503 "SMS delivery is not configured. Contact support.").
**Errors**
- 422 with fields `name` ("Name is required"), `phone` ("Phone number is required" / "Enter a valid phone number"), `email` ("Enter a valid email", only when one was typed) and `password`. Password rule: at least 8 characters with upper case, lower case and a digit. Messages: "Use at least 8 characters" / "Include upper and lower case letters and a number".
- 409 `DUPLICATE` `fields.email = "Already registered"` or `fields.phone = "Already registered"` (a number is matched on its last 10 digits). An unverified earlier attempt with the same email or number is refreshed instead of blocked.
- 503 `SERVICE_UNAVAILABLE` "Sign-up without an email is not available yet. Please enter an email address." until migration 009 (`users.email` nullable) is applied.

Accounts without an email return `user.email = ""` (never null). Their codes and password resets go by SMS.

**Server notes.** Creates the user as `accountType:'individual'`, `role:'individual'`, `permissions:['task.create','report.view']`, `active:false` (activated by the OTP), `onboarded:false`, and `timezone` taken from the server or client. Sends a 6-digit OTP valid for 10 min. The mock's OTP is always `123456`. Rate-limit per email/IP (429).

### `POST /auth/otp/verify` (public)

**Request** `VerifyOtpRequest`
```json
{ "challengeId": "otp_a1b2c3d4e5f6", "code": "123456" }
```
**Response** `VerifyOtpResponse`. It is a discriminated union:
```json
{ "kind": "session", "session": { "accessToken": "tok_…", "refreshToken": "ref_…", "expiresAt": "…", "user": { "...": "…", "active": true, "onboarded": false } } }
```
```json
{ "kind": "reset", "resetToken": "rst_9c8b7a6d5e4f" }
```
**Errors**
- 400 `INVALID_OTP` "This code has expired. Request a new one." (unknown or expired challenge).
- 400 `INVALID_OTP` "Incorrect code" with `fields.code`.

**Server notes.** A challenge is single-use and is deleted on success. Purpose `register` activates the user and returns a session. Purpose `reset` returns a one-time `resetToken`. Limit attempts per challenge (for example 5, then the challenge is invalidated).

### `POST /auth/otp/resend` (public)

**Request** `{ "challengeId": "otp_a1b2c3d4e5f6" }`. **Response** `OtpChallenge`: same `challengeId`, new `expiresAt`. **Errors**: 400 `INVALID_OTP` "Challenge not found. Start again."

### `POST /auth/password/forgot` (public)

**Request** `ForgotPasswordRequest` `{ "email": "individual@demo.test" }` or `{ "phone": "+91 98200 11111" }` (also accepted as `identifier`). A phone number gets its code by SMS (`channel: "sms"`). **Response** `OtpChallenge`.

**Errors**: 422 on the key that was sent (`email`, `phone` or `identifier`); 503 when the needed channel (email or SMS) is not configured.

**Server notes.** This endpoint **must not reveal whether the account exists.** Unknown emails get a well-formed challenge too (with a masked destination and an expiry), but no OTP is sent and verifying it fails with `INVALID_OTP`.

### `POST /auth/password/reset` (public)

**Request** `ResetPasswordRequest` `{ "resetToken": "rst_9c8b7a6d5e4f", "newPassword": "N3wPassword" }`. **Response** `{ "ok": true }`.

**Errors**: 400 `INVALID_OTP` "Reset link expired. Start again."; 422 `fields.newPassword`.

**Server notes.** The token is single-use. Recommended: revoke the user's existing sessions.

### `POST /auth/logout`

Auth required. **Response** `{ "ok": true }`. **Server notes.** Revoke the access token and the refresh token. The client ignores failures.

> **No refresh endpoint in v1.** `refreshToken` is issued but never used. A 401 signs the user out. A `POST /auth/refresh` endpoint is planned for v1.1.

---

## 3. Profile & onboarding

### `GET /me`

**Response** `{ user: User, organization?: Organization }` (same shapes as in login). The client calls it at boot, and the result drives permissions, branding and landing.

### `PATCH /me`

**Request** `UpdateProfileRequest`
```json
{ "name": "Anita Desai", "phone": "+91 98200 22222", "language": "hi-IN", "timezone": "Asia/Kolkata",
  "notificationPrefs": { "push": true, "email": false, "sms": false, "dailyDigest": true } }
```
**Response** `User`. **Errors**: 422 `fields.name` when it is blank; 422 `fields.dateOfBirth` (see §17b).

**Server notes.** Only whitelist the fields above. The mock does `Object.assign(user, body)`, which would let a client send `permissions` or `role`; the backend **must not** do that. `language` must be one of `SUPPORTED_LANGUAGES` (`web/src/config/env.ts`).

### `POST /me/onboarding`

**Request** `OnboardingRequest`
```json
{ "accountType": "business", "language": "en-IN", "timezone": "Asia/Kolkata",
  "organization": { "name": "Globex Logistics", "industry": "Logistics", "size": "11-50" } }
```
**Response** `{ user: User, organization?: Organization }`
```json
{
  "user": { "id": "u_9f8e7d6c5b4a", "accountType": "business", "role": "admin", "orgId": "org_51c0ffee", "onboarded": true,
            "permissions": ["task.create","task.assign","task.bulk","task.delete_any","task.view_all","extension.approve","employee.manage","role.manage","category.manage","org.manage","branding.manage","notification_rules.manage","report.view","report.export"], "...": "…" },
  "organization": { "id": "org_51c0ffee", "name": "Globex Logistics", "branding": { "appName": "Globex Logistics Tasks", "primaryColor": "#4f46e5" },
                    "whitelist": [], "timezone": "Asia/Kolkata", "carryForward": { "enabled": true, "period": "daily", "agingThreshold": 3 }, "createdAt": "2026-10-07T12:15:00.000Z" }
}
```
**Errors**: 422 `fields["organization.name"]` "Organisation name is required" (business).

**Server notes.** This must be one atomic transaction:

- It sets `language`, `timezone` and `onboarded=true` on the user.
- **Business:**
  - Create the org, with branding `appName = "<name> Tasks"`, colour `#4f46e5`, an empty whitelist and carry-forward `{enabled:true, period:'daily', agingThreshold:3}`.
  - Create **three system roles**: Administrator (all permissions), Manager (the manager template; see doc 01 §6.2) and Employee (`task.create`).
  - Make the caller `accountType:'business'`, `role:'admin'`, `roleId` = the new Administrator role, with all permissions.
  - Create the default category **General / GEN** (department, `#4f46e5`).
- **Individual:** create the personal categories **Personal / PERS** (`#d97706`) and **Work / WORK** (`#0891b2`).
- **Recommended (not in the mock):** reject with 409 if the user is already onboarded.

---

## 4. Directory

### `GET /directory`

**Response** `DirectoryEntry[]` (`services.ts`). It lists all users in the caller's org, active and inactive; individuals get only themselves.
```json
[
  { "id": "u_mgr",  "name": "Rahul Verma", "email": "manager@acme.test",  "avatarColor": "#0891b2", "active": true, "role": "manager",  "departmentId": "cat_ops", "designationId": "d_ops_mgr" },
  { "id": "u_emp1", "name": "Anita Desai", "email": "employee@acme.test", "avatarColor": "#db2777", "active": true, "role": "employee", "departmentId": "cat_hr", "designationId": "d_hr_exec" }
]
```
`designationId` is the person's post (see `GET /designations`); absent for individuals and for people without a post. Clients use it to turn "all the Operations Executive people" into the people who hold that post. `managerId` is the manager an admin set, when there is one; with `reportsTo` it tells the client who reports to the user.

**Server notes.** No permission is needed. Return only these fields, no PII beyond them. The client caches the list for offline pickers.

---

## 5. Tasks

### `GET /tasks`

**Permission**: none. `scope=org` needs `task.view_all`.

**Query** `TaskQuery`:

| Param | Type | Notes |
|---|---|---|
| `q` | string | Case-insensitive match on title, number, description and tags |
| `status` | `TaskStatus[]` | Matches the *derived* status (overdue already applied) |
| `priority` | `Priority[]` | |
| `categoryId` | `string[]` | |
| `assigneeId` | `string[]` | any-of |
| `scope` | `mine` (default) \| `assigned` \| `org` | `mine` = created by **or** assigned to me; `assigned` = assigned to me; `org` = all visible (403 without `task.view_all`) |
| `kind` | `individual` \| `organizational` | Optional, **replaces `scope` when present** (clients still send a legacy `scope` too so older servers keep working: `individual` → `mine`; `organizational` → `org` with `task.view_all`, otherwise `mine`, never `assigned`, because `assigned` hides the tasks a person created for others; clients then narrow the superset with the same rule). `individual` = created by me and assigned to nobody but me (a personal to-do). `organizational` = every other task I can see: tasks others assigned to me or I delegated, and the whole organisation for callers with `task.view_all`. Unknown value → 422 `fields.kind`. **Individual accounts** (a one-person workspace) use the same two lists, but there the kind is *stored* on the task (`Task.kind`; a task made before migration 010 counts as `individual`): `individual` = tasks filed as individual, `organizational` = tasks filed as organizational. Both are still assigned to the owner only |
| `dueFrom`, `dueTo` | ISO | inclusive, compared to `dueAt` |
| `tag` | string | exact tag |
| `sort` | `dueAt` (default; no-due last) \| `-dueAt` \| `priority` (high first) \| `-updatedAt` \| `createdAt` | |
| `page`, `pageSize` | number | defaults 1 / 200, max 500 |

`GET /tasks?scope=assigned&status=pending&status=overdue&sort=dueAt`

**Response** `Page<Task>`
```json
{
  "items": [
    {
      "id": "t_2", "number": "HR-0002", "title": "Schedule interviews for backend candidates",
      "description": "Schedule interviews for backend candidates. Added during seed data generation for the demo workspace.",
      "categoryId": "cat_hr", "tags": ["hiring"], "priority": "high", "status": "pending",
      "dueAt": "2026-10-08T12:30:00.000Z", "createdAt": "2026-10-01T06:45:00.000Z", "updatedAt": "2026-10-06T06:45:00.000Z",
      "createdBy": "u_admin", "assigneeIds": ["u_emp1", "u_emp3"], "orgId": "org_acme", "source": "form",
      "followUp": { "id": "fu_t_2", "taskId": "t_2", "note": "Follow up for approval", "dueAt": "2026-10-07T04:30:00.000Z",
                    "urgency": "high", "status": "pending", "aiGenerated": false, "history": [] },
      "carryForwardCount": 0, "attachments": [], "version": 1
    }
  ],
  "page": 1, "pageSize": 200, "total": 1
}
```
**Errors**: 403 `FORBIDDEN` "Missing permission: task.view_all" (`scope=org`).

### `POST /tasks`

**Permission**: none for self-assigned tasks. `task.assign` when any assignee isn't the caller, or when `numberOverride` is set.

**`kind`** (`individual` | `organizational`, optional) is stored for **individual accounts** only (default `individual`; unknown value → 422 `fields.kind`). Business accounts ignore it: their kind is derived from the assignees. The `Task` response carries `kind` for individual accounts and omits it for business accounts.

**Request** `CreateTaskRequest`
```json
{
  "clientId": "c_5e1d2f3a4b6c",
  "title": "Send the quarterly budget report to finance",
  "description": "I need to send the quarterly budget report to finance by Friday, it is urgent.",
  "categoryId": "cat_fin",
  "tags": ["report", "budget"],
  "priority": "high",
  "dueAt": "2026-10-09T12:30:00.000Z",
  "reminderAt": "2026-10-09T08:30:00.000Z",
  "assigneeIds": ["u_emp2"],
  "kind": "individual",
  "teamId": "team_core",
  "source": "voice",
  "followUp": { "note": "Confirm with finance that the report was received", "dueAt": "2026-10-08T04:30:00.000Z", "urgency": "medium", "aiGenerated": true },
  "attachmentIds": ["file_a1b2c3d4e5f6"],
  "extraction": { "extractionId": "ext_77aa88bb99cc", "candidateId": "cand_1122aabbccdd", "corrections": ["categoryId"] }
}
```
**Response** `Task`, with `status:'pending'` and `version:1`.
```json
{ "id": "t_9a8b7c6d5e4f", "number": "FIN-0005", "title": "Send the quarterly budget report to finance", "status": "pending",
  "priority": "high", "categoryId": "cat_fin", "assigneeIds": ["u_emp2"], "createdBy": "u_admin", "orgId": "org_acme",
  "source": "voice", "carryForwardCount": 0, "attachments": [{ "id": "file_a1b2c3d4e5f6", "name": "budget.xlsx", "size": 48213,
  "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "url": "https://files.example.com/…", "uploadedAt": "2026-10-07T12:15:00.000Z", "kind": "attachment" }],
  "version": 1, "createdAt": "2026-10-07T12:15:00.000Z", "updatedAt": "2026-10-07T12:15:00.000Z", "tags": ["report","budget"],
  "dueAt": "2026-10-09T12:30:00.000Z", "followUp": { "id": "fu_0d9c8b7a6e5f", "taskId": "t_9a8b7c6d5e4f", "note": "Confirm with finance that the report was received",
  "dueAt": "2026-10-08T04:30:00.000Z", "urgency": "medium", "status": "pending", "aiGenerated": true, "history": [] } }
```
**Errors**
- 422: `title` "Title is required"; `priority` "Choose a priority"; `dueAt` "Invalid date".
- 403 "Missing permission: task.assign".
- 409 `DUPLICATE` `fields.numberOverride = "Already in use"`.

**Server notes**
1. **Idempotency.** If `clientId` was seen before, return the existing task (§1.3).
2. If `assigneeIds` is empty, it defaults to `[caller]`.
3. **Numbering engine (TM-016).**
   - If `numberOverride` is given, it must be unique across tasks (409 otherwise) and needs `task.assign`. The contract intends admin-only; the mock checks `task.assign`.
   - Otherwise, if the category belongs to the caller's org (or is the individual's own category), allocate `${prefix}-${pad4(nextSequence++)}`, for example `HR-0001` or `OPS-0045`. This must be **atomic**: use a row lock or sequence per category.
   - With no category there is no number.
   - A `categoryId` the caller can't see is ignored and the task is uncategorised.
4. **`orgId`.** It is the caller's org when assigning to others; otherwise the category's `orgId`. Personal tasks without an org category have no `orgId`.
5. `followUp` creates a `FollowUp` with `status:'pending'` and `history:[]`. `attachmentIds` must refer to files this user uploaded.
6. **Audit (TM-066).** Write the activity `created` with the message `Task created via {source}` and, if `extraction` is set, `(AI, {n} correction(s))`. Store `extraction` for KPI joins. If there are other assignees, also write `assigned` with "Assigned to {names}".
7. **Notifications.** Assignees other than the caller get `task_assigned`: "New task assigned", `body: "{number} {title}"`, `link: /app/tasks/{id}`.
8. Recommended (the mock doesn't do this): check that assignees exist, are **active** and belong to the caller's org; check `teamId` belongs to the org; enforce `task.create`.

### `GET /tasks/:id`

**Response** `TaskDetailResponse`
```json
{
  "task": { "id": "t_5", "number": "FIN-0001", "title": "Reconcile vendor invoices for September", "status": "overdue",
            "priority": "high", "escalated": true, "carryForwardCount": 2, "assigneeIds": ["u_emp2"], "version": 1, "...": "…" },
  "activity": [
    { "id": "a_ext_2", "taskId": "t_5", "type": "extension_requested", "actorId": "u_emp2", "at": "2026-10-06T06:45:00.000Z",
      "message": "Requested 2 more day(s)", "meta": { "reason": "Two vendors have not shared final invoices yet." } },
    { "id": "a_t_5_e", "taskId": "t_5", "type": "escalated", "actorId": "system", "at": "2026-10-07T06:45:00.000Z",
      "message": "Auto-escalated to manager after 24h overdue" }
  ],
  "extensions": [
    { "id": "ext_2", "taskId": "t_5", "requestedBy": "u_emp2", "currentDueAt": "2026-10-06T12:30:00.000Z",
      "requestedDueAt": "2026-10-08T12:30:00.000Z", "reason": "Two vendors have not shared final invoices yet.",
      "status": "pending", "createdAt": "2026-10-06T06:45:00.000Z" }
  ]
}
```
`activity` and `extensions` are sorted newest first. **Errors**: 404 `NOT_FOUND` "Task not found" (missing or not visible). `actorId: "system"` marks automation (carry-forward, escalation).

### `PATCH /tasks/:id`

**Permission**:

- **Owner** (`createdBy`) or an org user with `task.assign` can edit every field.
- An **assignee** without those rights can change **only `status`**.
- `assigneeIds` changes need `task.assign`.

**Request** `UpdateTaskRequest`
```json
{ "version": 3, "title": "Schedule interviews for 2 backend candidates", "priority": "high",
  "dueAt": "2026-10-09T12:30:00.000Z", "changeReason": "Candidate asked to reschedule", "assigneeIds": ["u_emp1", "u_emp3"],
  "categoryId": "cat_hr", "tags": ["hiring", "interview"], "status": "in_progress", "reminderAt": null }
```
Fields that are `null` clear the value (`categoryId`, `dueAt`, `reminderAt`). Omitted fields are left unchanged. `kind` (`individual` | `organizational`) moves a task between the two lists for individual accounts; business accounts ignore it; unknown value → 422 `fields.kind`.

**Response** `Task` (`version` + 1).

**Errors**
- 403 "You cannot edit this task".
- 403 "Only the task owner can change these fields. Request an extension to change the deadline." (an assignee sending more than `status`).
- 403 "Missing permission: task.assign".
- 409 `VERSION_CONFLICT` with `current`.
- 422 `fields.title`.
- 404.

**Server notes**
- **Deadline change audit (TM-026/TM-066).** When `dueAt` changes, write the activity `deadline_changed` with `meta {from, to, reason: changeReason}`. If the task was overdue and the new deadline is in the future, `status := 'pending'`. `changeReason` is *required* by contract when the task has assignees other than the editor; the mock doesn't enforce it, but the backend should return 422 `fields.changeReason`.
- **Status change.** Write `status_changed` (or `completed`) with `meta {from, to}`. Set `completedAt` when the status becomes `completed`, and clear it otherwise.
- **Assignee change.** Write `assigned`, and notify only the **newly** added assignees (`task_assigned`).
- Any other changed simple field adds one `updated` activity: "Updated title, priority".
- After every PATCH, notify all assignees other than the editor with `task_updated` ("Task updated").
- `teamId` is not accepted by PATCH in v1. Use `POST /tasks/:id/assign`.

### `DELETE /tasks/:id`

**Permission**: the creator, or `task.delete_any`. **Response** `{ "ok": true }`.

**Errors**: 403 "You cannot delete this task"; 404.

**Server notes.** A soft delete is recommended (keep the audit trail); the mock hard-deletes. No `version` check.

### `POST /tasks/:id/snooze`

**Request** `SnoozeTaskRequest`
```json
{ "version": 2, "target": "deadline", "until": "2026-10-10T12:30:00.000Z", "reason": "Waiting on vendor quote" }
```
**Response** `Task`.

**Errors**: 422 `fields.until` "Pick a time in the future"; 409 `VERSION_CONFLICT`; 403 "Deadline is set by your manager. Request an extension instead."; 404.

**Server notes**
- `target: 'reminder'` sets `snoozedUntil = reminderAt = until`.
- `target: 'deadline'` is allowed only for the owner, a personal task (no `orgId`), or a holder of `task.assign`. Assignees of org tasks must use extension requests. It logs `deadline_changed {from, to, reason}`, sets `dueAt = until`, and changes an overdue task to pending.
- Both targets log `snoozed` with "Snoozed {target} until {date}" and `meta {reason, to}`.

### `POST /tasks/:id/complete`

**Request** `CompleteTaskRequest`
```json
{ "version": 1, "note": "Interviews scheduled for Thu & Fri.", "proofAttachmentIds": ["file_c0ffee123456"] }
```
**Response** `Task` (`status:'completed'`, `completedAt`, `completionNote`, proof attachments with `kind:'proof'`).

**Errors**: 409 `VERSION_CONFLICT`; 404.

**Server notes**
- Any user who can see the task can complete it. Recommended: restrict to the owner, assignees and `task.assign` holders.
- A pending follow-up becomes `done`.
- Log `completed`: "Marked complete with {n} proof file(s)" with `meta.reason = note`.
- If the completer isn't the creator, notify the creator with `task_updated`: "Task completed", "{name} completed {number}".

### `POST /tasks/:id/assign`

**Permission**: `task.assign`.

**Request** `AssignTaskRequest`
```json
{ "assigneeIds": ["u_mgr"], "teamId": "team_core", "mode": "escalate", "note": "Overdue 2 days, vendor unresponsive" }
```
**Response** `Task`.

**Errors**: 403; 422 `fields.assigneeIds` "Pick at least one person"; 404.

**Server notes**
- This **replaces** `assigneeIds` and `teamId`.
- `mode`:
  - `assign` / `reassign`: log `assigned`, with "Assigned to …" / "Reassigned to …".
  - `escalate`: also set `escalated=true` and log `escalated`.
- `meta.reason = note`.
- Notify every listed assignee: "Task assigned" / "Task reassigned" / "Task escalated".
- Bumps the version. The request has no `version` field in v1, so the last write wins.

### `POST /tasks/:id/comments`

**Request** `{ "message": "Shared the shortlist with Sneha." }`. **Response** `{ "ok": true }`.

**Errors**: 422 `fields.message` "Write a comment". **Server notes.** Stored as a `comment` activity entry. Doesn't bump the version.

### `POST /tasks/:id/attachments`

**Request** `{ "attachmentIds": ["file_a1b2c3d4e5f6"] }` (ids from `POST /uploads`). **Response** `Task`.

**Server notes.** Appends the files with `kind:'attachment'` and logs `attachment` "Attached {names}". Bumps the version.

---

## 6. Follow-ups (TM-035 – TM-038)

### `PUT /tasks/:id/follow-up`

Creates or replaces the follow-up.

**Request** `{ note: string, dueAt: string, urgency?: Priority }`
```json
{ "note": "Check approval status with legal", "dueAt": "2026-10-09T04:30:00.000Z", "urgency": "high" }
```
**Response** `Task`.

**Errors**: 422 `fields.note` "Describe the follow-up" and `fields.dueAt` "Pick a date"; 404.

**Server notes**
- If a follow-up exists, push a history entry `{at, from: oldDueAt, to, status:'rescheduled', by}`, then overwrite it and reset its status to `pending`.
- If there is none, create one with `urgency` defaulting to `medium` and `aiGenerated:false`.
- Log `follow_up` "Follow-up set for {date}". Bumps the version.
- Schedule a reminder per the notification rules (`follow_up_due`, `leadMinutes`).

### `PATCH /tasks/:id/follow-up`

**Request** `UpdateFollowUpRequest` `{ "status": "done" }` or `{ "dueAt": "2026-10-10T04:30:00.000Z" }`. **Response** `Task`.

**Errors**: 404 "No follow-up on this task".

**Server notes**
- If `dueAt` changes, the status is forced to **`rescheduled`**. Otherwise the given `status` applies.
- Always push history `{at, from, to, status, by}`.
- Log `follow_up` "Follow-up {status}". Bumps the version.

### `GET /follow-ups`

**Query**: `status?: FollowUpStatus[]`, `scope?: 'org'`.

**Response** `FollowUpWithTask[]` (`FollowUp & {taskTitle, taskNumber?}`), sorted by `dueAt` ascending.
```json
[
  { "id": "fu_t_2", "taskId": "t_2", "note": "Follow up for approval", "dueAt": "2026-10-07T04:30:00.000Z", "urgency": "high",
    "status": "pending", "aiGenerated": false, "history": [], "taskTitle": "Schedule interviews for backend candidates", "taskNumber": "HR-0002" }
]
```
**Server notes.** By default, the list covers tasks the caller created or is assigned to. With `scope=org`, it covers every *visible* task, which in practice requires `task.view_all`.

---

## 7. Bulk creation (TM-021)

### `POST /tasks/bulk`

**Permission**: `task.bulk`.

**Request** `BulkCreateRequest`. The rows are parsed client-side from CSV/Excel with SheetJS.
```json
{
  "dryRun": true,
  "rows": [
    { "rowNumber": 2, "title": "Collect Q3 attendance sheets", "category": "HR", "priority": "Medium", "dueDate": "2026-10-15",
      "assigneeEmails": "employee@acme.test; sneha@acme.test", "tags": "attendance, payroll" },
    { "rowNumber": 3, "title": "", "category": "LEGAL", "priority": "Urgent", "dueDate": "15/10/2026", "assigneeEmails": "meera@acme.test" }
  ]
}
```
**Response** `BulkCreateResponse`
```json
{
  "created": 0, "failed": 1,
  "results": [
    { "rowNumber": 2, "ok": true },
    { "rowNumber": 3, "ok": false, "errors": ["Title is required", "Unknown category \"LEGAL\"", "Priority must be High, Medium or Low",
      "Invalid due date \"15/10/2026\"", "meera@acme.test is deactivated"] }
  ]
}
```
With `dryRun:false`, successful rows return `{ rowNumber, ok:true, taskId:"t_…", number:"HR-0005" }` and `created` is their count.

**Server notes**
- **Per-row validation:**
  - title required;
  - `category` matches a category **prefix or name** (case-insensitive) visible to the caller;
  - `priority` ∈ high/medium/low, case-insensitive, default `medium`;
  - `dueDate` must parse;
  - each `assigneeEmails` entry (separated by `;` or `,`) must match a user in the org who is **active**.
- **Date-only `dueDate`** (10 characters or fewer) means **18:00 local** in the org timezone. The mock uses server-local time.
- `tags` are separated by `;` or `,`.
- With no assignees, the task is self-assigned.
- Rows are processed independently, so valid rows are created even if others fail. A `dryRun` creates nothing (`created: 0`).
- Each created row goes through the same create logic as `POST /tasks` (numbering, audit, notifications) with `source:'bulk'`.
- Limit 1 000 rows per request (recommended).

---

## 8. Uploads

### `POST /uploads` (multipart)

**Form fields**: `file` (binary). **Response** `UploadResponse`
```json
{ "id": "file_a1b2c3d4e5f6", "name": "proof-of-delivery.pdf", "size": 182044, "mimeType": "application/pdf", "url": "https://files.example.com/org_acme/file_a1b2c3d4e5f6?sig=…" }
```
**Errors**: 422 "No file provided"; 422 "Files must be 20 MB or smaller".

**Server notes**
- Maximum size 20 MB.
- Store in object storage, with access controlled by owner and org (TM-065). `url` should be a short-lived signed URL; the mock returns a `blob:` object URL.
- A file is linked to a task only by `attachmentIds` / `proofAttachmentIds` in a later call.
- Recommended: MIME allow-list and a virus scan.

---

## 9. Extensions (TM-027 / TM-062)

### `GET /extensions`

**Query**: `status?: ExtensionStatus[]`, `mine?: 'true'`.

**Permission**:

- `mine=true` → the caller's own requests.
- Otherwise `extension.approve` is needed: the response lists every request on tasks in the caller's org. Without the permission, the list is **empty** (not 403).

**Response** `ExtensionWithTask[]`, newest first:
```json
[
  { "id": "ext_1", "taskId": "t_4", "requestedBy": "u_emp1", "currentDueAt": "2026-10-05T12:30:00.000Z",
    "requestedDueAt": "2026-10-08T12:30:00.000Z", "reason": "Waiting for laptops from IT before kit can be assembled.",
    "status": "pending", "createdAt": "2026-10-06T06:45:00.000Z",
    "task": { "id": "t_4", "number": "HR-0004", "title": "Onboarding kit for October joiners", "priority": "medium", "status": "overdue", "dueAt": "2026-10-05T12:30:00.000Z" },
    "requesterName": "Anita Desai" }
]
```

### `POST /extensions`

**Request** `CreateExtensionRequest`
```json
{ "taskId": "t_2", "requestedDueAt": "2026-10-10T12:30:00.000Z", "reason": "Second candidate available only on Friday." }
```
**Response** `ExtensionRequest` (`status:'pending'`, `currentDueAt` = the task's current `dueAt`).

**Errors**
- 422 `fields.reason` "Give a short reason (at least 5 characters)".
- 422 `fields.requestedDueAt` "Pick a date after the current deadline".
- 409 `DUPLICATE` "An extension request is already pending for this task".
- 404.

**Server notes**
- Only one pending request per task.
- Log `extension_requested` with `meta {reason, from, to}`.
- Notify **every user in the task's org who has `extension.approve`**: type `extension`, "Extension requested", link `/admin/extensions`.
- Recommended: only assignees may request.

### `POST /extensions/:id/decision`

**Permission**: `extension.approve`.

**Request** `DecideExtensionRequest`
```json
{ "decision": "approved", "note": "OK, but no further extensions.", "approvedDueAt": "2026-10-09T12:30:00.000Z" }
```
```json
{ "decision": "rejected", "note": "Client deadline is fixed; please prioritise." }
```
**Response** `ExtensionRequest` (with `status`, `decidedBy`, `decidedAt`, `decisionNote`).

**Errors**: 403; 404 "Request not found"; 409 `DUPLICATE` "This request was already decided"; 422 `fields.note` "Explain why the request is rejected" (a note is required for a rejection).

**Server notes**
- **Approval updates the deadline:**
  - `task.dueAt = approvedDueAt ?? requestedDueAt`;
  - log `deadline_changed` "Deadline extended (approved request)" with `meta {from, to, reason: request.reason}`;
  - if the task was overdue, it becomes pending;
  - bump the task version.
- Always log `extension_approved` or `extension_rejected` with `meta.reason = note`.
- **Notify the requester**: type `extension`, "Extension approved/rejected", body "{number} — {note}", link `/app/tasks/{taskId}`.
- Recommended (not in the mock): check that the task belongs to the approver's org, and stop users approving their own requests.

---

## 10. AI (TM-039 – TM-048)

### `POST /ai/transcribe` (multipart)

> **Updated for multilingual voice input.** Full, frozen details: `docs/multilingual-voice/01-CONTRACT.md`. The summary below is additive;
> the original fields keep working.

**Form fields**:

- `audio`: 16 kHz mono 16-bit PCM WAV (`intake.wav`, `audio/wav`). Other containers are accepted best-effort (webm, ogg, mp4/m4a, mp3, flac, aac). Max 120 s and 10 MB;
- `language`: `auto` (default) | `en-IN` | `hi-IN` | `mr-IN` (`en*`/`hi*`/`mr*` are normalised; any other value is a 422, never silently English);
- `client`: `web` | `android` (logging only);
- `durationMs`: informational;
- `transcriptHint`: **legacy**. The browser's own transcript; echoed back only when server speech-to-text is disabled or the user has not consented. New clients must not send it.

**Response** `TranscribeResponse` (additive; there is **no** `confidence` any more because the provider gives none)
```json
{ "transcript": "उद्या morning 10 वाजता client meeting ठेव.", "language": "mr-IN", "detectedLanguage": "mr-IN", "requestedLanguage": "auto",
  "languageUncertain": false, "suggestedLanguage": "hi-IN", "possiblyIncomplete": false,
  "transcriptionProvider": "gemini", "transcriptionModel": "gemini-3.5-transcribe", "processingStatus": "completed", "durationMs": 6400 }
```
`detectedLanguage` is present only when reliably determined; `languageUncertain` / `suggestedLanguage` / `possiblyIncomplete` are advisory flags for the UI.

**Errors**: 403 `SPEECH_CONSENT_REQUIRED` (audio without consent); 422 `VALIDATION_FAILED` (`fields.audio` / `fields.language`: empty, too short/long/large, corrupt, unsupported, no speech); 429 `RATE_LIMITED`
(per-user per-minute) or `SPEECH_QUOTA_EXCEEDED` (monthly cap); 503 `AI_UNAVAILABLE` (disabled, not configured, provider failure): clients fall back to on-device dictation.

**Server notes**
- Gemini's dedicated transcription model (`gemini-3.5-transcribe`, Interactions API), key only on the server; behind the `STT_PROVIDER` flag (default `none`).
- Audio is held in memory only: never written to disk, never stored, never logged; transcripts are never logged.
- Consent is a server-side append-only ledger; usage is counted per user per month (see `docs/multilingual-voice/04-PRIVACY-CONSENT-COST.md`).

### `GET /ai/speech/config` and `PUT /ai/speech/consent`

`GET /ai/speech/config` → `{ enabled, reason, provider?, model?, languages, limits, consent:{ required, version, status, grantedAt?, disclosure:{title, body, bullets} } }`.
`PUT /ai/speech/consent` `{ granted, version }` → the `consent` object (422 if `version` is not the current one). See `docs/multilingual-voice/01-CONTRACT.md` §3–4.

### `POST /ai/extract`

**Request** `ExtractRequest`
```json
{
  "text": "Um, so I need to send the quarterly budget report to finance by Friday, it is urgent. Also follow up with the client about the proposal next Tuesday. Thanks, that's it.",
  "language": "en-IN",
  "timezone": "Asia/Kolkata",
  "referenceTime": "2026-10-07T06:30:00.000Z",
  "source": "voice",
  "multi": true
}
```
**Response** `ExtractResponse`
```json
{
  "extractionId": "ext_77aa88bb99cc",
  "modelVersion": "mock-heuristic-2026.10",
  "promptVersion": "extract-v5",
  "latencyMs": 4,
  "candidates": [
    {
      "candidateId": "cand_1122aabbccdd",
      "sourceText": "Um, so I need to send the quarterly budget report to finance by Friday, it is urgent",
      "actionItem": { "value": "Send the quarterly budget report to finance", "confidence": 0.86 },
      "description": "Um, so I need to send the quarterly budget report to finance by Friday, it is urgent",
      "deadline": { "value": "2026-10-09T12:30:00.000Z", "phrase": "Friday", "confidence": 0.84, "ambiguous": false },
      "category": { "categoryId": "cat_fin", "label": "Finance", "confidence": 0.9 },
      "tags": { "value": ["report", "budget"], "confidence": 0.75 },
      "priority": { "value": "high", "confidence": 0.92 },
      "followUp": { "required": false, "confidence": 0.7 }
    },
    {
      "candidateId": "cand_3344eeff0011",
      "sourceText": "Also follow up with the client about the proposal next Tuesday",
      "actionItem": { "value": "Follow up with the client about the proposal", "confidence": 0.9 },
      "deadline": {
        "value": "2026-10-13T12:30:00.000Z", "phrase": "next Tuesday", "confidence": 0.55, "ambiguous": true,
        "alternatives": [
          { "label": "This coming (Tue Oct 13 2026)", "value": "2026-10-13T12:30:00.000Z" },
          { "label": "The week after (Tue Oct 20 2026)", "value": "2026-10-20T12:30:00.000Z" }
        ]
      },
      "category": { "categoryId": "cat_globex", "label": "Globex Corp", "confidence": 0.6 },
      "tags": { "value": ["client", "proposal", "follow-up"], "confidence": 0.75 },
      "priority": { "value": "medium", "confidence": 0.55 },
      "followUp": { "required": true, "cue": "follow up with the client about the proposal", "note": "Follow up with client about the proposal",
                    "dueAt": "2026-10-08T04:30:00.000Z", "urgency": "medium", "confidence": 0.8 }
    }
  ],
  "discardedText": "Thanks, that's it."
}
```
**Errors**: 422 `fields.text` "Say or type a bit more" (fewer than 3 characters); 503 `AI_UNAVAILABLE`.

**Server notes.** These are the behaviours the real NLP/LLM service must keep. The mock heuristics in `nlp.ts` are the baseline.

1. **Never persists tasks.** It only returns candidates. Store the extraction record: `extractionId`, user, text hash or encrypted text, `modelVersion`, `promptVersion`, `latencyMs` and the candidates. These are used for KPI joins (TM-044).
2. **Multi-task splitting** when `multi:true`, on sentence breaks, `;`, new lines, "and then", "also", "after that", "next task is", "another thing is" and "one more thing". Fragments of 3 characters or fewer are dropped.
3. **Small talk** ("thanks", "that's it", "ok", "bye", "hello") goes to `discardedText` and never becomes a candidate.
4. **Action item.** Strip filler ("um", "so", "please", "remind me to", "I need to", …), the deadline phrase, the follow-up cue and urgency words, then capitalise. Confidence is lower for one-word results.
5. **Deadline** resolution uses `referenceTime` **in `timezone`**:
   - Day-only phrases → **18:00 local**. "eod" / "end of day" → today 18:00. "end of week" / "this week" → Friday 18:00. "end of month" → the last day of the month at 18:00. "morning" → 09:00.
   - **"next {weekday}" is ambiguous**: `confidence 0.55`, `ambiguous:true`, and two `alternatives` (this coming one and the week after).
   - Confidence: explicit date 0.95, with a time 0.86, weekday only 0.84, otherwise 0.74.
   - When nothing is found, return `confidence 0, ambiguous false`.
   - If no deadline was found but a follow-up exists, the deadline is set to **follow-up + 48 h** with confidence 0.35 and no phrase.
6. **Follow-up detection (TM-036).** Cues include "waiting on/for … approval" (urgency high, +2 days), "pending from …", "awaiting …", "follow up with …" (+1 day), "check/confirm with …", "get/hear back from …" (low, +3 days) and "needs approval/sign-off" (high).
   - The follow-up due time is 10:00 local plus the given days.
   - It is **never after the deadline**: if it would be, it moves to halfway between now and the deadline.
   - The tag `follow-up` is added.
7. **Priority.**
   - Keywords: urgent/asap/critical → high 0.92; important/soon → high 0.7; no rush/whenever → low 0.85.
   - Otherwise it comes from the deadline distance: under 30 h → high 0.6; under 5 days → medium 0.55; default medium 0.4.
8. **Category.**
   - A direct mention of a category name or prefix → 0.9.
   - Otherwise a keyword map (HR, FIN, OPS, SALES, PERS) → 0.5 + 0.15 per hit, max 0.85.
   - Only **active** categories visible to the caller are used. `label` may be set without `categoryId` when nothing matches.
9. **Tags** come from a keyword list, with confidence 0.75 when any tag is found and 0.5 otherwise.
10. All confidences are in `0..1`, and the client thresholds are 0.8 / 0.6 (doc 03).

### `POST /ai/feedback`

**Request** `{ extractionId, candidateId, corrections: EditableField[], accepted: boolean }`
```json
{ "extractionId": "ext_77aa88bb99cc", "candidateId": "cand_3344eeff0011", "corrections": ["title", "dueAt"], "accepted": true }
```
**Response** `{ "ok": true }`.

**Server notes.** Persist it for KPI dashboards and the tuning dataset (TM-046/TM-081). `EditableField` values: `title | description | dueAt | categoryId | tags | priority | followUp | assigneeIds`. The call is idempotent per `(extractionId, candidateId)`, and the last write wins. The mock ignores the body.

### Gemini provider (task understanding)

`/ai/extract`, `/ai/polish-task`, `/ai/suggest-assignees`, `/ai/parse-expense` and `/ai/parse-celebration` use **Google Gemini** when the backend has `AI_PROVIDER=gemini` and `GEMINI_API_KEY` set in `backend/.env` (model `GEMINI_MODEL`, default `gemini-3.6-flash`; timeout `GEMINI_TIMEOUT_MS`, default 12000). The key never leaves the server.

- **Call.** `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with header `x-goog-api-key`, a `systemInstruction` with the rules, the user turn (reference time, IANA timezone, today's date in that zone, input language, default currency, the org's active categories `[{id,name,prefix}]`, the allowed expense categories, then the input text) and `generationConfig: { responseMimeType: "application/json", responseSchema, temperature: 0.2 }`. One retry on 429/5xx with backoff; no retry on other 4xx or on timeouts.
- **Rules given to the model.** Imperative titles of at most 80 characters in the user's language; relative dates resolved in the user's timezone (day-only → 18:00 local, "morning" → 09:00); genuinely ambiguous dates ("next Tuesday") marked `ambiguous` with `alternatives`; never invent deadlines; split multiple tasks; ignore small talk; money already spent ("spent 450", "₹1,200", "paid 1.5k") becomes an **expense**, not a task, unless the sentence also has a separate action.
- **Celebrations.** The extract prompt also asks for `celebrations` (a person's birthday / anniversary with a day goes there and never also becomes a task; shopping and party planning stay tasks); `/ai/parse-celebration` has its own prompt. The mapper keeps only `kind ∈ {birthday, anniversary}`, a non-empty `name` (verbatim) and a real month/day, drops a `year` that is not in the past, and removes a task whose `sourceText` equals a celebration's.
- **Validation.** The JSON is validated with zod. Invalid candidates are dropped; `candidateId`s are generated server-side; confidences are clamped to 0..1; offset-less timestamps are read in the user's timezone; `categoryId` is kept only if it is one of the org's active categories; expense amounts must be > 0 and ≤ 10,000,000, `spentOn` is never later than tomorrow, and unknown expense categories become `other`.
- **Fallback.** No key, `AI_PROVIDER` ≠ `gemini`, timeout, network/quota error, blocked prompt or invalid JSON → the built-in heuristic answers and the response says `"provider": "heuristic"`. The failure code (`GEMINI_TIMEOUT`, `GEMINI_QUOTA`, `GEMINI_HTTP_<status>`, `GEMINI_INVALID_JSON`, `GEMINI_SCHEMA`, …) is stored in `ai_intake_runs.error_code`, and `provider` / `model_version` record what actually answered. The client never sees a Gemini error; 503 `AI_UNAVAILABLE` only if the fallback itself fails.
- **Privacy.** With a key configured, task/expense text is sent to Google. Logs carry only lengths, status codes and latency — never the key or the text.
- `GET /health` reports `"ai": { "provider": "gemini" | "heuristic", "model": "gemini-3.6-flash", "keyConfigured": true }` (never the key).

### `POST /ai/extract` — expenses and provider (additions)

`ExtractResponse` also carries `provider`, `expenses: ExpenseCandidate[]` and `celebrations: CelebrationCandidate[]` (both possibly empty; the shape is the `CelebrationCandidate` table under `POST /ai/parse-celebration`). An expense sentence is not also returned as a task, and neither is a birthday / anniversary sentence.
```json
{
  "extractionId": "5b0d5a5e-3c55-4a5e-9b0a-3f1f9f1c2d11",
  "modelVersion": "gemini-3.6-flash",
  "promptVersion": "gemini-extract-v1",
  "latencyMs": 1430,
  "provider": "gemini",
  "candidates": [
    {
      "candidateId": "cand_9c1e0a7b2d44",
      "sourceText": "Also send the invoice to Globex by Friday.",
      "actionItem": { "value": "Send the invoice to Globex", "confidence": 0.93 },
      "deadline": { "value": "2026-10-09T12:30:00.000Z", "phrase": "by Friday", "confidence": 0.9, "ambiguous": false },
      "category": { "categoryId": "4b8f…", "label": "Globex Corp", "confidence": 0.86 },
      "tags": { "value": ["invoice", "client"], "confidence": 0.8 },
      "priority": { "value": "medium", "confidence": 0.6 },
      "followUp": { "required": false, "confidence": 0.8 }
    }
  ],
  "expenses": [
    {
      "candidateId": "exp_51aa0c3e9f12",
      "sourceText": "I spent 450 on a taxi to the client office.",
      "type": "expense",
      "ownership": "organizational",
      "amount": { "value": 450, "confidence": 0.95 },
      "currency": "INR",
      "category": { "value": "travel", "confidence": 0.9 },
      "description": { "value": "Taxi to the client office", "confidence": 0.85 },
      "spentOn": { "value": "2026-10-07", "confidence": 0.8 },
      "paymentMethod": "UPI"
    }
  ]
}
```

### `POST /ai/polish-task`

"Improve with AI" on the structured task form. Nothing is saved.

**Request** `PolishTaskRequest`
```json
{ "title": "urgent!! send the quarterly budget report to finance by friday", "description": "include Q3 numbers",
  "language": "en-IN", "timezone": "Asia/Kolkata", "referenceTime": "2026-10-07T06:30:00.000Z" }
```
**Response** `PolishTaskResponse`
```json
{ "extractionId": "0f7e…", "provider": "gemini", "title": "Send the quarterly budget report to Finance", "description": "Include the Q3 numbers.",
  "categoryId": "4b8f…", "priority": "high", "tags": ["report", "budget"], "dueAt": "2026-10-09T12:30:00.000Z", "dueAtPhrase": "by Friday" }
```
**Errors**: 422 `fields.title` "Type a title first"; 503 `AI_UNAVAILABLE` (only if the fallback fails).

**Server notes.** `categoryId` is returned only when it matches one of the caller's active categories. `dueAt`/`dueAtPhrase` only when a date is actually mentioned; `followUp` `{ note, dueAt, urgency }` only when the text says the user is waiting on someone. The run is stored in `ai_intake_runs` (`extractionId`).

### `POST /ai/suggest-assignees`

"Who is this task for?": only me, only others, or me and others, with the people. Business accounts only (403 otherwise). Nothing is assigned or saved: the client puts the answer into the form.

**Request** `SuggestAssigneesRequest` (1–20 tasks). `sourceText` is what was said or typed when the title is a cleaned-up version of it. `mode` (`others` | `me_and_others`) is sent when the user already chose; the answer then only finds the people.
```json
{ "tasks": [{ "key": "form", "title": "Discuss backend things with the backend team", "sourceText": "Tomorrow we'll connect internally to discuss backend things with backend team" }], "language": "en-IN" }
```
**Response** `SuggestAssigneesResponse`
```json
{ "extractionId": "0f7e…", "provider": "gemini", "poolSize": 6,
  "suggestions": [{ "key": "form", "mode": "me_and_others", "assigneeIds": ["u_me", "u_dev1", "u_dev2"], "group": "Backend", "needsPeople": false, "confidence": 0.9 }] }
```
`assigneeIds` is ready to save (it includes the caller unless `mode` is `others`). `needsPeople` means others are meant but nobody fits: the client asks the user to choose.

**Server notes.** People come only from those under the caller: without `task.assign`, direct reports; with it, the whole reporting line and the posts below the caller's, or the whole organisation when nobody is recorded below them. "Under" means `managerId`, or the person's own `reportsTo` naming the caller. Gemini gets the task text and each person's name, post, role, department and teams under a temporary reference, never ids, emails or phone numbers. Visibility follows from the assignment: a task is seen by its creator, its assignees and holders of `task.view_all`.

### `POST /ai/parse-expense`

Rough-book entry from speech or text. Nothing is saved until the client posts `/expenses`.

**Request** `ParseExpenseRequest`
```json
{ "text": "I had an expense of 450 for a taxi yesterday, paid by UPI", "language": "en-IN", "timezone": "Asia/Kolkata",
  "referenceTime": "2026-10-07T06:30:00.000Z", "source": "voice" }
```
**Response** `ParseExpenseResponse`
```json
{ "extractionId": "a1c2…", "provider": "heuristic",
  "expenses": [ { "candidateId": "exp_2b9e61d0c4aa", "sourceText": "I had an expense of 450 for a taxi yesterday, paid by UPI",
                  "type": "expense", "ownership": "personal", "amount": { "value": 450, "confidence": 0.85 }, "currency": "INR", "category": { "value": "travel", "confidence": 0.8 },
                  "description": { "value": "Taxi", "confidence": 0.65 }, "spentOn": { "value": "2026-10-06", "confidence": 0.92 }, "paymentMethod": "UPI" } ] }
```
**Errors**: 422 `fields.text` "Say or type the expense".

**Server notes.** Amounts understood by both engines: `450`, `₹450`, `Rs. 450`, `INR 450`, `1.5k`, `2,500`, `₹1,20,000`, `2 lakh`, `450 rupees`; `$20` / `20 dollars` → USD. Otherwise the currency is the workspace default (`Organization.currency`, default INR). Dates: today unless "yesterday", a weekday ("on Monday" = the last one) or a date is said; never later than tomorrow. Several expenses in one sentence give several candidates; text without an amount gives none. To link the saved entry back to this run, send `extraction` with `POST /expenses`.

### `ExpenseCandidate` — expense **or income**, personal **or organizational** (in `POST /ai/extract` → `expenses` and in `parse-expense`)

The `expenses` array holds every money entry found in the text. Each one says what it is, so the client can send it to the right Accounts tab (`POST /expenses` or `POST /income`) after the user has verified it.

| Field | Type | Notes |
|---|---|---|
| `candidateId` | string | `exp_<12 hex>` (also for income) |
| `sourceText` | string | the clause it came from |
| `type` | `expense` \| `income` | **new.** `expense` = money spent or paid, `income` = money received ("received 20000 from the client", "salary credited", "got paid 1200", "मुझे 5000 मिले"). Older servers omit it: read a missing `type` as `expense` |
| `ownership` | `personal` \| `organizational` | **new.** Always present. The user's explicit word ("personal", "company expense") wins; then context words (office, client, vendor, staff, GST, invoice → organizational; home, family, groceries, own salary, gym → personal); otherwise the account type decides (`business` → `organizational`, `individual` → `personal`). Older servers omit it: use the same account-type default |
| `amount`, `description`, `spentOn` | `{ value, confidence }` | unchanged. For income, `spentOn` is the day the money was received and `description` the source ("Sharma client") |
| `currency` | ISO 4217 | unchanged |
| `category` | `{ value, confidence }` | valid for the `type`: expense → `travel, food, fuel, office, utilities, client, medical, shopping, other`; income → `salary, business, freelance, investment, refund, gift, other` (the same lists `POST /expenses` and `POST /income` accept) |
| `merchant`, `paymentMethod` | string, optional | for income, `merchant` is the payer |

```json
{ "candidateId": "exp_0fa07fe8dc62", "sourceText": "received 20000 from Sharma client", "type": "income", "ownership": "organizational",
  "amount": { "value": 20000, "confidence": 0.85 }, "currency": "INR", "category": { "value": "business", "confidence": 0.8 },
  "description": { "value": "Sharma client", "confidence": 0.75 }, "spentOn": { "value": "2026-12-04", "confidence": 0.6 }, "merchant": "Sharma" }
```

**What counts as money, and what stays a task.** Money that already moved goes to `expenses`. Something still to do or only expected stays in `candidates`: "I will pay 5000 to the vendor by Friday", "Pay the electricity bill tomorrow", "collect the 20000 from Sharma next week", "payment pending from the client", "कल बिजली का बिल ५०० रुपये भरना है", "kal 500 dena hai". A bare income word needs a clearly marked amount ("Process refund for order 1234" is a task).

**Mixed utterances.** One text can hold several kinds of things. After the usual sentence split the server also cuts at commas, "and", "aur", "और", "आणि" … where a money clause or a birthday / anniversary clause meets its neighbour, so `"paid 450 for the cab, received 20000 from Sharma client, wish Priya on her birthday 14 Feb and submit the GST report by Friday"` returns **2** `expenses` (an expense then an income), **1** `celebrations` (Priya, 14 Feb) and **1** `candidates` (Submit the GST report, due Friday). Lists inside one entry stay whole ("spent 300 on pens, pencils and paper"). This also applies when `multi` is `false`, because money and birthdays are never glued into one task.

**Languages (heuristic and Gemini).** English, Hinglish (Latin letters), Hindi, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi and Urdu, including their digits (०-९, ০-৯, ௦-௯, ۰-۹ …), currency words (रुपये, રૂપિયા, টাকা, ரூபாய், రూపాయలు, ರೂಪಾಯಿ, രൂപ, ਰੁਪਏ, روپے) and "thousand / lakh" words. The heuristic word lists for the languages other than English and Hindi/Marathi are not reviewed by native speakers.

**Inputs the server uses.** `accountType` (from the caller's token) is the ownership default for both engines; it is not a request field. Prompt versions: heuristic `extract-v5` / `expense-v2`, Gemini `gemini-extract-v4` / `gemini-expense-v3`. With Gemini, an invalid or missing `type` becomes `expense`, an invalid or missing `ownership` becomes the account-type default, and a category that does not belong to the `type` becomes `other`.

### `POST /ai/parse-celebration`

Birthdays and anniversaries of people the user knows, typed or spoken in any language ("remind me on 31 dec to give birthday wish to aditya", "आदित्य का वाढदिवस ३१ डिसेंबरला"). Nothing is saved here: the client shows the candidates and the user saves the confirmed ones through the celebrations CRUD.

**Request** `ParseCelebrationRequest` (same envelope as parse-expense; `language` may be `auto`, `timezone` and `referenceTime` default to the user's)
```json
{ "text": "remind me on 31 dec to give birthday wish to aditya", "language": "en-IN", "timezone": "Asia/Kolkata",
  "referenceTime": "2026-10-07T06:30:00.000Z", "source": "voice" }
```
**Response** `ParseCelebrationResponse`
```json
{ "extractionId": "a1c2…", "provider": "heuristic",
  "celebrations": [ { "candidateId": "cel_0459e16c5f57", "sourceText": "remind me on 31 dec to give birthday wish to aditya",
                      "kind": "birthday", "name": "Aditya", "month": 12, "day": 31,
                      "confidence": { "kind": 0.96, "name": 0.9, "date": 0.95 } } ] }
```
**Errors**: 422 `fields.text` "Say or type the birthday or anniversary"; 401; 503 `AI_UNAVAILABLE` (only if the fallback fails).

### `CelebrationCandidate` (in `POST /ai/extract` → `celebrations` and in `parse-celebration`)

| Field | Type | Notes |
|---|---|---|
| `candidateId` | string | `cel_<12 hex>` |
| `sourceText` | string | the sentence it came from |
| `kind` | `birthday` \| `anniversary` | wedding and work anniversaries are both `anniversary` (Marathi "लग्नाचा वाढदिवस" is a wedding anniversary) |
| `name` | string | the person only, in the script the user used, never translated; Latin names are capitalised ("aditya" → "Aditya"); "Mom and Dad" is one entry |
| `month`, `day` | integer | 1–12 and 1–31 (a real calendar day, 29 Feb allowed); a yearly occasion, so no year is needed |
| `year` | integer, optional | only a **past** year that was clearly said (birth year, wedding or joining year, "31-12-1990", "born in 1985"); a current or future year is never returned |
| `note` | string, optional | `wedding anniversary` or `work anniversary` when the user said so in English |
| `confidence` | `{ kind, name, date }`, optional | 0..1 each |

**Rules (both engines).** Dates understood: `31 dec`, `31st of December`, `December 31`, `31/12` and `31-12` (day first; `12/31` is swapped), Indian-language month names and digits, and relative days (`today`, `tomorrow`, `next Monday`, `आज`, `उद्या`, resolved in the user's timezone and reduced to month and day). A sentence needs an occasion word, a person and a day; otherwise it is not a celebration and goes through the task flow as before. **Organising or buying for a birthday is a task, not a stored date**: "buy a cake for the party", "plan Priya's birthday party", "send a birthday gift to Aditya" stay tasks. Occasion words recognised by the built-in engine: English/Hinglish (birthday, b'day, janamdin, anniversary, salgirah…), Hindi, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi and Urdu; Gemini handles any language. Known limits of the built-in engine: Kannada "ನ" and Bengali "র" possessives are only stripped in the common cases; a bare Urdu "سالگرہ" is read as a birthday and a bare Hindi "सालगिरह" as an anniversary; a birthday party sentence is a task.

---

## 10b. Expenses (rough book)

Anyone can log what they spent. Entries belong to the caller's workspace (personal or business). `scope=team` (business only, permission `expense.view_all` — granted to the system Administrator and Manager roles) is a **read-only** view of every member's entries.

### `GET /expenses`

**Query** `ExpenseQuery`: `from`, `to` (YYYY-MM-DD, inclusive), `category` (repeatable or comma-separated), `scope` (`mine` default | `team`), `userId` (repeatable; team scope only), `q` (searches description and merchant).

**Response** `Expense[]`, newest `spentOn` first, then newest `createdAt`; at most 1000.
```json
[ { "id": "9a0e…", "orgId": "c1d2…", "userId": "u_anita", "userName": "Anita Desai", "amount": 450, "currency": "INR", "category": "travel",
    "description": "Taxi to the interview venue", "spentOn": "2026-10-06", "paymentMethod": "UPI", "source": "voice",
    "createdAt": "2026-10-07T06:31:02.000Z" } ]
```
**Errors**: 403 "Business account required" / "Missing permission: expense.view_all" for `scope=team`; 422 for a malformed `from`/`to`.

### `POST /expenses`

**Request** `CreateExpenseRequest`
```json
{ "clientId": "exp-01HF8K…", "amount": 450, "currency": "INR", "category": "travel", "description": "Taxi to the interview venue",
  "spentOn": "2026-10-06", "paymentMethod": "UPI", "source": "voice",
  "extraction": { "extractionId": "a1c2…", "candidateId": "exp_2b9e61d0c4aa", "corrections": ["description"] } }
```
**Response** 201 `Expense` (200 with the same entry when this user already used the `clientId` in this workspace — safe offline retries).

**Validation (422 field errors)**
- `amount` > 0, ≤ 10,000,000, at most 2 decimals — "Enter an amount greater than 0".
- `currency` `^[A-Z]{3}$` (upper-cased); default the workspace currency.
- `category` one of `travel | food | fuel | office | utilities | client | medical | shopping | other`.
- `description` 1–500 characters; `paymentMethod` ≤ 40; `merchant` ≤ 120.
- `spentOn` a valid YYYY-MM-DD, not more than 1 day in the future (user's timezone).
- `taskId` (optional) must be a task the caller can see — "Pick one of your tasks".

**Server notes.** Amounts are `DECIMAL(12,2)` and always returned as JSON numbers. `extraction` links the entry to the AI run and records `ai_feedback` (accepted, corrections).

### `PATCH /expenses/:id`

**Request** `UpdateExpenseRequest` (any subset of `amount`, `currency`, `category`, `description`, `spentOn`, `paymentMethod`, `merchant`, `taskId`; `null` clears the optional ones). **Response** `Expense` (with `updatedAt`).

**Errors**: 404 when the entry is not visible to the caller; **403** for admins/managers with `expense.view_all` on someone else's entry (the team view is read-only); 422 as for create.

### `DELETE /expenses/:id`

Owner only. **Response** `{ "ok": true }`. Same 403/404 rules as `PATCH`.

### `GET /expenses/summary`

Same query parameters as `GET /expenses`. **Response** `ExpenseSummaryResponse`
```json
{ "currency": "INR", "total": 17240, "count": 10,
  "byCategory": [ { "category": "travel", "total": 5110, "count": 3 }, { "category": "client", "total": 4300, "count": 2 } ],
  "byDay": [ { "date": "2026-09-21", "total": 1800 }, { "date": "2026-10-06", "total": 450 } ],
  "byUser": [ { "userId": "u_rahul", "name": "Rahul Verma", "total": 6000, "count": 2 } ],
  "otherCurrencies": [ { "currency": "USD", "total": 20, "count": 1 } ] }
```
**Server notes.** Totals are in the workspace currency (`Organization.currency`). Entries in other currencies are excluded from the totals and reported in `otherCurrencies` (optional server extension, not in the TypeScript contract). `byUser` only for `scope=team`. `byCategory` is sorted by total (desc), `byDay` by date (asc).

---

## 10c. Income (Accounts)

The expenses rough book is the **Accounts** page: it also records money received. Income mirrors §10b exactly, on its own URL prefix, and shares the table (`expenses.entry_type`, migration `007_accounts_income.sql`).

| Expenses (§10b, unchanged) | Income |
|---|---|
| `GET /expenses`, `GET /expenses/summary` | `GET /income`, `GET /income/summary` |
| `POST /expenses` | `POST /income` |
| `PATCH /expenses/:id`, `DELETE /expenses/:id` | `PATCH /income/:id`, `DELETE /income/:id` |

* Same query (`from`, `to`, `category`, `scope=mine|team`, `userId`, `q`), same request/response shapes, same owner-only edit/delete, same `scope=team` rule (business account + `expense.view_all`; the permission covers team income too).
* Every `Expense` object (both prefixes) now has `"type": "expense" | "income"`. `/expenses` only ever returns and touches expenses, `/income` only income: an income id is a 404 under `/expenses` and vice versa.
* **Income categories** (`category`): `salary | business | freelance | investment | refund | gift | other`. Expense categories are unchanged and are rejected for income (422 `fields.category` "Pick a category") and vice versa. Wording: "Describe the income".
* `clientId` idempotency is per prefix. Voice/quick-add (`/ai/...`) still only produces **expenses**.
* **Not migrated yet**: when `expenses.entry_type` does not exist, every `/income*` route answers **503 `FEATURE_UNAVAILABLE`** ("Income tracking is not available on this server yet") and `/expenses*` keeps working unchanged. An older server without these routes answers 404. Clients treat 404/503 on `/income` as "income not available" and must never fall back to `/expenses`.


### Personal or organizational (`ownership`, migration 012)

Every expense and income entry is **personal** or **organizational**. `Expense.ownership` (`"personal" | "organizational"`) is always present in responses; `POST` and `PATCH` (on both `/expenses` and `/income`) accept it optionally (422 `fields.ownership` for another value). When it is not sent, the workspace decides: a business workspace's entries are organizational, an individual workspace's are personal, which is how every row saved before the migration reads, so old data does not change. An individual account may also tag an entry organizational (a label, there is nobody else in the workspace).

- `scope=mine` lists the caller's own entries of both kinds; the optional query `ownership=personal|organizational` narrows it (422 for another value). `…/summary` honours it.
- `scope=team` (business + `expense.view_all`) shows **organizational entries only**: a colleague's personal expense or income is never shown to the team or to admins. (`ownership` is ignored there.)
- Without the migration the column is simply absent: the workspace rule above applies everywhere and `ownership` in a request is ignored.

---

## 11. Dashboards (TM-054 / TM-055 / TM-056)

### `GET /dashboard/personal`

**Response** `PersonalDashboardResponse`:

- `today`: open, not overdue, due by end of today;
- `upcoming`: due within the next 7 days;
- `overdue`;
- `followUps`: every follow-up that isn't done, with `taskTitle`;
- `stats`: `ProductivityStats` for tasks the caller created or is assigned to.

```json
{
  "today": [{ "id": "t_1", "number": "HR-0001", "title": "Finalise Q3 appraisal calendar", "status": "in_progress", "dueAt": "2026-10-07T11:30:00.000Z", "...": "…" }],
  "upcoming": [{ "id": "t_2", "number": "HR-0002", "...": "…" }],
  "overdue": [{ "id": "t_4", "number": "HR-0004", "status": "overdue", "carryForwardCount": 4, "...": "…" }],
  "followUps": [{ "id": "fu_t_2", "taskId": "t_2", "note": "Follow up for approval", "dueAt": "2026-10-07T04:30:00.000Z", "urgency": "high", "status": "pending", "aiGenerated": false, "history": [], "taskTitle": "Schedule interviews for backend candidates" }],
  "stats": { "completed": 1, "pending": 3, "inProgress": 1, "overdue": 1, "onTimeRate": 100,
             "trend": [{ "date": "2026-09-24", "completed": 0, "created": 1 }, { "date": "2026-10-07", "completed": 0, "created": 0 }] }
}
```
**Server notes.** `onTimeRate` = completed tasks that were on time (no `dueAt`, or `completedAt ≤ dueAt`) ÷ all completed, as a percentage. With no completed tasks it is 100. `trend` covers the last 14 days, bucketed by **user-local** date (the mock uses the server's local time).

### `GET /dashboard/admin`

**Permission**: business account and `task.view_all`. **Response** `AdminDashboardResponse`
```json
{
  "totals": { "total": 24, "pending": 10, "inProgress": 4, "completed": 7, "overdue": 3, "escalated": 1 },
  "byCategory": [{ "categoryId": "cat_hr", "name": "Human Resources", "color": "#db2777", "count": 7, "overdue": 1 }],
  "byPriority": [{ "priority": "high", "count": 6 }, { "priority": "medium", "count": 8 }, { "priority": "low", "count": 3 }],
  "workload": [{ "userId": "u_emp2", "name": "Karan Mehta", "open": 4, "overdue": 1, "completed": 4, "onTimeRate": 75 }],
  "alerts": [
    { "taskId": "t_5", "number": "FIN-0001", "title": "Reconcile vendor invoices for September", "kind": "escalated", "detail": "Escalated after exceeding overdue threshold", "assigneeNames": ["Karan Mehta"] },
    { "taskId": "t_4", "number": "HR-0004", "title": "Onboarding kit for October joiners", "kind": "overdue", "detail": "Overdue by 2 day(s)", "assigneeNames": ["Anita Desai"] },
    { "taskId": "t_4", "number": "HR-0004", "title": "Onboarding kit for October joiners", "kind": "aging", "detail": "Carried forward 4 times", "assigneeNames": ["Anita Desai"] }
  ],
  "pendingExtensions": 3,
  "followUps": { "pending": 4, "done": 0, "rescheduled": 0 },
  "carryForward": { "tasks": 4, "aging": 2 }
}
```
**Errors**: 403 "Business account required"; 403 "Missing permission: task.view_all".

**Server notes**
- Scope is all tasks with `orgId = caller.orgId`, after overdue derivation.
- `byPriority` counts open tasks only. `workload` covers active org users.
- **Aging**: open tasks with `carryForwardCount ≥ org.carryForward.agingThreshold` (TM-029).
- `alerts` order: escalated first, then overdue (not escalated), then aging. A task can appear more than once.

---

## 12. Reports (TM-057 – TM-060)

### `GET /reports`

**Permission**: `report.view`. With a business account **and** `task.view_all`, the scope is the whole org; otherwise it is the caller's visible tasks.

**Query** `ReportQuery`
```
GET /reports?from=2026-09-07&to=2026-10-07&categoryId=cat_fin&categoryId=cat_ops&priority=high&groupBy=week
```
| Param | Notes |
|---|---|
| `from`, `to` | Dates or ISO strings. Defaults: the last 30 days. Expanded to start and end of day |
| `categoryId[]`, `assigneeId[]`, `priority[]`, `status[]` | any-of filters |
| `groupBy` | `day` (`dd MMM`) \| `week` (default, `Wk dd MMM`, labelled by the week's **Monday**; weeks run Monday–Sunday) \| `month` (`MMM yyyy`). For ranges of about a year or more (≥ 330 days) day and week labels also carry the year (`dd MMM yyyy`) so two years never merge |

**Response** `ReportResponse`
```json
{
  "summary": { "total": 14, "completed": 6, "completionRate": 43, "avgTurnaroundHours": 196, "overdue": 3, "onTimeRate": 67 },
  "turnaround": [{ "period": "Wk 28 Sep", "avgHours": 212 }, { "period": "Wk 05 Oct", "avgHours": 140 }],
  "overdueTrend": [{ "period": "Wk 05 Oct", "overdue": 2, "completed": 2, "created": 1 }],
  "byEmployee": [{ "userId": "u_emp2", "name": "Karan Mehta", "assigned": 7, "completed": 3, "overdue": 1, "onTimeRate": 67, "avgTurnaroundHours": 180 }],
  "byCategory": [{ "categoryId": "cat_fin", "name": "Finance", "assigned": 5, "completed": 2, "overdue": 1, "completionRate": 40 }],
  "rows": [{ "number": "FIN-0001", "title": "Reconcile vendor invoices for September", "category": "Finance", "assignees": "Karan Mehta",
             "priority": "high", "status": "overdue", "dueAt": "2026-10-06T12:30:00.000Z" }]
}
```
**Errors**: 403 "Missing permission: report.view".

**Server notes**
- **Inclusion**: `createdAt ≤ to`, **and** (not completed, or `completedAt ≥ from`), **and** (`(dueAt ?? createdAt) ≥ from`, or not completed).
- **Turnaround** = `completedAt − createdAt` in hours, minimum 1.
- `overdueTrend.overdue` counts tasks due in the period that are overdue **or** were completed late.
- `byEmployee` and `byCategory` leave out zero rows.
- **Export (PDF/Excel)** is generated client-side from `rows` with jsPDF/SheetJS and gated by `report.export` in the UI. A server-side `GET /reports/export?format=pdf|xlsx` is a v1.1 candidate (TM-059).

---

## 13. Organisation (TM-013 / TM-063)

### `GET /org`

Business account required. **Response** `Organization` (see the login example). **Errors**: 403 "Business account required".

### `PATCH /org`

**Permission**: `branding.manage` when the body contains `branding` or `whitelist`; otherwise `org.manage`.

**Request** `UpdateOrganizationRequest`
```json
{ "branding": { "appName": "Acme Tasks", "primaryColor": "#0f766e", "logoDataUrl": "data:image/png;base64,iVBORw0KGgo…" },
  "whitelist": [{ "id": "wl_3", "name": "Slack", "identifier": "com.slack", "enabled": true }] }
```
```json
{ "name": "Acme Industries Pvt Ltd", "industry": "Manufacturing", "timezone": "Asia/Kolkata",
  "carryForward": { "enabled": true, "period": "daily", "agingThreshold": 3 } }
```
**Response** `Organization`.

**Errors**: 403; 422 `fields.name`; 422 `fields["branding.primaryColor"]` "Use a hex colour like #4f46e5".

**Server notes**
- `branding` is **merged** (partial). `whitelist` **replaces** the list.
- `primaryColor` must match `^#[0-9a-f]{6}$`.
- A body that mixes branding and org fields needs **only** `branding.manage` in the mock. The backend should require **both** permissions in that case.
- Recommended: store the logo in object storage and return a URL. Keep the `logoDataUrl` name for v1 compatibility, and limit it to 512 KB.
- The client re-applies branding immediately (`authStore.setOrganization`).
- `currency` (ISO 4217, 3 letters, upper-cased; needs `org.manage`) is the default for expenses (§10b). `Organization.currency` defaults to `INR`.

---

## 14. Categories (TM-015 / TM-016)

### `GET /categories`

**Response** `Category[]`: the org's categories, or the individual's own. Inactive ones are included.
```json
[{ "id": "cat_hr", "orgId": "org_acme", "name": "Human Resources", "type": "department", "prefix": "HR", "nextSequence": 6, "color": "#db2777", "active": true }]
```

### `POST /categories`

**Permission**: `category.manage` for business accounts; individuals need nothing.

**Request** `UpsertCategoryRequest`
```json
{ "name": "Legal", "type": "department", "prefix": "LEG", "color": "#0f766e", "active": true, "nextSequence": 1 }
```
**Response** `Category`.

**Errors**: 422 `fields.name`; 422 `fields.prefix` "Prefix must be 2–5 letters"; 409 `DUPLICATE` `fields.prefix` "Already used".

**Server notes.** `prefix` is trimmed and upper-cased, and must match `^[A-Z]{2,5}$`. It must be unique **within the org** (or within the individual's categories).

### `PATCH /categories/:id`

**Request** `Partial<UpsertCategoryRequest>`, e.g. `{ "active": false }` or `{ "nextSequence": 100 }`. **Response** `Category`. **Errors**: as for POST, plus 404.

**Server notes.** The partial body is merged over the existing category and then fully re-validated. `nextSequence` resets the counter, and the backend must refuse values that would produce an existing number. Existing task numbers are never renumbered.

### `DELETE /categories/:id`

**Response** `{ "ok": true }`. **Errors**: 403; 409 `DUPLICATE` "Category has tasks. Deactivate it instead."

**Server notes.** Recommended: scope the delete to the caller's org. The mock only checks the id.

---

## 15. Employees (TM-014)

### `GET /employees`

**Permission**: business account and `employee.manage`. **Response** `User[]` (all org users, including inactive).

### `POST /employees`

**Request** `InviteEmployeeRequest`
```json
{ "name": "Rohit Nair", "email": "rohit@acme.test", "phone": "+91 98200 33333", "roleId": "role_employee", "departmentId": "cat_ops", "managerId": "u_mgr" }
```
**Response** `User`
```json
{ "id": "u_4d3c2b1a0f9e", "name": "Rohit Nair", "email": "rohit@acme.test", "accountType": "business", "role": "employee", "roleId": "role_employee",
  "permissions": ["task.create"], "orgId": "org_acme", "departmentId": "cat_ops", "managerId": "u_mgr", "active": true, "onboarded": true,
  "language": "en-IN", "timezone": "Asia/Kolkata", "avatarColor": "#2563eb",
  "notificationPrefs": { "push": true, "email": true, "sms": false, "dailyDigest": true }, "createdAt": "2026-10-07T12:15:00.000Z" }
```
**Errors**
- 422: `name`, `email`, `roleId` "Pick a role"; `fields.roleId` "Unknown role".
- 409 `DUPLICATE` `fields.email` "Already exists".

**Server notes**
- `role` = the role's `baseRole`; `permissions` = the role's permissions.
- `onboarded:true`, so invited users skip onboarding.
- The real API emails an invite link to set a password. The mock instead sets `Demo@1234`.

### `PATCH /employees/:id`

**Request** `UpdateEmployeeRequest` `{ "roleId": "role_hr_lead", "active": false, "managerId": null }`. **Response** `User`.

**Errors**: 404 "Employee not found"; 422 "You cannot deactivate yourself"; 422 "Unknown role".

**Server notes**
- Changing `roleId` copies the role's `baseRole` and `permissions` onto the user.
- `null` clears `departmentId` / `managerId`.
- Deactivation (`active:false`) blocks login (403) **and invalidates existing sessions**. In the mock, every authenticated call from an inactive user returns 401.

---

## 16. Roles (TM-011)

### `GET /roles`

Business account. **Response** `RoleDef[]`
```json
[
  { "id": "role_manager", "orgId": "org_acme", "name": "Manager", "baseRole": "manager", "system": true, "description": "Assigns work and approves extensions",
    "permissions": ["task.create","task.assign","task.bulk","task.view_all","extension.approve","report.view","report.export"] },
  { "id": "role_hr_lead", "orgId": "org_acme", "name": "HR Lead", "baseRole": "employee", "system": false, "description": "Custom role example",
    "permissions": ["task.create","task.assign","report.view"] }
]
```

### `POST /roles`

**Permission**: `role.manage`. **Request** `UpsertRoleRequest`
```json
{ "name": "Finance Reviewer", "description": "Views all tasks and reports", "baseRole": "employee", "permissions": ["task.create", "task.view_all", "report.view", "report.export"] }
```
**Response** `RoleDef` (`system:false`). **Errors**: 422 `fields.name`; 422 `fields.permissions` "Grant at least one permission".

### `PATCH /roles/:id`

**Permission**: `role.manage`. **Request** `Partial<UpsertRoleRequest>`. **Response** `RoleDef`.

**Errors**: 404; 422 "The Administrator role cannot be edited".

**Server notes**
- **Dynamic RBAC propagation**: every user with this `roleId` gets the new `permissions` and `role = baseRole` immediately.
- The backend must whitelist fields (`name`, `description`, `baseRole`, `permissions`). The mock merges the whole body, so `system` or `orgId` could be overwritten.
- Validate that every permission is in `PERMISSIONS`.

### `DELETE /roles/:id`

**Permission**: `role.manage`. **Response** `{ "ok": true }`.

**Errors**: 422 "System roles cannot be deleted"; 409 `DUPLICATE` "Reassign members before deleting this role".

**Server notes.** Recommended: scope to the caller's org.

---

## 17. Teams (TM-020)

| Method & path | Permission | Request | Response | Errors |
|---|---|---|---|---|
| `GET /teams` | business account | none | `Team[]` | 403 |
| `POST /teams` | `employee.manage` | `UpsertTeamRequest` `{ "name": "People Ops", "memberIds": ["u_emp1","u_emp3"] }` | `Team` `{ "id": "team_people", "orgId": "org_acme", "name": "People Ops", "memberIds": ["u_emp1","u_emp3"] }` | 403, 422 `fields.name` |
| `PATCH /teams/:id` | `employee.manage` | `Partial<UpsertTeamRequest>` | `Team` | 403, 404 |
| `DELETE /teams/:id` | `employee.manage` | none | `{ "ok": true }` | 403 |

**Server notes.** Members must be users of the same org (the mock doesn't check). `memberIds` is replaced whole. Assigning to a team (`teamId`) doesn't expand to members automatically in v1: clients send `assigneeIds` explicitly.

---

## 17a. Organisation hierarchy & join link

Posts ("designations", e.g. CEO → Head of HR → HR Manager → HR Executive) form a tree per organisation. They are **separate from access roles (RBAC)**: each post may map to an access role (`accessRoleId`), which is applied only when an admin approves or edits a member. A company shares one **join link** (`{webOrigin}/join/{token}`) offline; employees open it, register and pick their post, or add a missing one.

### Security model

- **Approval (default on).** With `requiresApproval: true`, joiners become *pending* members: membership `is_active=0`, `approval_status='PENDING'`, no access. An admin with `employee.manage` approves the request and confirms the access role. The role comes from the request, else the post's mapped role, else the link's default.
- **Approval off.** Joiners are admitted immediately, but **always with the link's `defaultAccessRoleId`**, never with the mapped role of the post they picked. Picking "CEO" never grants admin. The default role may not include `employee.manage`, `role.manage` or `org.manage`.
- **Posts added while joining** are created as `pending_review` and are not listed on the join page, so junk doesn't spread. A new name that matches an existing post (case- and whitespace-insensitive, any status) reuses that post. New posts are allowed only when `allowNewDesignations` is true. Names are trimmed, whitespace is collapsed, and the maximum is 80 characters.
- **Token.** The token is 24 random bytes (base64url). It is stored encrypted, so admins can view the link again, plus a SHA-256 hash for lookup. Regenerating revokes the old link at once. Unknown, revoked and disabled tokens all return 404 `This join link is invalid or has been disabled`.
- **Unverified joiners.** New accounts stay `INACTIVE` until the email OTP is verified. Admins see the request and are notified only after verification.

### `GET /join/:token` (public)

**Response** `JoinInfoResponse`: only **active** posts, in tree order (siblings by `sortOrder`, then name) with `level` (0 = top). `departments` are the org's active `department` categories.
```json
{ "organization": { "name": "Acme Industries", "appName": "Acme Tasks", "primaryColor": "#4f46e5" },
  "designations": [
    { "id": "d_md", "name": "Managing Director", "level": 0 },
    { "id": "d_opsmgr", "name": "Operations Manager", "parentId": "d_md", "level": 1 },
    { "id": "d_hrexec", "name": "HR Executive", "parentId": "d_opsmgr", "level": 2 } ],
  "departments": [ { "id": "cat_hr", "name": "Human Resources" } ],
  "requiresApproval": true, "allowNewDesignations": true }
```
**Errors**: 404 `NOT_FOUND` "This join link is invalid or has been disabled".

### `POST /join/:token` (public, or with `Authorization` to join as the signed-in user)

**Request** `JoinRequest`. Send exactly one of `designationId` (an active post) or `newDesignation`.
```json
{ "name": "Rohit Kulkarni", "email": "rohit@acme.test", "phone": "+91 98200 22222", "password": "Demo@1234",
  "newDesignation": { "name": "Procurement Executive", "parentId": "d_opsmgr" }, "departmentId": "cat_ops" }
```
**Response** `JoinResponse`:
- **New email** (or an unverified sign-up retried): creates an `INACTIVE` account and membership and returns an OTP challenge (`VERIFY_EMAIL`). Then call `POST /auth/otp/verify`.
  `{ "kind": "otp", "challengeId": "…", "channel": "email", "destinationMasked": "ro•••@acme.test", "expiresAt": "…", "devCode": "123456" }`
- **Existing verified email**: the password must match. Returns `JoinResult` directly.
- **Signed-in caller** (valid bearer token): name, email and password are ignored. Returns `JoinResult`.
- `JoinResult` is `{ "kind": "pending", "organizationName": "Acme Industries" }` when approval is on, or `{ "kind": "session", "session": AuthSession }` (scoped to the org) when approval is off.

**Errors**
- 404: invalid or disabled link.
- 422 `fields.designationId` "Pick your post or add a new one" / "Pick a post from the list"; `fields["newDesignation.name"]` (empty, more than 80 characters, or new posts not allowed); `fields["newDesignation.parentId"]`; `fields.departmentId`; `fields.name` / `email` / `password` (password rules as for register).
- 401 `fields.password` "Incorrect password for this account".
- 409 "You are already a member of {org}" / "Your request to join {org} is already waiting for approval".

**Server notes**
- Increments the link's `uses`.
- The membership's access role is the link default (for pending members too, so the data stays consistent).
- Admins with `employee.manage` get an in-app notification: "New join request" — "{name} wants to join as {post}", link `/admin/hierarchy?tab=requests`. When auto-admitted, they get "New member joined" with `tab=joined`.
- A previously **rejected** member can request again.

### Changes to auth

- `POST /auth/otp/verify` (`VERIFY_EMAIL`) for an account created through a join link: sets `onboarded`, the default org, and notifies admins. It then returns `{ "kind": "pending", "organizationName": "Acme Industries" }`, or, when auto-admitted, activates the membership and returns `{ "kind": "session", "session": … }` in that org.
- `POST /auth/login` for a user without an active workspace returns 403 with one of:
  - "Your request to join {org} is waiting for approval by your administrator."
  - "Your request to join {org} was declined. Contact your administrator."
  - "This account has been deactivated. Contact your administrator."

### Posts (`/designations`)

| Method & path | Permission | Request | Response | Errors |
|---|---|---|---|---|
| `GET /designations` | any business member | none | `Designation[]` (tree order, all statuses) | 403 |
| `POST /designations` | `role.manage` or `employee.manage` | `UpsertDesignationRequest` | `Designation` (status `active`) | 409 `fields.name` "A post with this name already exists"; 422 `parentId` / `accessRoleId` |
| `PATCH /designations/:id` | same | `UpdateDesignationRequest` (`status: "active"` approves a joiner-added post) | `Designation` | 404; 409 `fields.name`; 422 `fields.parentId` "A post cannot report to itself or one of its own sub-posts" |
| `DELETE /designations/:id` | same | none | `{ "ok": true }` | 404; 409 "N people hold this post. Merge it into another post instead." |
| `POST /designations/:id/merge` | same | `MergeDesignationRequest` `{ "targetId": "d_buyer" }` | target `Designation` | 404; 422 `fields.targetId` (same post or unknown) |

```json
// POST /designations
{ "name": "Head of HR", "parentId": "d_md", "accessRoleId": "role_manager", "sortOrder": 1 }
// → Designation
{ "id": "d_headhr", "orgId": "org_acme", "name": "Head of HR", "parentId": "d_md", "level": 1, "accessRoleId": "role_manager",
  "status": "active", "createdBy": "u_admin", "memberCount": 0, "sortOrder": 1 }
```
**Server notes**
- `memberCount` counts active, approved members.
- Names are unique per org (case- and whitespace-insensitive).
- `null` `parentId` makes a top-level post. `null` `accessRoleId` removes the mapping (approval then falls back to the link default).
- Deleting a post moves its sub-posts up to its parent.
- Merging moves members and sub-posts to the target and deletes the source. If the target sits below the source, it first takes the source's place.

### Join link settings (`/org/invite`)

| Method & path | Permission | Request | Response |
|---|---|---|---|
| `GET /org/invite` | `employee.manage` | none | `OrgInvite` (created on first use for older orgs) |
| `PATCH /org/invite` | `employee.manage` | `UpdateInviteRequest` | `OrgInvite` |
| `POST /org/invite/regenerate` | `employee.manage` | none | `OrgInvite` with a new token and `uses: 0`. The old link returns 404 immediately. |

```json
{ "token": "Hdrbjx1vHm3aeqLPZ9AU67PUsYCBnbcl", "enabled": true, "requiresApproval": true, "allowNewDesignations": true,
  "defaultAccessRoleId": "role_employee", "uses": 1, "createdAt": "2026-10-12T10:00:00.000Z", "createdBy": "u_admin" }
```
**Errors**: 422 `fields.defaultAccessRoleId` "Unknown role" / "Default access for joiners cannot include admin permissions".

### Join requests

| Method & path | Permission | Request | Response |
|---|---|---|---|
| `GET /join-requests` | `employee.manage` | none | `JoinRequestItem[]`: pending, email-verified requests, newest first |
| `POST /join-requests/:userId/decision` | `employee.manage` | `DecideJoinRequest` | `User` (`membershipStatus` `active` or `rejected`) |

```json
// GET /join-requests
[ { "userId": "u_rohit", "name": "Rohit Kulkarni", "email": "rohit@acme.test", "phone": "+91 98200 22222",
    "designationId": "d_proc", "designationName": "Procurement Executive", "designationPending": true,
    "departmentId": "cat_ops", "requestedAt": "2026-10-12T11:12:55.000Z" } ]
// POST /join-requests/u_rohit/decision
{ "decision": "approve", "accessRoleId": "role_employee", "designationId": "d_proc", "managerId": "u_mgr", "departmentId": "cat_ops", "note": "Welcome!" }
```
**Errors**: 404 "Join request not found"; 409 "This request has already been decided"; 422 `accessRoleId` / `designationId` / `managerId` / `departmentId`.

**Server notes**
- **Approve** activates the membership with role = `accessRoleId` ?? the post's mapped role ?? the link default. It applies the optional post, manager and department, and sets the user's default org.
- A `pending_review` post stays pending: the admin approves the post separately with `PATCH /designations/:id { "status": "active" }`, or merges it.
- **Reject** sets the membership to `REJECTED` (inactive).
- In both cases the user gets an in-app notification, and `decided_by` / `decided_at` are recorded.

### Changes to users and employees

- `User` now has `designationId`, `designationName` and `membershipStatus` (`active` | `pending` | `rejected` | `deactivated`) for business accounts, including `GET /me`.
- `GET /employees` also lists pending and rejected join requests; the client filters them. `GET /directory`, reports and workload exclude them.
- `POST /employees` and `PATCH /employees/:id` accept `designationId` (must be a post in the org; `null` clears it). `PATCH … { "active": true }` on a pending or rejected member admits them.

---

## 17b. Birthdays & work anniversaries

Dates live on the profile: `User.dateOfBirth` (YYYY-MM-DD, `users.date_of_birth`) and `User.joinedOn` (date of joining this organisation, `organization_memberships.joined_on`).

- `PATCH /me { "dateOfBirth": "1994-10-16" | null }` — must be in the past and give an age of 14–100 (422 `fields.dateOfBirth`).
- `POST /employees` and `PATCH /employees/:id` accept `dateOfBirth` and `joinedOn` (`null` clears; `joinedOn` cannot be in the future). A new employee without `joinedOn` gets today (org timezone).
- `POST /join/:token` accepts optional `dateOfBirth` and `joinedOn`. When an admin approves the request (or the link admits directly) and `joinedOn` is empty, it is set to today.
- The full `dateOfBirth` appears only in the user's own `User` (`/me`, sessions) and on `employee.manage` screens (`/employees`). `GET /directory` never includes it.

### `GET /people/celebrations?days=30`

**Permission**: business account and `employee.manage` **or** `task.view_all` (Administrator, Manager). Employees get 403.

**Query**: `days` 1–366 (default 30; anything else → 422 `fields.days`).

**Response** `CelebrationsResponse`
```json
{
  "birthdays": [
    { "userId": "u_anita", "name": "Anita Desai", "avatarColor": "#db2777", "designationName": "HR Executive", "departmentName": "Human Resources",
      "date": "2026-10-16", "daysAway": 0 },
    { "userId": "u_rahul", "name": "Rahul Verma", "avatarColor": "#0891b2", "designationName": "Operations Manager", "departmentName": "Operations",
      "date": "2026-10-21", "daysAway": 5 }
  ],
  "anniversaries": [
    { "userId": "u_karan", "name": "Karan Mehta", "avatarColor": "#059669", "designationName": "Finance Executive", "departmentName": "Finance",
      "date": "2026-10-19", "daysAway": 3, "years": 3 }
  ],
  "missing": { "dateOfBirth": 0, "joinedOn": 1 }
}
```
**Server notes**
- Active, approved members only (pending/rejected join requests and deactivated members are left out).
- `date` is the **next occurrence** (today counts, `daysAway` 0), computed in the **organisation's timezone**. The birth year is never exposed. 29 February birthdays fall on 28 February in non-leap years.
- Anniversaries only when `years` ≥ 1 (completed years on that date).
- Both lists are sorted by `daysAway`, then name. `missing` counts active members without a date of birth / joining date.
- **Daily job `celebrations`** (worker, 08:00 `DEFAULT_TIMEZONE`; or `npm run job -- celebrations`): today's birthdays and anniversaries become in-app notifications for members with `employee.manage` or `task.view_all` (not the person celebrated), e.g. "🎂 Today is Anita Desai's birthday" and "🎉 Karan Mehta completes 3 years at Acme Industries today", with link `/admin/celebrations`. Deduplicated per recipient, person and date through `notification_deliveries` (`template_code = 'celebration'`, channel PUSH).

### My birthdays & anniversaries: `/me/celebrations`

Dates of people **the user knows** (friends, family, clients), typed or captured by the AI voice assistant. Private to the caller; available to **every** account type (individual, employee, manager, administrator). Separate from the team list above, which is derived from employee profiles. Table `personal_celebrations` (migration 011). When the migration is not applied, `GET` answers `{ "items": [] }` and writes answer `503 FEATURE_UNAVAILABLE`.

`CelebrationEntry`
```json
{ "id": "…", "kind": "birthday", "name": "Aditya", "month": 12, "day": 31, "date": "2026-12-31", "daysAway": 27,
  "source": "ai", "createdAt": "2026-12-04T07:48:36.000Z", "year": 1994, "years": 33, "note": "Wedding" }
```
`kind` is `birthday` or `anniversary`. `date` is the next occurrence (today counts, `daysAway` 0) in the user's timezone; 29 February falls on 28 February in non-leap years. `year` is optional; `years` (the age or number of years reached on `date`) is present only when a `year` was given and is at least 1. `source` is `manual` or `ai`.

- `GET /me/celebrations` → `{ "items": CelebrationEntry[] }`, sorted by `daysAway`, then name.
- `POST /me/celebrations` `{ kind, name, month, day, year?, note?, source? }` → `201 CelebrationEntry`. `name` 1–200 characters in any script (kept verbatim); `month` 1–12; `day` must exist in that month (29 Feb allowed); `year` 1900–next year; `note` ≤ 300. Saving the same kind, name (case-insensitive), month and day again returns the existing entry with `200` (a voice retry or double tap never duplicates). At most 500 entries (409 `LIMIT_REACHED`). Errors are 422 `fields.kind|name|month|day|year|note`.
- `PATCH /me/celebrations/:id` any of `kind, name, month, day, year (null clears), note (null clears)`; the day is re-checked against the resulting month and year. 404 for another user's entry.
- `DELETE /me/celebrations/:id` → `{ "ok": true }`.
- **Daily job `personal-celebrations`** (worker, 08:00; or `npm run job -- personal-celebrations`): an entry whose date is today in its owner's timezone becomes an in-app notification (link `/app/celebrations`) and a queued push for the owner, once per entry and date.

---

## 18. Notification rules (TM-034 / TM-061)

### `GET /notification-rules`

Business account. **Response** `NotificationRule[]`
```json
[
  { "id": "r2", "orgId": "org_acme", "event": "deadline_approaching", "channels": ["push","email"], "leadMinutes": 240, "enabled": true },
  { "id": "r4", "orgId": "org_acme", "event": "task_overdue", "channels": ["push","email","sms"], "leadMinutes": 0, "escalateAfterHours": 24, "escalateTo": "manager", "enabled": true }
]
```

### `PUT /notification-rules/:id`

**Permission**: `notification_rules.manage`. **Request** `UpsertNotificationRuleRequest` (`NotificationRule` without `id` and `orgId`)
```json
{ "event": "task_overdue", "channels": ["push","email"], "leadMinutes": 0, "escalateAfterHours": 48, "escalateTo": "admin", "enabled": true }
```
**Response** `NotificationRule`. **Errors**: 404 "Rule not found"; 422 `fields.channels` "Pick at least one channel" (when enabled).

**Server notes.** Only these five events exist: `task_assigned`, `task_updated`, `deadline_approaching`, `follow_up_due`, `task_overdue`. There is one rule per event per org, and there are no create or delete endpoints in v1. The backend's automation layer uses the rules:

- **Reminder engine (TM-030):** `leadMinutes` before `dueAt` / follow-up `dueAt`.
- **Escalation engine (TM-061):** when a task stays overdue past `escalateAfterHours`, set `escalated=true` and log `escalated` with `actorId:'system'`. Notify the assignees' manager (`managerId`) or the org admins (`escalateTo`), and raise a `task_overdue` notification.
- **Carry-forward engine (TM-028):** using `org.carryForward`, at each period end increment `carryForwardCount` on open tasks and log `carried_forward` "Carried forward ({n})".
- **Channels:** push (Firebase), email and SMS, honouring each user's `notificationPrefs`.

None of these jobs run in the mock. Their *results* are present in the seed data.

---

## 19. Notifications

| Method & path | Request | Response | Notes |
|---|---|---|---|
| `GET /notifications` | none | `AppNotification[]`, newest first | The caller's own notifications |
| `POST /notifications/:id/read` | none | `{ "ok": true }` | Unknown or foreign ids are silently ignored (no 404) |
| `POST /notifications/read-all` | none | `{ "ok": true }` | |

```json
[
  { "id": "n1", "userId": "u_emp1", "title": "New task assigned", "body": "HR-0002 Schedule interviews for backend candidates",
    "type": "task_assigned", "read": false, "at": "2026-10-07T06:45:00.000Z", "link": "/app/tasks/t_2" },
  { "id": "n2", "userId": "u_emp1", "title": "Deadline approaching", "body": "HR-0001 is due today at 5 PM",
    "type": "deadline_approaching", "read": false, "at": "2026-10-07T04:45:00.000Z", "link": "/app/tasks/t_1" }
]
```
`type` is a `NotificationEvent`, `extension` or `system`. `link` is an **app-relative path** (see doc 01 §8). Pagination and push delivery receipts are planned for v1.1.

---

## 20. Support (TM-079)

### `POST /support/tickets` (public)

**Request**
```json
{ "name": "Arjun Patil", "email": "individual@demo.test", "subject": "Voice capture not working on Firefox", "message": "The mic button does nothing when I click it on Firefox 131." }
```
**Response** `{ "id": "tkt_5a4b3c2d1e0f", "reference": "SUP-2D1E0F" }`

**Errors**: 422 `name`, `email`, `subject`, `message` ("Tell us a bit more (10+ characters)").

**Server notes.** `reference` = `SUP-` plus the last 6 characters of the id, upper-cased. Rate-limit unauthenticated calls (429).

---

## 21. Frontend service layer (`web/src/api/services.ts`)

Components and stores call these objects. They never call `http` directly. Task **mutations** must go through `taskCommands` (`store/taskStore.ts`) to get offline support.

| Service.method | HTTP | Path | Request type | Response type |
|---|---|---|---|---|
| `authApi.login` | POST | `/auth/login` | `LoginRequest` | `AuthSession` |
| `authApi.register` | POST | `/auth/register` | `RegisterRequest` | `OtpChallenge` |
| `authApi.verifyOtp` | POST | `/auth/otp/verify` | `VerifyOtpRequest` | `VerifyOtpResponse` |
| `authApi.resendOtp` | POST | `/auth/otp/resend` | `{challengeId}` | `OtpChallenge` |
| `authApi.forgotPassword` | POST | `/auth/password/forgot` | `ForgotPasswordRequest` | `OtpChallenge` |
| `authApi.resetPassword` | POST | `/auth/password/reset` | `ResetPasswordRequest` | `{ok}` |
| `authApi.logout` | POST | `/auth/logout` | none | `{ok}` |
| `authApi.me` | GET | `/me` | none | `{user, organization?}` |
| `authApi.updateProfile` | PATCH | `/me` | `UpdateProfileRequest` | `User` |
| `authApi.onboard` | POST | `/me/onboarding` | `OnboardingRequest` | `{user, organization?}` |
| `authApi.directory` | GET | `/directory` | none | `DirectoryEntry[]` |
| `taskApi.list` | GET | `/tasks` | `TaskQuery` | `Page<Task>` |
| `taskApi.get` | GET | `/tasks/:id` | none | `TaskDetailResponse` |
| `taskApi.create` | POST | `/tasks` | `CreateTaskRequest` | `Task` |
| `taskApi.update` | PATCH | `/tasks/:id` | `UpdateTaskRequest` | `Task` |
| `taskApi.remove` | DELETE | `/tasks/:id` | none | `{ok}` |
| `taskApi.snooze` | POST | `/tasks/:id/snooze` | `SnoozeTaskRequest` | `Task` |
| `taskApi.complete` | POST | `/tasks/:id/complete` | `CompleteTaskRequest` | `Task` |
| `taskApi.assign` | POST | `/tasks/:id/assign` | `AssignTaskRequest` | `Task` |
| `taskApi.comment` | POST | `/tasks/:id/comments` | `{message}` | `{ok}` |
| `taskApi.attach` | POST | `/tasks/:id/attachments` | `{attachmentIds}` | `Task` |
| `taskApi.setFollowUp` | PUT | `/tasks/:id/follow-up` | `{note, dueAt, urgency?}` | `Task` |
| `taskApi.updateFollowUp` | PATCH | `/tasks/:id/follow-up` | `UpdateFollowUpRequest` | `Task` |
| `taskApi.followUps` | GET | `/follow-ups` | `{status?, scope?}` | `FollowUpWithTask[]` |
| `taskApi.bulk` | POST | `/tasks/bulk` | `BulkCreateRequest` | `BulkCreateResponse` |
| `uploadApi.upload` | POST (multipart) | `/uploads` | `file` | `UploadResponse` |
| `extensionApi.list` | GET | `/extensions` | `{status?, mine?}` | `ExtensionWithTask[]` |
| `extensionApi.create` | POST | `/extensions` | `CreateExtensionRequest` | `ExtensionRequest` |
| `extensionApi.decide` | POST | `/extensions/:id/decision` | `DecideExtensionRequest` | `ExtensionRequest` |
| `aiApi.transcribe` | POST (multipart) | `/ai/transcribe` | `audio, language, durationMs, transcriptHint?` | `TranscribeResponse` |
| `aiApi.extract` | POST | `/ai/extract` | `ExtractRequest` | `ExtractResponse` |
| `aiApi.suggestAssignees` | POST | `/ai/suggest-assignees` | `SuggestAssigneesRequest` | `SuggestAssigneesResponse` |
| `aiApi.feedback` | POST | `/ai/feedback` | `{extractionId, candidateId, corrections, accepted}` | `{ok}` |
| `dashboardApi.personal` | GET | `/dashboard/personal` | none | `PersonalDashboardResponse` |
| `dashboardApi.admin` | GET | `/dashboard/admin` | none | `AdminDashboardResponse` |
| `reportApi.run` | GET | `/reports` | `ReportQuery` | `ReportResponse` |
| `orgApi.get` / `update` | GET / PATCH | `/org` | none / `UpdateOrganizationRequest` | `Organization` |
| `orgApi.categories` / `createCategory` / `updateCategory` / `deleteCategory` | GET / POST / PATCH / DELETE | `/categories[/:id]` | `UpsertCategoryRequest` | `Category[]` / `Category` / `{ok}` |
| `orgApi.employees` / `inviteEmployee` / `updateEmployee` | GET / POST / PATCH | `/employees[/:id]` | `InviteEmployeeRequest` / `UpdateEmployeeRequest` | `User[]` / `User` |
| `orgApi.roles` / `createRole` / `updateRole` / `deleteRole` | GET / POST / PATCH / DELETE | `/roles[/:id]` | `UpsertRoleRequest` | `RoleDef[]` / `RoleDef` / `{ok}` |
| `orgApi.teams` / `createTeam` / `updateTeam` / `deleteTeam` | GET / POST / PATCH / DELETE | `/teams[/:id]` | `UpsertTeamRequest` | `Team[]` / `Team` / `{ok}` |
| `orgApi.rules` / `updateRule` | GET / PUT | `/notification-rules[/:id]` | `UpsertNotificationRuleRequest` | `NotificationRule[]` / `NotificationRule` |
| `notificationApi.list` / `read` / `readAll` | GET / POST / POST | `/notifications`, `/notifications/:id/read`, `/notifications/read-all` | none | `AppNotification[]` / `{ok}` |
| `supportApi.createTicket` | POST | `/support/tickets` | `{name, email, subject, message}` | `{id, reference}` |

Offline-capable wrappers (`taskCommands`): `create`, `update`, `setStatus`, `complete`, `snooze`, `remove`, `requestExtension` → outbox op kinds `task.create | task.update | task.complete | task.snooze | task.delete | extension.create`.

## 22. Switching from the mock to a real backend

1. Copy `web/.env.example` to `web/.env` and set `VITE_API_BASE_URL=https://<host>/api/v1` with no trailing slash. With a non-empty value, `env.useMock` becomes `false`, and the mock module is never loaded (it is dynamically imported).
2. The backend must:
   - allow **CORS** for the web origin, with the `Authorization` and `Content-Type` headers and the PATCH, PUT and DELETE methods;
   - return JSON errors in the §1.2 envelope (otherwise the client shows "Request failed (status)" with code `INTERNAL`);
   - return **401 `UNAUTHENTICATED`** for expired tokens, which makes the client sign the user out.
3. Implement the server notes marked in this document, especially:
   - `clientId` idempotency;
   - `version` checks with `current` in the 409 body;
   - overdue derivation on read;
   - atomic number allocation;
   - permission propagation on role edits;
   - the AI contract (`ExtractResponse` shape, confidences, ambiguity, `discardedText`).
4. Demo-only behaviours to drop: OTP `123456`, invited-user password `Demo@1234`, `transcriptHint` in `/ai/transcribe`, the `blob:` URLs from `/uploads`, and the `VITE_MOCK_LATENCY_MS` delay (×3 for `/ai/*`).
5. Clear the browser's mock state if needed: `localStorage` `tm_mock_db_v3`, plus IndexedDB `ai-task-manager` for any stale cache or outbox.
6. Smoke test: run the login → onboarding → capture → review → save → offline round trip from doc 02 §13 against the real API.

> **Note: existing `backend/` skeleton divergence.** The repository's Node skeleton (`backend/src/app.js`, `backend/docs/openapi.yaml`, version 0.1.0) does **not** match this v1 contract yet. Differences:
> - `login` requires `organizationId`;
> - permissions use names like `tasks:read:any`;
> - priorities and statuses are upper-case (`HIGH`, `URGENT`, `CANCELLED`);
> - status changes go to `PATCH /tasks/{id}/status`;
> - extraction is `POST /ai/intake/extract`, returning a flat `{action_item, deadline, …}` object.
>
> Either the backend adopts this contract, or an adapter layer maps between the two. The web client relies on everything in this document.

## 23. Versioning & changelog

- This document is contract **v1** (frontend `appVersion` 1.0.0, mock DB schema v3).
- **Compatible changes** (new optional fields, new endpoints, new enum values the client ignores) can ship in v1.x. Clients must ignore unknown fields.
- **Breaking changes** (renamed or removed fields, changed semantics, new required request fields) need a new path prefix (`/api/v2`) and a deprecation window of at least one mobile release cycle. Offline outboxes may hold v1 payloads for days.
- AI responses carry `modelVersion` / `promptVersion`. These may change at any time without a contract version bump, as long as the `ExtractResponse` shape is unchanged.

| Version | Date | Changes |
|---|---|---|
| v1.0 | 2026-10-07 | First contract, matching `contracts.ts` and the mock server: auth/OTP, onboarding, tasks with version/idempotency, follow-ups, bulk, uploads, extensions, AI transcribe/extract/feedback, dashboards, reports, org/categories/employees/roles/teams, notification rules, notifications, support |
| v1.0.1 | 2026-10-12 | Organisation hierarchy (posts) and company join link: `/join/:token`, `/designations`, `/org/invite`, `/join-requests`; `User.designationId/designationName/membershipStatus`; `VerifyOtpResponse` kind `pending`; `designationId` on employee create/update |
| v1.0.2 | 2026-10-16 | Google Gemini task understanding with heuristic fallback (`ExtractResponse.provider/expenses`, `POST /ai/polish-task`, `POST /ai/parse-expense`, `/health.ai`); expenses rough book (`/expenses`, `/expenses/summary`, permission `expense.view_all`, `Organization.currency`); birthdays & work anniversaries (`User.dateOfBirth/joinedOn`, `GET /people/celebrations`, daily `celebrations` job) |
| v1.1 (planned) | | `POST /auth/refresh`; server-side report export; notification pagination; `TaskSource 'text'`; `teamId` on PATCH; `/me/onboarding` 409 when already onboarded |

## 24. Contract ↔ mock inconsistencies to resolve

1. `contracts.ts` header points to `docs/API_CONTRACTS.md`. The file is actually `docs/04-API-SERVICE-CONTRACTS.md`.
2. `POST /tasks` never checks `task.create`, and `numberOverride` is gated by `task.assign` although the contract says "admin only".
3. `UpdateTaskRequest.changeReason` is documented as required for assigned tasks but isn't enforced. `teamId` can't be changed through PATCH.
4. `PATCH /me`, `PATCH /roles/:id` and `PATCH /teams/:id` use `Object.assign` with the raw body: a mass-assignment risk.
5. No org scoping on `DELETE /roles/:id`, `DELETE /teams/:id`, `DELETE /categories/:id` or `POST /extensions/:id/decision` (a cross-org approval is possible). Assignee ids aren't checked for org membership or active status in create, assign and PATCH.
6. `report.export` and `task.create` are never checked server-side. `/ai/feedback` ignores its body.
7. `POST /tasks/:id/assign` has no `version`, so it can't detect conflicts.
8. `POST /tasks/:id/complete` and comments are allowed for any user who can see the task, including `task.view_all` viewers.
9. `GET /extensions` without `mine` and without `extension.approve` returns `[]` rather than 403.
10. Carry-forward, reminders, escalation and notification delivery have rule configuration but no engine in the mock. Their outputs exist only in the seed data.
11. A mixed `PATCH /org` body (branding plus org fields) needs only `branding.manage`.
12. `refreshToken` is issued but there is no refresh endpoint.
