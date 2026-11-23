# Evaluation: what was measured, with what, and what it means

> **No real human recordings exist yet, so real-world accuracy is NOT established.** Everything below used author-written text or computer-generated speech.
> It shows the pipeline works and finds bugs; it must not be quoted as accuracy for real speakers. The 90 % target is **unmeasured**, not met and not missed.
> Framework and how to collect the 200 real samples: `backend/eval/speech/README.md` and `COLLECTION-GUIDE.md`.

## Datasets used (all provisional)
| Name | Items | What it is |
|---|---|---|
| `provisional-text` | 43 sentences (marathi 9, hindi 10, english 8, marathi-english 8, hindi-english 8) | written by the author, with expected title keywords / date / time / amount / priority, incl. 1 ambiguous and 2 past-tense items. Reference time Wed 2026-11-18 11:00 IST |
| `provisional-synthetic` | 41 clips | the same sentences spoken by Google's text-to-speech (4 voices), 16 kHz WAV (2 of 43 generations failed). Clean studio-like audio: **no accents, noise, hesitation or microphone effects** |
The dedicated model was not tuned on any of this before the first run; **after** run 1 the language analyser and the retry guard were improved using what run 1 showed (listed below), so run 2 is optimistic: the same clips were used to find and to confirm the fixes.

## A. Extraction stage alone (text → tasks), Gemini, prompt v1 vs v2 (43 sentences, reference text)
| | complete tasks | notes |
|---|---:|---|
| prompt v1 ("any language") | 42/43 = 97.7 % | the miss: an ambiguous bare "कल क्लाइंट" got a deadline without being flagged |
| **prompt v2** (Marathi/Hindi vocabulary, tense rules) | **43/43 = 100 %** (1 Gemini call fell back to the heuristic and is counted) | |
| offline heuristic (new Hindi/Marathi support) | 42/43 = 97.7 % | the miss is an English phrasing the old English parser always got wrong ("today by 5 pm" read as 18:00); the example sentences overlap with those the heuristic was developed against, so this is optimistic |
The difference between v1 and v2 is **one item**: this set is easy and small; it does not prove the prompt change matters.
(Metric definitions for "nothing extracted" on a past-tense sentence and for ambiguous items were corrected after the first run: see the README. They changed the scoring, not the code under test.)

## B. Speech-to-text on synthetic clips (41, real Gemini transcription model, auto language)
| | run 1 | run 2 (after fixes) |
|---|---:|---:|
| language ID correct / **wrong** / uncertain | 30 / **3** / 8 | **39 / 0 / 2** |
| WER mean (all) | 18.6 % | 15.5 % |
| Marathi / Hindi / English WER | 25.2 / 13.2 / 3.1 % | 17.3 / 13.2 / 3.1 % |
| Marathi-English / Hindi-English WER | 32.3 / 18.0 % | 25.1 / 18.0 % |
| Devanagari kept (not romanised) | 80.8 % | 94.2 % |
| English words kept in Latin (mixed only) | 62.2 % | 62.2 % |
| numbers (digits) preserved | 100 % | 100 % |
| date words preserved | 87.7 % | 91.2 % |
| failed transcriptions | 0 | 0 |
What run 1 showed and what was changed:
* The model **romanised Marathi** ("Uday dupari 2:30 Priya la report pathav") and the analyser called it **English**. Now: Latin text is called English only if it contains English function words; otherwise it is suspect and re-asked with the Marathi and Hindi hints, and the Devanagari answer that agrees with its hint wins.
* Genuine Marathi/Hindi sentences came back "uncertain" because the marker lists were thin (past tense, postpositions). Markers were extended.
* **Not fixed:** English words in mixed speech are still transliterated about 38 % of the time on this set (measured, see `03`). WER is also inflated by the text-to-speech voice itself and by style differences (digits vs the spelled-out reference), so absolute WER values here mean little; the *change* between runs is the useful signal.

