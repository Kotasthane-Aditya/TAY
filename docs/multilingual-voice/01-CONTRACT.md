# Multilingual voice input: frozen contract (v1)

Source of truth for the backend, web and Android work. Everything here is **additive**: existing request shapes
(`audio`, `language`, `durationMs`, `transcriptHint`) keep working.

## 1. Languages

| Selector value | Label | Server transcription | Hint sent to Gemini |
|---|---|---|---|
| `auto` (default) | Auto | yes | none (auto-detect, vocabulary-biased) |
| `en-IN` | English | yes | `["en-IN"]` |
| `hi-IN` | हिन्दी | yes | `["hi-IN"]` |
| `mr-IN` | मराठी | yes | `["mr-IN"]` |
| `en-US`, `gu-IN`, `ta-IN`, `te-IN`, `bn-IN`, `es-ES`, `fr-FR` | legacy list | `en-US`: yes (treated as English); others **no**: on-device dictation only, and the UI says so | – |

* The server normalises: `''`/missing/`auto` → `auto`; `en`, `en-*` → `en-IN`; `hi`, `hi-*` → `hi-IN`; `mr`, `mr-*` → `mr-IN`.
  Anything else on the **audio** path → `422 VALIDATION_FAILED` with `fields.language`. It never becomes English silently.
* **Only one language code is ever sent as a hint.** Verified: a two-code hint (`hi-IN`,`en-IN`) makes the model romanise Hindi.
* The speech-language preference is **per device** (web `localStorage` key `tay.voiceLanguage`; Android DataStore `voiceLanguage`),
  default `auto`. It is independent of the profile `language`.
* When extracting, the clients send `language` = `detectedLanguage` ?? (selected language if not `auto`) ?? profile language.
  The server maps a literal `auto` on `/ai/extract` etc. to the user's profile language (default `en-IN`).

## 2. Audio the clients upload

* **16 kHz, mono, 16-bit PCM WAV** (`audio/wav`, filename `intake.wav`). 120 s = 3.84 MB. Both clients must produce this.
  Web: decode the MediaRecorder blob and re-encode (fallback: upload the raw blob if decoding fails).
  Android: `AudioRecord` → WAV.
* Hard client-side cap **120 s** (auto-stop with a notice). Server cap: 120 s (+2 s tolerance) and **10 MB**.
* The server also accepts (best-effort, format sniffed, duration not verifiable): webm, ogg, mp4/m4a, mp3, flac, aac.
  Only WAV is strictly validated.

## 3. `GET /api/v1/ai/speech/config` (auth)

```json
{
  "enabled": true,
  "reason": null,
  "provider": "gemini",
  "model": "gemini-3.5-transcribe",
  "languages": ["auto", "en-IN", "hi-IN", "mr-IN"],
  "limits": { "maxDurationSeconds": 120, "maxUploadBytes": 10485760 },
  "consent": {
    "required": true,
    "version": "2026-11-v1",
    "status": "granted | not_granted | withdrawn",
    "grantedAt": "2026-11-18T10:00:00.000Z",
    "disclosure": { "title": "…", "body": "…", "bullets": ["…"] }
  }
}
```
`enabled=false` + `reason` ∈ `disabled` (STT_PROVIDER=none) · `not_configured` (no key) · `consent_storage_unavailable`
(consent/usage tables not migrated yet). When disabled the clients behave exactly as before (on-device dictation).
`grantedAt` only when `status=granted`. `disclosure` is always present (single source of truth for both clients).

## 4. `PUT /api/v1/ai/speech/consent` (auth)

Body `{ "granted": true|false, "version": "2026-11-v1" }` → `200` returns the `consent` object above.
`version` must equal the current version, else `422` (`fields.version`). `granted:false` withdraws (status `withdrawn`).
Append-only ledger on the server; the latest row wins.

## 5. `POST /api/v1/ai/transcribe` (multipart, auth)

Fields: `audio` (file), `language` (§1), `client` (`web|android`; logging only), `durationMs` (informational),
`transcriptHint` (legacy; new clients must **not** send it).

### Success `200`
```json
{
  "transcript": "उद्या morning 10 वाजता client meeting ठेव.",
  "language": "mr-IN",
  "detectedLanguage": "mr-IN",
  "requestedLanguage": "auto",
  "languageUncertain": false,
  "suggestedLanguage": "hi-IN",
  "possiblyIncomplete": false,
  "transcriptionProvider": "gemini",
  "transcriptionModel": "gemini-3.5-transcribe",
  "processingStatus": "completed",
  "durationMs": 6400
}
```
* `language`: legacy field = `detectedLanguage` ?? requested (if not auto) ?? `""`.
* `detectedLanguage`: present **only when reliably determined** (auto mode, one-sided marker evidence). Never a confidence number.
  Absent otherwise. **No `confidence` field is returned** (the provider gives none).
