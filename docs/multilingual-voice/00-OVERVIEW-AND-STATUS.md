# Multilingual voice input (Marathi, Hindi, English and mixed speech): overview and honest status

**Read this first.** Companion documents: `01-CONTRACT.md` (frozen API/behaviour), `02-HEURISTIC-SPEC.md`, `03-GEMINI-VERIFICATION.md`, `04-PRIVACY-CONSENT-COST.md`,
`05-EVALUATION.md`, `06-DEPLOYMENT.md`, `10-WEB-NOTES.md`, `11-ANDROID-NOTES.md`, `backend/eval/speech/README.md`.

## Bottom line
The complete pipeline is built on all three tiers (backend, web, Android) and works end to end with the real Gemini transcription model in tests.
**Accuracy for real people has NOT been measured**: no real human recordings exist yet, and the 90 % target is therefore neither met nor missed. It is *unknown*.
Nothing is deployed; the feature is OFF by default (`STT_PROVIDER=none`) and needs your approval, a database change and a paid Gemini tier to go live (see "Awaiting you").

## Why only English worked (root cause, from the code)
| Where | What it did |
|---|---|
| Web `useSpeechRecognition.ts` + `VoiceCapturePage.tsx` | When the browser supports dictation, `rec.lang` was forced to the profile language (default `en-IN`). The server call was "best effort", fire-and-forget, and its result ignored. Marathi/Hindi speech was decoded by an English recogniser. |
| Android `SpeechController.kt` | Only `SpeechRecognizer`, locked to one language (default `en-IN`); no audio was ever recorded. |
| Backend `routes/ai.js` `/ai/transcribe` | No speech-to-text at all: it discarded the audio and echoed the client's `transcriptHint` (with a fixed fake `confidence: 0.9`). |
| Backend `ai/heuristic.js` | English-only date/priority/amount rules (chrono `en`), so the offline fallback found nothing in Hindi/Marathi. |
| Gemini extraction prompt | said "any language" but had no Hindi/Marathi date, number or tense knowledge ("परवा"/"कल" are context-sensitive). |
The extraction step was *not* the main cause: Gemini already understood Devanagari text. The fault was in getting the right text from speech.

## What was built
```
speak → web/Android records audio (16 kHz mono WAV, ≤120 s) → POST /ai/transcribe → Gemini dedicated transcription model
      → transcript (original language and script, never translated) → user can edit → existing /ai/extract → existing review/save
```
* **Two separate stages** (as required): transcription returns text only; understanding is the unchanged extraction flow, now with a multilingual prompt (v2).
* **Auto-detect by default**, manual override (English / हिन्दी / मराठी), language never silently switched or translated; unsupported languages are rejected, not turned into English.
* **On-device dictation stays** as the fallback (explicit language only; `auto` is blocked on-device with a clear message).
* **Consent, quotas, rate limits, feature flag, privacy-safe logging**: see `04`. **Safe by default**: with no config change nothing changes for users.

## File-by-file inventory
**Backend** (`backend/`)
| File | Change |
|---|---|
| `src/stt/audio.js` (new) | magic-byte sniffing, strict WAV parsing (PCM16, real duration), energy analysis (silence rejected before any paid call) |
| `src/stt/gemini-transcribe.js` (new) | `gemini-3.5-transcribe` via the Interactions API: one language hint max, English-word vocabulary, timeout/retry, error classification, key never logged |
| `src/stt/language.js` (new) | language normalisation (unsupported ⇒ 422), transcript analysis: detected / uncertain / suggested language, romanised-Indic guard, completeness guard |
| `src/stt/service.js` (new) | validation → per-user rate limit → concurrency cap → monthly quota → provider → retry guards → usage accounting; legacy `transcriptHint` compatibility |
| `src/stt/store.js` (new) | consent ledger + monthly usage: in-memory store and DB store (DB store stays "not ready" until the proposed tables exist) |
| `src/stt/consent.js`, `vocabulary.js` (new) | versioned disclosure text; English loan-word vocabulary |
| `src/routes/speech.js` (new) | `POST /ai/transcribe` (moved here), `GET /ai/speech/config`, `PUT /ai/speech/consent` |
| `src/routes/ai.js`, `src/app.js`, `src/config.js` | transcribe route moved out; `auto` language mapped for extraction; service wiring; `STT_*` config; `/health` shows the speech provider |
| `src/ai/gemini.js` | extraction prompt v2 (Marathi/Hindi/mixed vocabulary, context-sensitive date words, tense rules, `[unclear]` handling, never translate, never invent) |
| `src/ai/heuristic.js` + `src/ai/indic.js` (new) | Hindi/Marathi/mixed offline fallback (dates, times, numbers, amounts, urgency, ambiguity); English path untouched |
| `eval/speech/**` (new) | evaluation framework, provisional datasets, collection guide |
| `test/stt.test.js`, `heuristic-indic.test.js`, `eval-speech.test.js` (new) | see "Tests" |
| `.env.example`, `deploy/env/backend.env.example`, `docs/04-API-SERVICE-CONTRACTS.md` | documented |

**Web** (`web/src`): `lib/voice/{languages,plan,wav,transcript}.ts` (+ tests), `store/voiceStore.ts`, `components/intake/SpeechConsentDialog.tsx`, `features/settings/VoiceInputCard.tsx`, changes to `VoiceCapturePage.tsx`, `intakeStore.ts`, `services.ts`, `contracts.ts`, mock server, Settings, Onboarding, legal text, `Select` grouping.
**Android** (`app/src/main/java/co/tay/app`): `core/voice/{AudioCodec,AudioRecorderController,SpeechConsentUi}.kt`, `feature/capture/{VoicePlan,TranscribeLogic}.kt`, changes to `CaptureViewModel/Screen`, `Apis`, DTOs, repositories, error mapping, Settings, Onboarding, legal text (+ 108 new tests).
**Proposal, not applied**: `proposals/006-speech-consent-and-usage.sql`.

