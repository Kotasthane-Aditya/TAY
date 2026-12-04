# Multilingual voice input: web client notes

Implements `01-CONTRACT.md` in `Code/web`. Coded against the contract; first verified with a stub server, then **run in headless Chrome against the real backend and real Gemini** (see `05-EVALUATION.md` §D: consent dialog, recording with a fake microphone, real transcription, extraction and review). Still not run on real microphones or other browsers.

## What changed

New, pure modules (relative `.ts` imports only, runnable with plain Node; `npm test` = `node --test "src/lib/voice/*.test.ts"`):

| File | Purpose |
|---|---|
| `src/lib/voice/languages.ts` | Selector options (Auto, English, हिन्दी, मराठी, then an "On this device only" group: gu, ta, te, bn, es, fr), `serverLanguage`/`isServerCapable` (mirrors contract section 1 normalisation), `normalizePref`, persistence (`tay.voiceLanguage`, try/catch, default `auto`) |
| `src/lib/voice/plan.ts` | `decideVoiceMode` (server / on-device / consent-needed / blocked-auto-on-device, with a `reason`), `extractionLanguage` |
| `src/lib/voice/wav.ts` | `encodeWav16kMono` (box-filter downsample, linear upsample, clipping), `blobToWav` (decodeAudioData + OfflineAudioContext resample, falls back to the raw blob) |
| `src/lib/voice/transcript.ts` | `mergeTranscript`: append, or replace the previous server text on re-transcribe |
| `src/lib/voice/*.test.ts` | 36 tests |

Wiring:

* `src/api/contracts.ts`: `TranscribeResponse` (additive, `confidence` optional), `SpeechConfig`, `SpeechConsent`, `ErrorCode` `SPEECH_CONSENT_REQUIRED` / `SPEECH_QUOTA_EXCEEDED`.
* `src/api/services.ts`: `aiApi.speechConfig()`, `aiApi.setSpeechConsent(granted, version)`, `aiApi.transcribe(audio, language, durationMs, hint?)` now sends `audio` (`intake.wav` for WAV), `language`, `client=web`, `durationMs`. `http.put` already existed. The literal `http.get('/ai/speech/config')` / `http.put('/ai/speech/consent'` forms are kept for the backend `contract-check`.
* `src/api/mock/server.ts`: `GET /ai/speech/config` (`enabled:false, reason:'disabled'`), `PUT /ai/speech/consent`, transcribe keeps hint-echo (no fake `confidence`).
* `src/store/voiceStore.ts` (new, zustand): persisted voice language, session-cached speech config, consent set/withdraw, "Not now" and quota flags.
* `src/store/intakeStore.ts`: `detectedLanguage`; extraction `language` = `extractionLanguage({detected, selected, profile})`.
* `src/features/intake/VoiceCapturePage.tsx`: the flow (below). `src/components/intake/SpeechConsentDialog.tsx` (new).
* `src/features/settings/VoiceInputCard.tsx` (new, shown on Settings > Preferences); `OnboardingPage.tsx` gets a voice-language select (local pref only).
* `src/components/ui/primitives.tsx`: `Select` options accept an optional `group` (renders `<optgroup>`); existing callers unchanged.
* `src/features/static/legal.tsx`: one sentence in "Voice data handling".
* `tsconfig.app.json` excludes `src/**/*.test.ts` (the app tsconfig has no Node types; tests are run by Node directly and are not part of `tsc -b`). `package.json` gets the `test` script.

## Behaviour (VoiceCapturePage)

* Mode decision on every render from {language, config, online, "Not now"}. Config is fetched on open when online (cached per session; failure = disabled; refetched after reconnect).
* Server mode: `useAudioRecorder` records, on stop the blob is converted to 16 kHz mono WAV (cached for retries) and uploaded with a single language hint (`auto` or one code), "Transcribing…" shown, Extract and the textarea disabled meanwhile. Result is appended to the editable transcript.
* Explicit language + server mode: browser live captions run as a preview and are kept only as a fallback (not mixed into the transcript; offered as "Use on-device text" if the upload fails). `auto`: recogniser is not started, copy explains text appears after stop.
* Consent dialog (server `disclosure`, Allow / Not now) opens on the first mic press when consent is missing, and on `403 SPEECH_CONSENT_REQUIRED` (then retries the upload after Allow).
* Errors: quota (no retry, session pinned on-device), rate limit (Retry), 503/network/offline (kept audio, Retry, Type instead, on-device text), 422 (server message / language message, no retry), empty transcript treated as "no speech" (never filled, never extractable).
* Result notices: detected-language chip only when `detectedLanguage` present; `languageUncertain` buttons "Transcribe as मराठी / हिन्दी / English"; `suggestedLanguage` one-tap re-transcribe; `possiblyIncomplete` warning. Re-transcribe replaces the earlier server text rather than duplicating it.
* 120 s auto-stop with a visible and announced notice.
* On-device + `auto` is blocked (mic disabled, contract message, one-tap English / हिन्दी / मराठी buttons). Legacy languages are always on-device and say so.
* Unsupported browser (no MediaRecorder and no dictation): message plus "Type instead". Typed flow untouched.
* a11y: labelled selector, `aria-live` announcements for recording/transcribing/results, existing `Modal` (focus trap, Esc).
* The old fire-and-forget `transcriptHint` upload is gone from the real flow.

## Decisions worth knowing

* `en-US` is server-capable but not offered in the selector; a stored/profile `en-US` normalises to `en-IN` (server treats all English alike).
* When the typed flow is used with an explicit voice language, extraction sends that language (contract section 1 rule, applied uniformly).
* Profile-language labels in Settings were renamed "Profile language" to avoid two controls both called "Voice input language"; semantics unchanged.
* Existing privacy page text says raw audio is deleted within 24 hours; the new sentence says the app does not store recordings. The two should be reconciled by whoever owns the policy.

## Verification

* `npm run typecheck`, `npm run lint` (0 errors; only pre-existing warnings), `npm test` (36/36), scratch build OK.
* Headless Chrome (fake mic fed with `_mr_mixed_16k.wav`) against a throw-away stub of the contract (scratchpad, not in the repo): selector default/options, consent dialog + PUT, recording, WAV upload (verified RIFF, mono, 16 kHz, 16-bit, `intake.wav`, `client=web`, no `transcriptHint`), detected chip, incomplete/suggested notices, re-transcribe replace, 503 Retry, quota (no retry, auto blocked), disabled config + auto blocked, quick-pick persistence across reload, Settings consent withdraw, legacy-language note, and the 120 s auto-stop (notice shown, uploaded WAV 119.94 s = 3.84 MB).

## NOT verified

* Real backend / real Gemini output; real microphones; any browser other than headless Chrome (Safari cannot decode webm via `decodeAudioData`, so it uploads the raw blob by design, untested).
* Browser live captions (SpeechRecognition) with an explicit language: headless Chrome has no working recogniser, so the captions-as-fallback path and "Use on-device text" are unit-reasoned only.
* Offline-in-the-middle behaviour, screen readers, narrow/mobile layout beyond the shared components.