## C. End to end (transcribed text → tasks), same 41 clips
| | run 1 | run 2 |
|---|---:|---:|
| complete tasks (every applicable field right) | 75.6 % (31/41) | **78.0 % (32/41)** |
| date | 100 % (39/39) | 100 % (39/39) |
| time | 100 % (24/24) | 100 % (24/24) |
| amount | 100 % (8/8) | 100 % (8/8) |
| priority | 100 % (7/7) | 100 % (7/7) |
| title (automatic keyword proxy) | 70.6 % | 73.5 % |
**The only failures are the title proxy.** I looked at all 9 failing items of run 2: eight are the **same word in another script** (क्लाइंट ↔ client, Priya ↔ प्रिया, डिनर ↔ dinner, GST ↔ जीएसटी, team call ↔ टीम कॉल …): the meaning is right, but the proxy demands the reference script. One was a real defect: for the bare fragment "कल client" Gemini invented the title "Client meeting / follow-up". The prompt was tightened ("use only words that were said") and the case now returns the title "client", flagged ambiguous with the default day and no invented words (checked live, one sentence; not re-scored on the full set).
So: no task had a wrong date, time, amount or priority on these synthetic clips, and titles were meaning-correct but sometimes in a different script. Both statements are about **clean synthetic speech only**.
Language-specific end-to-end (run 2): marathi 88.9 %, hindi 70.0 %, english 100 %, marathi-english 75.0 %, hindi-english 57.1 % (all title-proxy script variants).

## D. Live system tests (real backend + real Gemini, private throw-away MySQL, synthetic audio)
* HTTP API: consent required → 403; wrong consent version → 422; legacy hint echo; auto-detect on 8 clips (language correct on all 8); wrong-language picks → no translation + `suggestedLanguage`; unsupported language → 422; **negative tests** (spoken question, spoken "summarise", Marathi question) transcribed verbatim, not answered/summarised/translated (3/3); silence / garbage / empty / no audio / oversized → 422; no token → 401; withdraw consent → next upload 403; usage and the append-only consent ledger recorded in the private DB; the per-user rate limit (6/min) triggered by my own script as designed.
* **Privacy audit of the server log**: no transcript text, no audio data, no bearer tokens, no key pattern in 127 lines.
* **Real web UI** (headless Chrome, fake microphone, built app served by the backend): selector defaults to Auto and persists; consent dialog shows the server text; Allow → recording → real transcription: Hindi-English and English clips recognised; a Marathi-English clip came back with English words transliterated (the known limitation: one of that session's assertions FAILED and is reported as such); extraction ran on the transcript and opened the review screen.
* **Android emulator** (API 36, dev build against the same backend): sign-in; the new Voice screen renders (language selector with Auto default and an "On this device only" group, mic, timer `mm:ss / 02:00`, editable transcript); consent dialog with the server disclosure; Allow → `AudioRecord` recorded 16.8 s, uploaded a valid 16 kHz WAV (`client=android`), the server answered "no speech" because the **emulator microphone is silent**, and the app showed that message with "Type instead"; Settings → Preferences → "Voice input" card with consent status and Withdraw; declining consent with Auto selected shows "Auto-detect needs server transcription. Choose English, हिन्दी or मराठी…" with "Allow voice transcription" / "Type instead".
  **Not exercised on Android:** a successful transcription with real speech (the emulator has no real microphone), `SpeechRecognizer` for Marathi/Hindi, call interruption, rotation during upload, TalkBack, tablets/foldables.

## E. What is still needed to claim "works"
1. The 200 real recordings (40 per category) with native-speaker-verified transcripts: **not done, needs you**.
2. Run `transcribe`, `extract`, `report` on them and read the per-category numbers, failures and the title review CSV by hand.
3. Real Android phones and real browsers; background noise, accents and fast speech are completely untested.
4. Only then can the 90 % target be judged. Any number from this document must not be used for that.

## Reproduce
```bash
cd backend
node eval/speech/src/run.js validate eval/speech/datasets/provisional-text
GEMINI_API_KEY=… node eval/speech/src/run.js extract eval/speech/datasets/provisional-text --provider gemini
GEMINI_API_KEY=… node eval/speech/src/run.js synth   eval/speech/datasets/provisional-text eval/speech/datasets/provisional-synthetic
GEMINI_API_KEY=… node eval/speech/src/run.js transcribe eval/speech/datasets/provisional-synthetic
```
Result files from these runs are in `backend/eval/speech/results/` (git-ignored, including run 1 for comparison).
