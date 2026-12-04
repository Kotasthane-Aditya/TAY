# Deployment: nothing here has been deployed

The live backend (tay.co.in on AWS), its database, its configuration and every user's settings are **untouched**. This is the order to follow, each step needing your explicit approval.

## Safety property
With no configuration change the new backend code behaves like the old one: `STT_PROVIDER` defaults to `none`, `/ai/transcribe` keeps echoing a client transcript, and typed capture is untouched. The two new endpoints only report "disabled".
So step 2 below is safe to do on its own.

## Order
1. **Decide / confirm** (you):
   * the Gemini project is on a **paid, billing-enabled tier** (see `04-PRIVACY-CONSENT-COST.md`): required;
   * the project's quota is enough (check in AI Studio / Cloud Console);
   * the monthly safeguard numbers suit your budget;
   * the privacy policy wording is reconciled (the old "audio deleted within 24 hours" sentences).
2. **Backend code deploy** (flag still off): ship `backend/` as usual (`deploy/scripts`, systemd restart). No migration, no new env var needed. Smoke test: `GET /health` shows `"speech":{"provider":"none"}`; `GET /api/v1/ai/speech/config` (authenticated) shows `enabled:false, reason:"disabled"`.
3. **Approve and apply the database change**: copy `docs/multilingual-voice/proposals/006-speech-consent-and-usage.sql` to `backend/db/migrations/006_speech_consent_and_usage.sql` and run `npm run db:migrate` on RDS (take a snapshot first; the change is additive: two new tables, no existing table touched).
4. **Turn the feature on** in `/etc/tay/backend.env`: `STT_PROVIDER=gemini` (the existing `GEMINI_API_KEY` is reused; the key is never sent to clients), optionally tune the `STT_*` limits, restart the API. `GET /ai/speech/config` now says `enabled:true`.
   Try it yourself first (your own account) before announcing.
5. **Release the web update** (`web/`, built with `VITE_API_BASE_URL` as before).
6. **Release the Android update**. The old app keeps working (it ignores the new endpoints). The app already points at `https://tay.co.in/api/v1`.
   Backend before clients: clients treat a failed/disabled config as "server transcription off", so a client released early is harmless.
7. **Monitor** (first days): log lines with `"op":"transcribe"`: `outcome` mix (`ok`, `rejected_*`, `no_speech`, `provider_error`, `quota`), `latencyMs`, `retried` (romanisation retries), `uncertain`/`suggested`/`incomplete` rates, 503 rate; Google's usage page for spend; `speech_usage` for per-month totals.

## Rollback
Set `STT_PROVIDER=none` and restart: clients fall back to on-device dictation immediately; nothing else needs undoing. The tables can stay.

## Compatibility
Old web/Android builds call `/ai/transcribe` only with `transcriptHint` (old web) or not at all (old Android): both still work. A stale cached web build that sends audio **and** a hint will, once enabled and consented, be transcribed for real (wasting a little quota) but the result is ignored by that old client.

## Before the first real-user week
* Collect the real recordings and run `backend/eval/speech` (`05-EVALUATION.md`): until then, accuracy for real speakers is **unknown**.
* Test on real Android phones and the browsers you support (nothing was run on real hardware).
