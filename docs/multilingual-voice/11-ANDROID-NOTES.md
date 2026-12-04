# Android client notes: multilingual voice input

Implements `01-CONTRACT.md` (v1) in the native app (`Code/android`, package `co.tay.app`). The backend was built in
parallel, so everything below was coded against the contract and tested with fakes and MockWebServer only.

## What was built

**Recording (`core/voice`)**
* `AudioCodec.kt` (pure Kotlin, JVM-tested): `WavEncoder` (44-byte RIFF header + PCM16 LE), `PcmResampler` (linear,
  fallback only), `PcmRecording` (in-memory buffer, 120 s hard limit, duration from sample count so pauses do not count,
  digital-silence detection), `AudioLevel` (RMS level 0..1 for the visualizer), `RecordingAssessment` (too short < 600 ms,
  silent).
* `AudioRecorderController` (+ `AudioRecorder` interface for fakes): `AudioRecord` 16 kHz mono PCM16 (falls back to
  44.1/48 kHz and resamples), read loop on `Dispatchers.IO`, pause/resume (mic released while paused), auto-stop at 120 s
  (`StopReason.TimeLimit`), audio-focus loss (phone call, another recorder) ends the recording and keeps the audio
  (`Interrupted`), `ON_STOP` ends it and keeps the audio (`Lifecycle`), read errors/dead object/permission loss deliver what
  was captured and report a failure. `release()` from `onCleared`. `VoiceFactory.audioRecorder()` creates it.
