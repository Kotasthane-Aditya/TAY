# 03 · API mapping

Base URL: `BuildConfig.API_BASE_URL` (…/api/v1/). Every endpoint below exists in `backend/src/routes/*` (77/77 verified with
`npm run contract:check`). **No endpoint was invented and no backend change was required.** Retrofit interfaces are in
`data/remote/api/Apis.kt`; the app talks to them only through `domain/repository` interfaces.

| Endpoint | Retrofit | Repository | Screens |
|---|---|---|---|
| `POST /auth/login` | `AuthApi.login` | `AuthRepository.login` | Login |
| `POST /auth/register` | `register` | `register` | Register |
| `POST /auth/otp/verify`, `/auth/otp/resend` | `verifyOtp`, `resendOtp` | `verifyOtp`, `resendOtp` | VerifyOtp |
| `POST /auth/password/forgot`, `/reset` | `forgotPassword`, `resetPassword` | same | Forgot / Reset password |
| `POST /auth/refresh` | `SessionRefresher` (bare client) | (internal) | transparent |
| `POST /auth/logout` | `logout` | `signOut` | Settings, drawer |
| `GET/PATCH /me`, `POST /me/onboarding`, `GET /directory` | `me`, `updateProfile`, `onboard`, `directory` | `AuthRepository`, `LookupRepository` | bootstrap, Settings, Onboarding, pickers |
| `POST /support/tickets` | `createSupportTicket` | `submitSupportTicket` | Contact, Support |
| `GET/POST /tasks`, `GET/PATCH/DELETE /tasks/:id` | `TaskApi` | `TaskRepository` list/listAll/detail/create/update/remove | Tasks, Task form, Task detail |
| `POST /tasks/:id/snooze|complete|assign|comments|attachments` | same | `snooze`, `complete`, `assign`, `comment`, `attach` | Task detail, Admin |
| `PUT/PATCH /tasks/:id/follow-up`, `GET /follow-ups` | same | `setFollowUp`, `updateFollowUp`, `followUps` | Task detail, Follow-ups |
| `POST /tasks/bulk` | `bulk` | `bulkCreate` | Bulk upload |
| `POST /uploads` (multipart `file`) | `UploadApi.upload` | `FileRepository.upload` | attachments, proof, logo |
| signed file URL (`GET /files/:id?exp&sig` or presigned S3) | download client | `FileRepository.download` | attachments |
| `GET/POST /extensions`, `POST /extensions/:id/decision` | `ExtensionApi` | `ExtensionRepository`, `TaskRepository.requestExtension` | My extensions, Approvals, Task detail |
| `POST /ai/extract|polish-task|parse-expense|feedback` | `AiApi` | `AiRepository` | Capture, Review, Task form, Expenses |
| `POST /ai/transcribe` | — | — | **not used**: server has no STT provider (503); transcription is on-device |
| `GET/POST/PATCH/DELETE /expenses`, `GET /expenses/summary` | `ExpenseApi` | `ExpenseRepository` | Expenses |
| `GET /dashboard/personal|admin`, `GET /reports` | `DashboardApi` | `DashboardRepository` | Dashboards, Insights, Reports |
| `GET/PATCH /org`, `/categories`, `/employees`, `/roles`, `/teams`, `/notification-rules`, `/people/celebrations` | `OrgApi` | `OrgRepository` | Admin setup screens, Settings |
| `GET/POST /join/:token` | `HierarchyApi` | `HierarchyRepository.joinInfo/join` | Join |
| `/designations*`, `/org/invite*`, `/join-requests*` | `HierarchyApi` | `HierarchyRepository` | Hierarchy (3 tabs) |
| `GET /notifications`, `POST /notifications/:id/read`, `/read-all` | `NotificationApi` | `NotificationRepository` | Notifications, badges, system notifications |

## Conventions the client follows
- Errors: `{error:{code,message,fields?,current?,requestId}}`. **422** carries field errors; **409** `VERSION_CONFLICT` carries the
  server copy; **429**/**503** are retryable; **401** triggers one refresh then sign-out. Handled centrally in `ApiErrors`.
- Query arrays are sent as repeated parameters; PATCH bodies that clear a field send an explicit `null` (`JsonPatch`).
- Dates are ISO-8601 UTC strings; calendar dates are `YYYY-MM-DD`.

## Backend changes
None. Proposed (not applied, needs your decision): `POST /devices` + FCM sender for push; see `01-ANALYSIS-AND-FEATURE-MAP.md` §6.
