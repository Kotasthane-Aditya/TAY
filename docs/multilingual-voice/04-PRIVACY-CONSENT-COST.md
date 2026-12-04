# Privacy, consent and cost controls

## What leaves the device, and when
Only with server transcription **enabled** (`STT_PROVIDER=gemini`) **and** the user's consent: the recording the user made, sent over HTTPS to *your* API, which forwards it to Google's Gemini service and returns text.
Nothing is sent while the user records; the upload happens when they stop. With the flag off, or consent missing/withdrawn, no audio leaves the device (clients use on-device dictation or typing).

| Data | Where it goes | Kept? |
|---|---|---|
| Audio | client → your API (memory) → Google (inline) | **Not stored by us**: never written to disk, no temp file, dropped when the request ends. No remote file is created at Google (inline upload), so there is nothing to delete there. Google's own retention follows its terms (see below) |
| Transcript | returned to the client only | **Not logged, not stored by the transcribe endpoint.** (Extraction later stores text exactly as it does today for typed input) |
| Logs | structured line per request | operation, client, requested language, outcome, byte size, audio length, word **count**, latency. No audio, no transcript, no tokens (tested; also audited on the live e2e log) |
| Usage counters | `speech_usage` | requests and audio-seconds per user per month. No content |
| Consent | `user_speech_consents` | append-only: who, which text version, granted/withdrawn, when |

## ⚠ Go-live gate: the Gemini project must be on a PAID tier
Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms): on the **unpaid** tier, submitted content may be used to improve Google's products and **may be read by human reviewers**; on the **paid** tier it is not used that way.
I could not determine from here which tier your key's project is on. **Do not enable `STT_PROVIDER=gemini` for real users until you have confirmed the project has billing enabled** and read the current terms. The disclosure users see says "Google processes the audio under its Gemini API terms": it is true, but it is only as protective as the tier you are on. Your own privacy policy
(web `legal.tsx`, Android `LegalContent.kt`) also still says raw audio is deleted within 24 hours and that offline recordings are kept until uploaded; one sentence about Gemini was added to each. **Someone who owns the policy should reconcile the wording**; I did not rewrite legal text.

## Consent
* The disclosure text lives on the server (`src/stt/consent.js`) and is versioned (`2026-11-v1`). Both clients render the same text from `GET /ai/speech/config`.
* Changing the text means bumping the version: everyone is asked again; an older consent no longer counts (tested).
* The dialog appears on first use of the microphone (and on a `403 SPEECH_CONSENT_REQUIRED`). "Not now" keeps dictation on the device. Withdrawal is in Settings (both clients) and takes effect immediately (tested live: next upload → 403).
* The server enforces consent: audio without a current granted consent is refused with 403 and never forwarded. A legacy `transcriptHint` is only echoed back; nothing goes to Google.
* Consent is **not** a browser flag: it is an append-only server ledger (history of agree/withdraw is preserved).

### Database change: proposal only, not applied anywhere
`proposals/006-speech-consent-and-usage.sql` adds two tables (`user_speech_consents`, `speech_usage`), additive and MySQL-5.5-compatible like the existing migrations. It is **deliberately not** in `backend/db/migrations/`, so no deploy or `npm run db:migrate` can apply it by accident.
Until the tables exist the API reports `consent_storage_unavailable` and the whole feature stays off (tested). I applied the proposal only to a **throw-away private MySQL** for the end-to-end run. Your `tay_local` database, your `.env` and the live AWS database were not touched.
To approve: review the SQL → copy it to `backend/db/migrations/006_speech_consent_and_usage.sql` → run the migration as part of the deployment (see `06-DEPLOYMENT.md`).

## Cost and abuse controls (all configurable, all tested)
| Control | Setting (default) | Behaviour |
|---|---|---|
| Feature flag | `STT_PROVIDER` (`none`) | `none` ⇒ endpoint behaves as before; text capture is never affected |
| Upload size | `STT_MAX_UPLOAD_MB` (10) | refused with a friendly 422 |
| Duration | `STT_MAX_DURATION_SECONDS` (120) | WAV duration read from the header (+2 s tolerance); clients also auto-stop at 120 s |
| Per-user rate | `STT_RATE_PER_MINUTE` (6) | 429 `RATE_LIMITED` (invalid/rejected uploads do not consume it) |
| Concurrency | `STT_MAX_CONCURRENT` (4) | 429 when busy (audio buffers are in memory) |
| Monthly per user | `STT_MONTHLY_REQUESTS_PER_USER` (300), `STT_MONTHLY_SECONDS_PER_USER` (7200) | 429 `SPEECH_QUOTA_EXCEEDED`, resets each calendar month (UTC) |
| Monthly total (spending cap) | `STT_MONTHLY_REQUESTS_GLOBAL` (30000), `STT_MONTHLY_SECONDS_GLOBAL` (360000) | 429 "paused for this month" |
| Provider outage | – | the request is **given back** (not counted) |
| Silence | – | rejected before calling Google (no cost) |
`0` means unlimited. These defaults are protective guesses, not Google quotas and not a price: at Google's blended estimate of ≈ $0.005/min, 100 h ≈ $30. Adjust them to your budget.
The global caps are checked per request in the database, so they hold across several API processes; the per-minute limiter is in memory per process (like the existing rate limiter).
