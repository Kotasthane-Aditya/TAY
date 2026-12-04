# Gemini model and API verification

Done on **2026-11-18** against Google's documentation and live calls with the project's own key. Nothing was assumed from a guessed model name.
All audio used in the live checks was **computer-generated** (Gemini TTS) or silence/noise: it proves the integration works, **not** how well it recognises real speakers.

## What exists for this project
`GET /v1beta/models` with the project key returned 64 models. Audio-relevant ones:

| Model id | Methods | Notes |
|---|---|---|
| `gemini-3.5-transcribe` | `generateContent`, `countTokens` | dedicated speech-to-text, input limit 98,304 tokens |
| `gemini-3.5-transcribe-live` | `bidiGenerateContent` | streaming variant (not used) |
| `gemini-3.6-flash` (current extraction model) and other `gemini-*-flash` | `generateContent` | general models that accept audio (tried, see "Alternative") |

The dedicated model **exists and is available to this key**. Status (preview/stable) is not stated on the pages read.

## API and request shape (what the code uses)
Google documents `gemini-3.5-transcribe` for the **Interactions API**, not for `generateContent`:

```
POST https://generativelanguage.googleapis.com/v1beta/interactions        header: x-goog-api-key, Api-Revision: 2026-05-20
{ "model": "gemini-3.5-transcribe",
  "input": [ { "type": "audio", "data": "<base64>", "mime_type": "audio/wav" } ],
  "generation_config": { "transcription_config": { "language_codes": ["mr-IN"], "custom_vocabulary": ["client", "meeting", …] } } }
→ { "status": "completed", "steps": [ { "type": "model_output", "content": [ { "type": "text", "text": "…" } ] } ], "usage": { … } }
```
* Verified live: inline base64 audio works (the docs only show the Files API and link to "inline data" without an audio example, so the `type/data/mime_type` shape was confirmed by calling it).
* `generateContent` also answers for this model (returns an `audioTranscription` part) but is **not** the documented path, so it is not used.
* `Api-Revision: 2026-05-20` is accepted; it is configurable (`STT_API_REVISION`, empty omits it).
* No SDK is used: plain `fetch`, consistent with the existing Gemini provider. The key stays in a header, is non-enumerable on the object and is never logged (tested).
* Inline audio means nothing is uploaded to Google's Files API, so there is **no remote file to delete** and no local temp file either (audio lives in memory for the request).

## Formats, size, duration
| | Documented | Verified live |
|---|---|---|
| Formats | wav, mp3, aiff, aac, ogg, flac, mpeg, m4a, l16, opus, alaw, mulaw, webm | **16 kHz and 24 kHz mono 16-bit PCM WAV only** |
| Duration | up to 1 hour per request (30 min with timestamps/diarisation) | 120 s clip worked: 3,005 input tokens, 7.6 s |
| Inline payload | table says 100 MB per request | 3.84 MB worked |
| Audio tokens | 25 per second | 67 tokens for 2.7 s ≈ 25/s ✓ |

Our caps are stricter on purpose: **120 s and 10 MB**. Both clients upload 16 kHz mono WAV (3.84 MB for 120 s). Other containers are passed through best-effort and are **not verified**
(no encoder available here to produce a real webm/mp4 sample); an unreadable file comes back from Google as `400 invalid_request` and is reported to the user as "could not read that recording".

## Languages, hints, detection
* Documented: 85+ languages auto-detected, `hi-IN` and `mr-IN` listed, intra-sentence code-switching handled automatically.
* **Language hint**: `transcription_config.language_codes` (BCP-47). **Auto-detect**: omit it.
* The model does **not** return which language it detected. `detectedLanguage` is therefore derived by us from the transcript (script + marker words, `src/stt/language.js`) and reported only when the evidence is one-sided. No confidence number exists and none is invented.
* `custom_vocabulary`: up to 1,000 terms (best ≤ 100). We send ~75 common English office words.