## Status matrix
Legend: **Impl** implemented · **Mock** tested with mocked/stubbed services · **Synth** tested with computer-generated speech through the real Gemini model · **Real** tested with real human audio · **Hw** real phone/browser hardware · **Appr** awaiting your approval.

| Capability | Impl | Mock | Synth | Real | Hw | Notes |
|---|:-:|:-:|:-:|:-:|:-:|---|
| Server transcription endpoint, validation, limits | ✅ | ✅ 53 tests | ✅ live HTTP | ❌ | ❌ | |
| Auto language detection | ✅ | ✅ | ✅ (see `05`: partial) | ❌ | ❌ | marker-based; honest "uncertain" |
| Manual language hint, no translation | ✅ | ✅ | ✅ | ❌ | ❌ | one code only |
| Mixed-speech script policy | ✅ | ✅ | ⚠ **not reliable** | ❌ | ❌ | the model sometimes writes English words in Devanagari; see limitations |
| Negative tests (don't translate / answer / summarise) | ✅ | n/a | ✅ 3 spoken cases | ❌ | ❌ | needs real audio to mean much |
| Extraction prompt v2 (Marathi/Hindi/mixed) | ✅ | ✅ | ✅ text: 43 sentences | ❌ | ❌ | |
| Offline heuristic (Hindi/Marathi) | ✅ | ✅ 18 tests | ✅ text set | ❌ | ❌ | vocabulary unreviewed by a native speaker |
| Web: record → WAV → upload → transcript → extract | ✅ | ✅ 36 + stub e2e | ✅ real UI + real backend + fake mic (headless Chrome) | ❌ | ❌ | |
| Web: consent, selector, settings, onboarding | ✅ | ✅ | ✅ consent + persistence in real UI | ❌ | ❌ | |
| Android: AudioRecord → WAV → upload | ✅ | ✅ 108 new tests | see "Android on emulator" in `05` | ❌ | ❌ | |
| Android: consent, selector, settings, onboarding | ✅ | ✅ | see `05` | ❌ | ❌ | |
| Consent ledger + usage in the database | ✅ | ✅ | ✅ on a **private throw-away MySQL** | – | – | **Appr**: proposal 006 not applied anywhere else |
| Deploy to AWS | ❌ | | | | | **Appr** |
| 200-sample real evaluation, 90 % target | framework ✅ | ✅ | | ❌ **not done** | | needs your recordings |

## Tests
Backend `node --test test/*.test.js`: **all pass** (the suite grew from 56 to well over 130: STT audio/language/provider/service/routes/privacy, Indic heuristic, evaluation metrics).
Contract check: 79/79 client endpoints routed. Web: typecheck clean, lint 0 errors, 36 voice unit tests. Android: 502 JVM tests, 0 failures (394 existing + 108 new; independently re-run).

## Known limitations and open risks (honest list)
1. **Real-world accuracy unknown** (see top). Synthetic voices are cleaner than people; do not read the synthetic numbers as accuracy.
2. **English words inside Marathi/Hindi speech may come back in Devanagari** ("मॉर्निंग", "क्लायंट"), depending on the audio and the language hint (measured: the same sentence kept Latin 8/8 with auto but 0/8 with an explicit Hindi hint). Prompts do not control this for the dedicated model. It affects the title's script only; extraction still understands it. Options if real data shows it matters: a general-model engine, or a vocabulary-based post-normalisation (rejected for now: it would also rewrite genuinely Hindi "मीटिंग").
3. **The dedicated model sometimes romanises Hindi/Marathi** (Latin letters). Mitigated by the vocabulary, single-code hints, and a retry guard; not eliminated.
4. **Silent content loss** is possible on long audio (seen on an artificial repeated-sentence clip); a `possiblyIncomplete` warning is raised from words per voiced second, which is a heuristic.
5. **Language detection is derived from the text** (the model returns none): short utterances stay "uncertain" on purpose. Marker lists are unreviewed by native speakers and were extended after the first provisional run.
6. **No per-word "uncertain" marking**: the dedicated model cannot flag unclear words, so the "mark unclear words" requirement is only partly met (the extraction prompt handles an `[unclear]` marker if one ever appears).
7. **Formats other than WAV are not verified** against Gemini (no encoder here). Both apps send WAV.
8. **Google's data terms depend on the billing tier** (see `04`): a go-live gate I cannot check.
9. **Nothing was run on real phones, real microphones or real browsers other than headless Chrome.** Real SpeechRecognizer behaviour for Marathi/Hindi on Android devices is unverified.
10. **Privacy page wording conflicts**: the existing policy says audio is deleted within 24 hours and offline recordings are kept until uploaded; the new behaviour is "not stored by us". Reconcile before launch.
11. Offline: audio-only captures are never stored for later transcription (unchanged rule); offline use falls back to the weaker on-device recogniser.
12. Cost/latency: roughly 2.5–5 s per short clip, ≈ $0.005 per minute of audio at Google's published estimate; quota for your project is unknown.

## Awaiting you (nothing below was done without you)
1. Confirm the Gemini project is on a **paid tier** (or accept Google's unpaid-tier data terms).
2. **Approve and apply** the database proposal (`proposals/006-…sql`).
3. **Approve deployment** (`06-DEPLOYMENT.md`); the flag stays off until then.
4. **Provide the real recordings** and verified transcripts (`backend/eval/speech/COLLECTION-GUIDE.md`, 200 samples) so accuracy can be measured. Then I can report real numbers, including a failure to hit 90 %.
5. Decide the privacy-policy wording.
6. Test on real Android phones and browsers.
