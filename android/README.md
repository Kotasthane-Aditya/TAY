# tay.co.in: native Android app

Native Kotlin / Jetpack Compose client for the existing tay.co.in backend (`../backend`) and web app (`../web`). No WebView: every web screen has a native
counterpart, and the backend, APIs and business rules are reused unchanged (no backend changes were needed).

| Doc | |
|---|---|
| [01 Analysis & feature map](docs/01-ANALYSIS-AND-FEATURE-MAP.md) | what the web/backend do, what the app depends on, screen mapping, gaps |
| [02 Architecture](docs/02-ARCHITECTURE.md) | layers, security, offline engine, adaptive UI, theming, minSdk/targetSdk rationale |
| [03 API mapping](docs/03-API-MAPPING.md) | every endpoint → Retrofit → repository → screen |
| [04 Testing & QA](docs/04-TESTING-AND-QA.md) | what was run, results, **what was not verified** |
| [05 Build & release](docs/05-BUILD-AND-RELEASE.md) | flavors, commands, signing, Play checklist |

Quick start: `echo "sdk.dir=$HOME/Android/Sdk" > local.properties && ./gradlew :app:assembleDevDebug`
(dev flavor expects the API at `http://10.0.2.2:3000`, i.e. `npm run dev` in `../backend`).

## Feature coverage
All web routes are implemented: sign-in/registration/OTP/password reset/onboarding/company join link; tasks (list, board, calendar, form with
"Improve with AI", detail with snooze/extension/proof/comments/follow-ups/assign); voice and typed capture with the AI review screen; expenses rough book;
follow-ups, extensions, notifications, productivity insights; offline queue and sync center; settings; the admin portal (dashboard, org task manager,
assign, bulk CSV/XLSX import, extension approvals, reports with PDF/Excel/CSV export, employees, teams, roles, hierarchy + join link + join requests,
categories, notification rules, organisation & branding, birthdays/anniversaries).

## Known limitations and suggested next steps
1. **Push notifications:** the backend has no device-token endpoint. The app polls `/notifications` every ~15 min and schedules local task reminders
   (WorkManager, so they can be a few minutes late in Doze). Proper FCM needs `POST /devices` + a sender (backward-compatible, not applied: needs your Firebase project).
2. **Speech-to-text is on-device** (`SpeechRecognizer`) because the server's `/ai/transcribe` has no STT provider. Quality/offline support depends on the
   device's recogniser; audio-only captures are never stored offline.
3. **Not tested on real hardware** (microphone, camera, TalkBack) or on a foldable/older-API emulator; see doc 04.
4. **English-only UI strings** (as the web UI is); strings are inline, not in `strings.xml`. Localising is mechanical but not done.
5. Task board has no drag-and-drop (a "Move to…" menu is used); the dashboard's quick-capture box opens Capture instead of extracting inline.
6. Legacy `.xls` imports are rejected (CSV and `.xlsx` supported); report task rows are not tappable (the API gives no task id).
7. Business onboarding ends on the normal home instead of the web's hierarchy/join-link page (no route argument for it yet).
8. A few navigation hand-offs use small in-memory singletons (task filters, review session) because routes carry no arguments; a review in progress does not survive process death.
9. `staging` flavor URL is a placeholder until you set `tay.stagingApiUrl`.
10. Release artifacts in `dist/` use a throw-away test key: sign with your own upload key before publishing (doc 05).

## Licenses
Inter and Plus Jakarta Sans (SIL Open Font License 1.1) are bundled in `app/src/main/res/font`. Icons: Lucide (ISC) via `com.composables:icons-lucide-cmp`.
