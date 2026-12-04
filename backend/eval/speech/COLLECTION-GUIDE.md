# Recording and labelling the real evaluation set

Goal: **200 real human recordings** (40 per category) with verified reference transcripts, so accuracy can be *measured* instead of assumed.
Do not use computer-generated voices for this set.

## 1. People
* At least **10–15 different speakers**, mixing male and female voices, ages and regional accents (e.g. Pune, Mumbai, Nagpur, Kolhapur, Delhi, UP/Bihar, Marathwada).
* Everybody must **agree in writing** that their recording may be used to evaluate (not train) the product, and may be deleted on request. Record that as `consent:true`.
* Give each speaker a non-identifying ID (`S001`, `S002`…). Keep the name ↔ ID list **outside** this repository.
* Do not record real customers or real colleagues' private information: use invented names, amounts and companies.

## 2. What to say (per category, 40 each)
Natural task requests a person would really dictate, not read-aloud prose. Cover, across each category:
names · dates · times · relative dates (आज/उद्या/परवा/कल/परसों, "next Monday") · amounts (hundreds, thousands, lakh) · deadlines · urgency words
(तातडीने, लगेच, जल्दी, जरूरी, urgent) · meetings · reminders · payments/expenses (past and future) · office tasks · several tasks in one recording · hesitations and self-corrections.
Include a few deliberately **ambiguous** items (e.g. "कल क्लाइंट" with no verb) and **past-tense** items ("परवा भेटलो होतो").
Mixed categories: switch language naturally mid-sentence as you would in an office, not by translating word for word.

## 3. Conditions (spread them: record the tag in `conditions`)
| Field | Values | Mix |
|---|---|---|
| environment | `quiet`, `noisy` (street, office chatter, fan, traffic) | about 70 / 30 |
| speed | `normal`, `fast` | about 80 / 20 |
| mic | `phone`, `laptop`, `headset`, `earbuds` (free text allowed) | all of them |
Also vary distance to the microphone and, where possible, record on **different phones**.

## 4. File format
Mono WAV, 16-bit PCM, 16 kHz is preferred (what the apps upload). Phones record m4a/mp3/ogg: convert with `ffmpeg -i in.m4a -ar 16000 -ac 1 -c:a pcm_s16le out.wav`
(ffmpeg is not installed on this machine). Each clip 3–60 s. Name files `MR-0001.wav`, `HI-0001.wav`, … (prefix per category).

## 5. Labelling
1. A **native speaker who was not the speaker** listens and types `referenceTranscript` exactly as said: Devanagari for Marathi/Hindi words, **Latin script for words spoken in English**
   (e.g. `उद्या morning 10 वाजता client meeting ठेव.`), numbers as digits, light punctuation. No cleaning-up, no translation.
2. Fill `expected` from the *meaning*: `titleKeywords` (words that must appear in the task title, in the speaker's language), `date` (computed from `referenceTime`), `time`, `amount`, `priority`, `kind`.
3. A second person re-checks 20 % of the items. Disagreements are resolved by discussion and noted.
4. Run `node eval/speech/src/run.js validate eval/speech/datasets/real` until it has no errors.

## 6. Privacy of the dataset
Keep `datasets/real/` out of git (it is ignored), restrict access, delete on request or when the evaluation ends. The evaluation sends the audio to Google's Gemini API,
so use a **paid-tier** project (see `docs/multilingual-voice/04-PRIVACY-CONSENT-COST.md`) and tell speakers that.