* `languageUncertain`: true when `requestedLanguage=auto` and Hindi vs Marathi (or anything else) could not be decided.
  The UI then asks the user to confirm and offers "Transcribe as मराठी / हिन्दी / English" (re-uploads the retained audio).
* `suggestedLanguage`: present when the transcript strongly looks like a different supported language than the one
  requested (e.g. user picked English but spoke Hindi → romanised Hindi). The UI offers a one-tap re-transcribe.
* `possiblyIncomplete`: true when far fewer words came back than the voiced audio length implies. The UI warns
  "Part of the recording may be missing. Check the text."
* `processingStatus`: `completed` (server STT) · `client_transcript` (legacy `transcriptHint` echo; `transcriptionProvider:"client"`).
* The old fixed `confidence: 0.9` of the hint echo is removed. Treat `confidence` as absent/optional in both clients.

### Errors (existing envelope `{error:{code,message,fields?,requestId}}`)
| Status | `code` | When | Client behaviour |
|---|---|---|---|
| 403 | `SPEECH_CONSENT_REQUIRED` | audio sent without granted consent (and no `transcriptHint`) | show the consent dialog |
| 422 | `VALIDATION_FAILED` (`fields.audio`) | empty / too short / too long / corrupt / unsupported format / too large / no speech detected | show message; keep audio for retry only if not corrupt; offer typing |
| 422 | `VALIDATION_FAILED` (`fields.language`) | unsupported language | on-device or pick another |
| 429 | `RATE_LIMITED` | per-user per-minute limit | "wait a moment", Retry |
| 429 | `SPEECH_QUOTA_EXCEEDED` | monthly usage cap | fall back to on-device/typing, no retry |
| 503 | `AI_UNAVAILABLE` | disabled, not configured, provider down/timeout/auth/model/quota | **on-device fallback**, or keep audio and offer Retry |

Never an empty `200`: unintelligible audio is a `422`, not a blank transcript. The clients must also never create a task
from an empty transcript.

### Transcript conventions (what the model is configured to produce)
Marathi/Hindi words in Devanagari; English words spoken in English stay in Latin script ("client meeting"); numbers as
digits; clock times may carry `:00`. Nothing is translated or summarised. The transcript is **always editable** before extraction.

## 6. Client flow (identical on web and Android)

1. On opening voice capture (online): `GET /ai/speech/config` (cache for the session; failure ⇒ treat as `enabled:false`).
2. Choose the **mode**:
   * **server** if `enabled` ∧ consent granted ∧ language server-capable ∧ online.
   * If `enabled` ∧ consent `not_granted|withdrawn`: show the consent dialog (server `disclosure` text, **Allow** / **Not now**).
     Allow → `PUT consent` then server mode. Not now → on-device mode.
   * Otherwise (disabled, offline, config failed, language not server-capable) → **on-device** mode.
3. **On-device mode with `auto`** is not possible: the mic stays disabled with the message "Auto-detect needs server transcription.
   Choose English, हिन्दी or मराठी to dictate on this device." It never silently recognises as English.
4. **Server mode**: record the audio (retained in memory until the user clears or the capture is saved).
   * Web with an explicit language: also run the browser recogniser for live captions (as today), and keep its text as the fallback.
     `auto`: no live captions (the language is unknown).
   * Android: **do not** run `SpeechRecognizer` and `AudioRecord` together (they fight for the microphone). Show the level meter and timer only.
5. On stop: show "Transcribing…" (disable Extract), upload, fill the editable transcript (append to existing text),
   show the detected-language chip / uncertainty / suggestion / incomplete notices from §5.
6. Failure: keep the audio, show the message, offer **Retry**, **Type instead**, and (explicit language only) the on-device text.
   `403 SPEECH_CONSENT_REQUIRED` → consent dialog; `429 SPEECH_QUOTA_EXCEEDED` → explain, no retry.
7. The transcript is passed to the **unchanged** extraction/review flow. An empty transcript never reaches extraction.
8. Settings (both clients): voice language selector, current consent status with Withdraw / Allow. Onboarding: voice language select.
9. Offline captures keep today's behaviour (text draft queued; audio-only captures are never stored for later transcription).

## 7. Heuristic fallback (`backend/src/ai/heuristic.js`) – Hindi/Marathi

Additive. English parsing is untouched. See `02-HEURISTIC-SPEC.md` for the checklist.