* Microphone permission is still `rememberMicPermission`; the rationale text was corrected (it used to say "no audio is
  uploaded").
* Shared consent UI: `SpeechConsentUi.kt` (`SpeechConsentDialog`, `DisclosureBody`) renders the server's `disclosure`.

**API / data**
* `AiApi`: `speechConfig()` GET `ai/speech/config`, `setSpeechConsent` PUT `ai/speech/consent`, `transcribe` multipart POST
  `ai/transcribe` (parts `audio` = `intake.wav` `audio/wav`, `language`, `client=android`, `durationMs`; never `transcriptHint`).
* DTOs (`Contracts.kt`): `SpeechConfig`, `SpeechLimits`, `SpeechConsent`, `SpeechDisclosure`, `SpeechConsentRequest`;
  `TranscribeResponse` gained the optional contract fields, `confidence` is now `Double?`.
* `AiRepository`: `speechConfig`, `setSpeechConsent`, `transcribe`. Transcription is a single request through
  `safeApiCall`: it never touches the outbox or the offline `DraftEntity` queue, so a failed transcription cannot be
  retried by sync code. Audio-only captures are never stored (contract §6.9).
* Errors: `ErrorKind.SpeechConsentRequired` (403 `SPEECH_CONSENT_REQUIRED`); 429 `SPEECH_QUOTA_EXCEEDED` maps to
  `ErrorKind.RateLimited` with `ApiError.isSpeechQuotaExceeded` and `retryable = false`.

**Planning (pure, `feature/capture/VoicePlan.kt`)**
* `VoicePlanner.plan(config, language, online, serverBypassed)` -> `Server | OnDevice | ConsentNeeded | BlockedAutoOnDevice`
  (contract §6.2-6.3). `serverBypassed` is set by "Not now", a spent quota, or "Dictate on this device instead".
  If the server lists its `languages`, they narrow the server-capable set (`en-*` counts as English).
* `VoiceLanguages` (`CaptureLogic.kt`): list order Auto, English (India), हिन्दी, मराठी, English (US), then the
  "On this device only" group (gu, ta, te, bn, es, fr). `selection(saved)` is the selector value (missing/unknown -> `auto`,
  which is the migration: nothing is rewritten, a missing DataStore key simply reads as Auto). `resolve()` keeps its old
  behaviour for places that need a concrete language (never returns `auto`) and is no longer used by the selector.
  `extractionLanguage(detected, selected, profile)` = detected ?? selected (unless auto) ?? profile ?? `en-IN` (§1).
  Profile / onboarding "preferred language" lists use `VoiceLanguages.concrete` (no Auto).

**Capture flow (`CaptureViewModel` / `CaptureScreen`)**
* Speech config is fetched on every screen start (online only) and when connectivity returns; failure = server off.
* Mic tap: blocked (auto, no server) -> mic disabled with "Auto-detect needs server transcription. Choose English,
  हिन्दी or मराठी to dictate on this device." (plus "Allow voice transcription" when the server is on); consent needed -> the
  consent dialog (server `disclosure`, Allow / Not now) before the microphone permission; server -> `AudioRecord` only
  (SpeechRecognizer is never started alongside it); on-device -> the existing `SpeechController` flow.
* On stop: "Transcribing..." state, Extract and the transcript field disabled, upload, transcript appended to the
  editable text. Chips/prompts: detected-language chip only when `detectedLanguage` is present; `languageUncertain` ->
  "Transcribe as मराठी / हिन्दी / English" (re-uploads the retained audio, replacing the previously appended chunk);
  `suggestedLanguage` one-tap re-transcribe or "Keep as is"; `possiblyIncomplete` warning.
* Failures (contract §5): 403 consent -> dialog, and the kept audio is sent after Allow; 429 quota -> explained, no Retry,
  server off for the screen; 429 rate limit / 503 / network / offline -> audio kept, Retry, Type instead and (explicit
  language only) "Dictate on this device instead"; 422 audio/language -> server message, no Retry, audio dropped.
* An empty transcript (or an empty 200) is never appended and never reaches extraction. Extraction sends
  `extractionLanguage(...)`, never a literal `auto`.
* On-device recogniser: `ERROR_LANGUAGE_NOT_SUPPORTED/UNAVAILABLE` shows the existing message plus a "Device language
  settings" button (voice-input settings, falling back to locale/system settings) and "Type instead".
* The recording timer shows `mm:ss / 02:00`; auto-stop, call interruption and backgrounding show a notice.

**Settings / onboarding / legal**
* Settings -> Preferences: new "Voice input" card (voice-language selector, consent status Allowed / Not allowed /
  Withdrawn / Not available, Allow / Withdraw via PUT consent, "What is sent?" shows the server disclosure). The profile
  "Language" field is now labelled "Preferred language" and no longer overwrites the voice preference when saved.
* Onboarding: "Voice input language" select (default Auto), stored locally only (`voiceLanguage` DataStore pref); the profile
  language request is unchanged.
* Privacy policy (`LegalContent.kt`, "Voice data handling"): one sentence stating that, when you allow voice transcription,
  recordings are sent to Google's Gemini service, are not stored by the app, and consent can be withdrawn in Settings.

## Files

New: `core/voice/{AudioCodec,AudioRecorderController,SpeechConsentUi}.kt`, `feature/capture/{VoicePlan,TranscribeLogic}.kt`.
Changed: `core/voice/{SpeechController(VoiceFactory),MicPermission}.kt`, `core/common/AppResult.kt`,
`core/network/ApiErrors.kt`, `data/remote/{api/Apis,dto/Contracts}.kt`, `data/repository/OtherRepositories.kt`,
`domain/repository/Repositories.kt`, `feature/capture/{CaptureViewModel,CaptureScreen,CaptureLogic}.kt`,
`feature/settings/{SettingsViewModel,SettingsScreen,SettingsLogic}.kt`, `feature/auth/OnboardingScreen.kt`,
`feature/staticpages/LegalContent.kt`.
Tests (new): `core/voice/AudioCodecTest`, `feature/capture/{VoicePlanTest,TranscribeLogicTest,CaptureViewModelTest}`,
`data/SpeechDtoTest`, `data/repository/TranscribeRepositoryTest`; extended `ApiErrorsTest`, `SettingsLogicTest`,
`StaticPagesTest`, `AuthViewModelsTest` (Onboarding constructor gained `UserPreferences`).

## Limits and design decisions

* 120 s hard cap (3.84 MB WAV), kept in memory only. Never written to disk, never queued. A process kill, "Clear", a
  successful extraction or leaving the screen drops it; Retry is therefore only offered while the screen is alive.
* The consent dialog appears when the user taps the mic (or when an upload gets a 403), not on screen open; no audio is
  sent before consent either way. Decline is remembered for the screen's lifetime only.
* Background: ON_STOP ends the recording; the upload of what was captured continues in the ViewModel scope, so the text can
  be waiting when the user returns. Expense quick-add voice still uses on-device dictation only (unchanged).
* The language preference is per device (DataStore `voice_language`); an install that already saved an explicit language
  keeps it. Only a missing value becomes Auto.
* Existing legal text elsewhere in "Voice data handling" (raw audio deleted within 24 h, offline recordings kept until
  uploaded) predates this feature and now partly disagrees with it; it was left for the legal review, only the one sentence was added.
* Server-side language list: if `config.languages` is shorter than contract §1, the client follows the server.

## NOT verified (no device, no emulator, no real backend in this session)

* Real microphones: `AudioRecord` open/read/pause/stop on actual hardware, the 44.1/48 kHz fallback path, audio-focus
  behaviour during a real phone call, Bluetooth/wired headsets, devices that deliver silence to background apps.
* A real upload to the real `/ai/transcribe` (only MockWebServer + the contract text); real Gemini output, latency and the
  90 s OkHttp read timeout against a 120 s recording.
* SpeechRecognizer behaviour for Marathi/Hindi on real devices and the language-settings intent targets per OEM.
* TalkBack announcements, focus order and large-font layouts of the new banners/dialog; foldables/tablet layouts;
  dark-theme contrast of the new states. Compose UI was only compiled, not rendered or instrumented.
* Rotation / process death while transcribing (state is in the ViewModel; audio is lost on process death by design).
* The unit-test results below are JVM only.

## Verification results (JVM / static only)

* `:app:compileDevDebugKotlin` OK. `:app:testDevDebugUnitTest`: 502 tests, 0 failures (the 394 existing + 108 new).
* `:app:lintDevDebug` OK (29 pre-existing findings, none in the new or changed voice files).


## Update: emulator verification (added by the integration pass)
The dev build was installed on an API 36 emulator against the real backend: the Voice screen, consent dialog, 120 s timer, recording + WAV upload (server answered "no speech" because the emulator microphone is silent), the error state, the language dropdown, the Settings "Voice input" card and the "Not now" blocked-Auto path all rendered and behaved as specified. Details and what remains unverified: `05-EVALUATION.md` §D. A copy glitch ("Allowed on Today") found on screen was fixed.