## Behaviour found by testing (synthetic voices; provisional)
| Finding | Evidence | What we did |
|---|---|---|
| Both models transcribe Marathi, Hindi, English and mixed speech | all test clips | – |
| Prompt text next to the audio is **ignored** by the dedicated model for script (English words still transliterated) | instruction part sent, no effect | do not rely on prompts |
| With **no hint**, Hindi was sometimes written in **Latin letters** | `hi_ambig`: 1 of 3 runs romanised | custom vocabulary stabilised it (3/3 Devanagari); plus a guard: romanised Indic text → retry once with the hint the text points to |
| A **two-code** hint (`hi-IN`,`en-IN`) made it romanise Hindi every time | 3/3 | **only ever one code** is sent |
| One hint (`hi-IN`) → Devanagari | 3/3 | manual selection sends exactly one code |
| Wrong-language hint: **no translation**, text stays faithful (English picked for Hindi audio → romanised Hindi; Hindi picked for English audio → English) | 6 mismatch cases | server returns `suggestedLanguage` so the UI can offer a re-transcribe |
| English words inside Marathi/Hindi speech: **script not controllable** | same clip: auto kept "morning/client/meeting" Latin 8/8, but with an explicit `hi-IN` hint "morning" became "मॉर्निंग" 8/8; a Chrome-captured copy of a Marathi clip came back in Devanagari throughout | **open limitation** (see below) |
| Output is deterministic for identical bytes | 8 repeats → 1 distinct output | – |
| Numbers come back as digits ("पाच हजार" → 5000, "दहा" → 10:00) | many | documented convention; `:00` is ignored by the metrics |
| Silence / garbage / wrong field | silence: HTTP 200 with no usable text; garbage: HTTP 400 `invalid_request`; bad key: 400 "API key not valid"; unknown model: 404 | mapped to stable error codes; silence is rejected **before** the call by an energy check |
| **Silent content loss** on a ~120 s clip of repeated sentences with language switching: 2–4 of ~36 sentences returned, status `completed`, no error | `_long.wav` | completeness guard (`possiblyIncomplete`) from words per voiced second. On realistic 30 s single-language narratives all three languages came back complete (within ~10 % of the spoken word count) |
| Negative checks: spoken question, spoken "summarise this" (hi), Marathi question | 3 clips | transcribed verbatim, not answered, not summarised, not translated (3/3) |

### Alternative tried: general model (`gemini-3.6-flash`) with a strict transcription prompt
It obeyed the script rule better on mixed clips, but it leaked internal "thought" text and `0:00` timestamps into the output on long clips, returns no structured
guarantees, and you asked for the dedicated model. **Not used.** The provider is a small class, so a general-model engine could be added later if real recordings show the dedicated model's script handling is not good enough.

## Pricing (Google's pricing page, same day; not invented)
| | Price | Per minute (Google's estimate) |
|---|---|---|
| Audio input | $2.00 per 1M tokens | ≈ $0.003 |
| Output text (incl. thinking) | $12.00 per 1M tokens | ≈ $0.002 |
| Blended | | ≈ **$0.005 / min** |
| Free tier | "free of charge" (input and output), with its own limits | |

A 120 s recording is ≈ 3,000 audio tokens ≈ **about one cent** at the blended estimate; a 10 s task ≈ 0.1 cent. Cost scales with audio length, not with the number of words.
The romanisation retry sends the same audio once more (rare).

## Quotas and rate limits
Not listed on the pages read, and **cannot be read from the API**. Check the project's limits in Google AI Studio / Cloud Console before enabling for everyone.
Our own safeguards are configurable (`STT_*`, default: 6 recordings/min/user, 300 recordings and 120 min per user per month, 30,000 recordings and 100 h in total per month): they are protective defaults, not Google quotas.

## Privacy-relevant fact found while verifying
Google's Gemini API terms treat **unpaid** and **paid** use differently: on the unpaid tier, submitted content may be used to improve Google's products and humans may review it; on the paid tier it is not used that way
(EEA/Switzerland/UK users get the paid-tier terms everywhere). Whether the project behind this key is on the paid tier **cannot be determined from here**. This is a **go-live gate**: see `04-PRIVACY-CONSENT-COST.md` and `06-DEPLOYMENT.md`.
Sources: [Gemini API Additional Terms](https://ai.google.dev/gemini-api/terms), [pricing](https://aistudio.google.com/docs/pricing), [transcription docs](https://aistudio.google.com/docs/transcribe).
