# 02 · Android architecture

Kotlin · Jetpack Compose · Material 3 with the tay design tokens · Clean Architecture + MVVM · Hilt · Retrofit/OkHttp ·
kotlinx.serialization · Room · DataStore · WorkManager · Android Keystore · Coil · Navigation Compose (type-safe routes).

## Toolchain and compatibility

| | Value | Why |
|---|---|---|
| `minSdk` | **26** (Android 8.0) | ~97 % of active devices; `java.time` is built in (no desugaring); AES-GCM Keystore keys, adaptive icons, notification channels and variable fonts all work. Every dependency supports 26. Going lower would only add desugaring and shave a fraction of a percent. |
| `targetSdk` | **36** (Android 16) | Google Play's current requirement. Edge-to-edge and predictive back are therefore enforced; the app is built for both. |
| `compileSdk` | **37** | The current AndroidX releases require it; compileSdk is independent of targetSdk and does not change runtime behaviour. |
| AGP / Gradle / Kotlin | 9.5.1 / 9.9.1 / 2.4.21 (KSP 2.3.14, Hilt 2.60.1) | Hilt ≥ 2.59 requires AGP 9. Versions live in `gradle/libs.versions.toml`. |
| Compose BOM | 2026.08.00 | |
| Application id | `in.co.tay.app` (+`.dev`, `.staging`) | Reverse-DNS of tay.co.in. The *code* package is `co.tay.app` because `in` is a Kotlin keyword. |

Build flavors: `dev` (API `http://10.0.2.2:3000/api/v1/`, cleartext allowed **only** for emulator loopback via a dev-only
`network_security_config`), `staging` (`tay.stagingApiUrl`, HTTPS), `prod` (`https://api.tay.co.in/api/v1/`, HTTPS only).

## Layers

```
core/        cross-cutting infrastructure (no feature knowledge)
  common/        AppResult, ApiError, Loadable, AppMessenger (toasts), Ids, AppClock, dispatcher qualifiers
  network/       TayJson, ApiErrors (+safeApiCall), AuthInterceptor, TokenAuthenticator, SessionRefresher, OfflineInterceptor, NetworkMonitor
  security/      SecretCipher (AES-256-GCM, Android Keystore), TokenStore (encrypted DataStore)
  session/       SessionManager (Booting | Anonymous | Authenticated), LocalKv
  sync/          OutboxOp, OutboxProcessor, SyncWorker, SyncScheduler, AppSyncCoordinator
  datastore/     UserPreferences (theme, org branding opt-in, task view, voice language)
  designsystem/  tokens (Color/Type/Dimens/Theme), components, charts, Adaptive
  navigation/    Routes, NavCatalog (+guards), AppRoot (adaptive shell), AppViewModel, DeepLinks, FeatureGraphs
  files/ voice/ export/ notify/   shared platform services
data/        remote (Retrofit APIs + DTOs), local (Room entities/DAOs), repository (implementations)
domain/      model (entities), repository (interfaces)
feature/     one package per area; each exposes `NavGraphBuilder.<feature>Graph(nav)`
di/          Hilt modules
```

Dependency rule: `feature → domain ← data`, and everything may use `core`. ViewModels see only repository **interfaces**.
Entities double as wire models (`@Serializable`) so there is a single definition shared by the network, Room cache and outbox
(no parallel DTO hierarchy). Use cases exist only where orchestration is non-trivial (the outbox, session bootstrap); trivial
pass-through use cases were deliberately not added.

State: immutable `UiState` data classes exposed as `StateFlow`; screens split into a stateful wrapper and a stateless
`…Content` composable. Errors are values (`AppResult`), never thrown across layers; only `CancellationException` is rethrown.

## Security

- Tokens and the cached profile (contains email, phone, date of birth) are encrypted with an AES-256-GCM key that lives in the
  Android Keystore (non-exportable, hardware-backed where available) and stored in DataStore. Nothing sensitive is in plain
  SharedPreferences, files, logs, BuildConfig or Room. Cloud backup and device transfer are disabled
  (`data_extraction_rules.xml`, `allowBackup=false`).
