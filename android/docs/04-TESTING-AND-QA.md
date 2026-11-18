# 04 · Testing and QA

## What was run, and the result (last full run)

| Suite | Count | Result | How to run |
|---|---|---|---|
| JVM unit tests | **394** in 48 suites | all pass | `./gradlew :app:testDevDebugUnitTest` |
| Instrumented UI/integration tests (emulator, real backend) | **10** | all pass | `./gradlew :app:connectedDevDebugAndroidTest` |
| Android lint (dev debug + prod release) | – | 0 errors | `./gradlew :app:lintDevDebug :app:lintProdRelease` |
| Release build (R8 + resource shrinking), signed | APK 4.2 MB, AAB 9.3 MB | builds, verified | `./gradlew :app:assembleProdRelease :app:bundleProdRelease` |

### Unit tests cover
- **Auth/session:** `AuthRefreshTest` (MockWebServer): a 401 triggers exactly one refresh and a retry; 12 simultaneous 401s produce
  **one** refresh (the server rotates single-use refresh tokens); a rejected refresh clears the session and emits `Expired`; a network
  failure keeps the session; a near-expiry token is refreshed *before* sending; auth endpoints never carry a bearer token.
- **Errors:** `ApiErrorsTest` (422 field errors, 409 conflict payload, 429/503 retryable, non-JSON bodies, connectivity classes).
- **Offline outbox:** `OutboxProcessorTest` (10 tests): FIFO replay, `local_` id remapping, version rebasing across several queued edits (this
  caught a bug inherited from the web engine), conflict parking and Keep mine / Use server, retryable vs non-retryable errors, idempotent
  `clientId` reuse, nothing runs offline, discard removes the optimistic copy.
- **Features:** ViewModel and pure-logic tests for auth/OTP/join, task filters/forms/calendar/permissions, capture/review correction tracking and
  speech state machine, expenses, sync conflict diffs, settings, admin bulk import (aliasing, limits, encodings), CSV/XLSX round trips,
  PDF table layout (wrap, pagination, landscape), reports query building, hierarchy tree/cycle prevention, branding payloads.

### Instrumented tests (`app/src/androidTest`)
They drive the **real app against the real backend**. Prerequisite: the dev API on `http://10.0.2.2:3000` seeded with
`backend/src/scripts/seed-demo.js` (accounts in `backend/README.md`; password `Demo@1234`).
- Login: empty form, wrong password (server message shown), success → dashboard with live data, sign-out.
- Navigation: bottom bar, Tasks list with seeded tasks, drawer open/close.
- **Offline round trip:** with the network simulated off, create a task through the UI → it is queued (once) → connectivity returns → sync →
  the server holds exactly one copy with a real id (not `local_…`).
- Layout: task card, buttons and form errors at **320 dp width with font scale 2.0**, and in dark theme, never overflow.

## Manual device checks performed (Android 16 emulators, API 36)
Phone (1080×2400), small low-density phone (720×1280 @320 dpi) in portrait **and landscape** (navigation rail), tablet (2560×1600, permanent
sidebar), dark theme, font scale 1.6. Verified: cold start + session restore, login against the real API, dashboard/tasks/expenses/sync/settings,
task detail, admin dashboard + reports + bulk upload + assign + extensions, the R8-minified build (login, JSON, Room, Hilt all work), and that
**system Back closes an open drawer instead of leaving the app** (found and fixed during this pass).

## Not verified (be aware)
- **Real hardware**: speech recognition (`SpeechRecognizer`) and the microphone, camera capture, TalkBack, and real push-style system notifications
  were not exercised: the emulators have no microphone/speech service and no TalkBack run was performed. The speech logic is unit-tested as a state machine only.
- **Foldable emulator** and API levels below 36 (minSdk 26) were not booted. Layout logic is driven by `WindowSizeClass`, which the tablet/landscape runs exercise.
- **System Back closing the drawer** is covered manually, not by an automated test (the instrumentation key path does not reproduce it).
- **Production API** (`https://tay.co.in/api/v1`) was only probed with unauthenticated requests (a fake login returned 401); no real account was exercised from the app. The prod flavor is verified to build and minify; functional tests used an isolated local backend.
- PDF/XLSX/CSV export and import paths are covered by JVM tests (an xlsx was opened with openpyxl); the on-device share/save sheets were not driven end to end.
- Compose previews/screenshot tests do not exist.

## Reproducing the isolated test backend (what was used here)
Private MySQL 8 on port 3307, migrations + demo seed, API on port 3000 with the heuristic AI provider (no external calls), and a scratch working
directory so the repo's `.env` (and its Gemini key) are never loaded:
```
mysqld --no-defaults --datadir=<dir> --port=3307 --bind-address=127.0.0.1 ...
node backend/src/scripts/migrate.js && node backend/src/scripts/seed-demo.js   # with MYSQL_* pointing at the private instance
HOST=0.0.0.0 EXPOSE_DEV_OTP=true AI_PROVIDER=heuristic node backend/src/server.js
```