- HTTPS only in staging/prod; system trust anchors; no certificate-validation overrides. Debug logging is `BASIC` with the
  `Authorization` header redacted, never request bodies.
- **Refresh**: access JWT ≈ 15 min, refresh ≈ 30 days and **single-use/rotated by the server**. `SessionRefresher` serialises refreshes
  behind a lock, passes the access token the caller used so late callers reuse the winner's result, persists the rotated pair
  before releasing the lock, refreshes proactively when < 60 s remain, and only a definitive rejection (400–403) signs the
  user out; a network failure keeps the session (offline work continues). Covered by `AuthRefreshTest` (12 concurrent 401s →
  exactly one refresh).
- Session death anywhere → `SessionEvent.Expired` → `SessionManager` → `AppRoot` redirects to Login. Expiry keeps the offline outbox
  (nothing the user typed is lost); explicit sign-out or signing in as a *different* user wipes all local data.
- AI keys never reach the client: Gemini is called only by the backend.
- Uploads/downloads use the backend's signed-URL flow; the app holds no AWS credentials, requests no broad storage permission
  (Storage Access Framework + FileProvider), and the signed download client does **not** send the bearer token.

## Offline-first

Room (`TayDatabase`): `tasks`, `expenses` (cache + optimistic entries), `outbox`, `drafts`, `kv`. Reads fall back to the cache on
connectivity errors; writes that fail with a *retryable* error (offline, network, 5xx, 429, 503) are applied optimistically and
queued. `OutboxProcessor` (port of the web `syncEngine`) replays FIFO:

- **Idempotency**: `clientId` in `POST /tasks` / `/expenses`; the same id is resent on every retry (tested).
- **ID remap**: `local_<clientId>` → server id, persisted in `kv`, applied to later ops on that task.
- **Versions**: edits made offline share one base version; after each success the next op is rebased (`base → new`, persisted),
  so a user's own queued edits never conflict with each other. (The web engine had a latent bug here; fixed and tested.)
- **Conflict rule**: the server is authoritative. `409 VERSION_CONFLICT` parks the op with the server copy; the user chooses
  *Keep mine* (re-applied on the server's version) or *Use server*. Stale local data never overwrites newer server data silently;
  fetches never replace a locally pending edit with the older server copy.
- **Triggers**: connectivity regained, every 30 s while visible, and WorkManager (`CONNECTED` constraint, exponential backoff,
  15-min periodic safety net).
- Voice/text captures made offline are stored as drafts and extracted when back online, then wait for review.
- Non-queued actions (assign, comment, admin changes) require connectivity, exactly like the web.

## Adaptive UI

`AppRoot` chooses chrome from `WindowSizeClass`: compact → bottom bar + modal drawer; medium → navigation rail + drawer;
expanded → permanent sidebar (the web layout). The `NavHost` sits at a fixed position in the tree, so rotation, fold/unfold and
resizing never reset screen state (the activity also handles config changes itself). Content is centred and width-capped
(`ContentWidth`) on large windows; grids use `adaptiveColumns()`. Edge-to-edge with `ScreenScaffold` handling insets; IME padding
on forms; text uses `sp` and respects font scale; touch targets ≥ 48 dp.

## Theming and branding

`TayTheme(pref, brandHex)` maps the web CSS tokens (light + dark sets) onto Material 3. The organisation's `branding.primaryColor`
re-derives `brand`, `brandFg` (WCAG luminance, same 0.4 threshold as the web), `brandSoft` and `brandStrong` at runtime; changing
the organisation, theme or the "use organisation branding" preference recomposes instantly. Theme preferences persist in DataStore.

## Navigation and guards

Type-safe route objects (`core/navigation/Routes.kt`) mirror `router.tsx`. `AppRoot` implements `RequireAuth`, `RequireOnboarded`,
`GuestOnly` and the home redirect from `SessionState`; `PermissionGate` implements `RequirePermission`; `NavCatalog` is the single
source for drawer/rail/bar entries and permission visibility. Deep links: `https://tay.co.in/join/<token>`, `tay://join/<token>`,
`tay://tasks/<id>`.
