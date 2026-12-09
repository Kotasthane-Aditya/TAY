// Server-side speech-to-text orchestration (docs/multilingual-voice/01-CONTRACT.md).
//
//   validate language + audio → per-user rate limit → concurrency cap → monthly quota → provider call
//   → (romanisation guard) → transcript analysis → usage accounting → response
//
// Speech recognition and task understanding are separate stages: this service only returns text. The existing
// /ai/extract flow is untouched and is what turns the (user-reviewed) transcript into tasks.
//
// Privacy: audio is held in memory only, sent inline to the provider and dropped. Logs carry sizes, timings, the
// requested language and an outcome; never audio, transcripts or tokens.
import { fail } from '../http/errors.js';
import { AudioError, inspectAudio } from './audio.js';
import { SPEECH_CONSENT_VERSION, SPEECH_DISCLOSURE } from './consent.js';
import { GeminiTranscriber, SttError } from './gemini-transcribe.js';
import { analyzeTranscript, looksIncomplete, normalizeLanguage, SERVER_LANGUAGES } from './language.js';
import { DbSpeechStore, periodOf } from './store.js';

const UNAVAILABLE = 'Speech transcription is unavailable right now. Type or edit the transcript.';
const NO_SPEECH = 'We could not make out any speech in that recording. Move closer to the microphone and try again, or type the task instead.';
const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

export class SttService {
  /**
   * @param {{ cfg: object, store: object, transcriber?: object, log?: object, now?: () => Date }} o
   * cfg is config().stt
   */
  constructor({ cfg, store, transcriber, log, now = () => new Date() }) {
    this.cfg = cfg;
    this.store = store;
    this.transcriber = transcriber;
    this.log = log;
    this.now = now;
    this.recent = new Map(); // userId -> timestamps (ms) of recent transcriptions (per-user rate limit, per process)
    this.inflight = 0;
  }

  get provider() {
    return this.transcriber?.name ?? 'none';
  }

  /** { enabled, reason } where reason ∈ disabled | not_configured | consent_storage_unavailable */
  async status() {
    if (this.cfg.provider !== 'gemini') return { enabled: false, reason: 'disabled' };
    if (!this.transcriber) return { enabled: false, reason: 'not_configured' };
    if (!(await this.store.ready())) return { enabled: false, reason: 'consent_storage_unavailable' };
    return { enabled: true, reason: null };
  }

  async consentView(userId, ready = true) {
    const stored = ready ? await this.store.getConsent(userId) : { status: 'not_granted' };
    const current = stored.status === 'granted' && stored.version === SPEECH_CONSENT_VERSION;
    const status = current ? 'granted' : stored.status === 'withdrawn' ? 'withdrawn' : 'not_granted';
    return {
      required: true,
      version: SPEECH_CONSENT_VERSION,
      status,
      ...(status === 'granted' ? { grantedAt: stored.grantedAt } : {}),
      disclosure: SPEECH_DISCLOSURE,
    };
  }

  async config(auth) {
    const st = await this.status();
    return {
      enabled: st.enabled,
      reason: st.reason,
      ...(st.enabled ? { provider: this.provider, model: this.transcriber.model } : {}),
      languages: SERVER_LANGUAGES,
      limits: { maxDurationSeconds: this.cfg.maxDurationSeconds, maxUploadBytes: this.cfg.maxUploadBytes },
      consent: await this.consentView(auth.userId, st.enabled || st.reason !== 'consent_storage_unavailable'),
    };
  }

  async setConsent(auth, { granted, version }) {
    if (version !== SPEECH_CONSENT_VERSION) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { version: 'This consent text is out of date. Reload and try again.' } });
    const st = await this.status();
    if (!st.enabled) fail(503, 'AI_UNAVAILABLE', UNAVAILABLE);
    await this.store.setConsent(auth.userId, { granted: !!granted, version });
    this.log?.info?.({ op: 'speech-consent', granted: !!granted, version }, 'speech consent recorded');
    return this.consentView(auth.userId);
  }

  #rateLimit(userId) {
    const limit = this.cfg.ratePerMinute;
    if (!(limit > 0)) return;
    const now = this.now().getTime();
    const stamps = (this.recent.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (stamps.length >= limit) {
      this.recent.set(userId, stamps);
      fail(429, 'RATE_LIMITED', 'Too many recordings in a row. Please wait a minute and try again.');
    }
    stamps.push(now);
    this.recent.set(userId, stamps);
    if (this.recent.size > 5000) for (const [k, v] of this.recent) if (!v.some((t) => now - t < 60_000)) this.recent.delete(k);
  }

  /**
   * Entry point for POST /ai/transcribe.
   * @param {object} auth request.auth
   * @param {{ audio?: Buffer, language?: string, client?: string, durationMs?: number, hint?: string, log?: object }} req
   */
  async handle(auth, { audio, language, client, durationMs, hint, log = this.log }) {
    const hasHint = typeof hint === 'string' && hint.trim().length > 0;
    const legacy = () => this.#echo(auth, { hint: hint.trim(), language, durationMs });
    const st = await this.status();
    if (!audio) {
      if (hasHint) return legacy();
      if (st.enabled) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { audio: 'Record or attach audio to transcribe.' } });
      fail(503, 'AI_UNAVAILABLE', 'Speech service unavailable. Type or edit the transcript.');
    }
    if (audio.length === 0) {
      if (hasHint) return legacy();
      fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { audio: 'The recording is empty. Record again or type the task instead.' } });
    }
    // Audio is present. Without a working, consented server pipeline the legacy client transcript is echoed when given.
    if (!st.enabled) {
      if (hasHint) return legacy();
      fail(503, 'AI_UNAVAILABLE', 'Speech service unavailable. Type or edit the transcript.');
    }
    const consent = await this.consentView(auth.userId);
    if (consent.status !== 'granted') {
      if (hasHint) return legacy();
      fail(403, 'SPEECH_CONSENT_REQUIRED', 'Allow voice transcription to send recordings to Google for transcription, or type instead.');
    }
    return this.#transcribe(auth, { audio, language, client, durationMs, log });
  }

  #echo(auth, { hint, language, durationMs }) {
    const d = Number(durationMs);
    const lang = typeof language === 'string' && language ? language : (auth.user?.language ?? 'en-IN');
    return {
      transcript: hint,
      language: lang,
      requestedLanguage: lang,
      transcriptionProvider: 'client',
      transcriptionModel: '',
      processingStatus: 'client_transcript',
      durationMs: Number.isFinite(d) && d > 0 ? Math.round(d) : 0,
    };
  }

  async #transcribe(auth, { audio, language, client, durationMs, log }) {
    const lang = normalizeLanguage(language);
    if (!lang.ok) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { language: 'Voice transcription supports Auto, English, Hindi and Marathi.' } });
    const requested = lang.value;

    let info;
    try {
      info = inspectAudio(audio, { maxBytes: this.cfg.maxUploadBytes, maxDurationSec: this.cfg.maxDurationSeconds });
    } catch (error) {
      if (error instanceof AudioError) {
        log?.info?.({ op: 'transcribe', client, requested, outcome: `rejected_${error.code}`, bytes: audio.length }, 'transcribe rejected');
        fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { audio: error.message } });
      }
      throw error;
    }

    this.#rateLimit(auth.userId);
    if (this.inflight >= this.cfg.maxConcurrent) fail(429, 'RATE_LIMITED', 'The speech service is busy. Please try again in a few seconds.');
    const period = periodOf(this.now());
    const hit = await this.store.reserve(auth.userId, period, this.cfg);
    if (hit) {
      log?.warn?.({ op: 'transcribe', client, requested, outcome: 'quota', cap: hit }, 'speech quota reached');
      fail(429, 'SPEECH_QUOTA_EXCEEDED', hit.startsWith('user') ? 'You have reached this month’s voice transcription limit. Type your tasks instead, or try again next month.' : 'Voice transcription is paused for this month. Type your tasks instead.');
    }

    this.inflight += 1;
    const started = Date.now();
    let retried = false;
    try {
      const languageCode = requested === 'auto' ? undefined : requested;
      let { text } = await this.transcriber.transcribe({ audio, mime: info.mime, languageCode }, { log });
      text = clean(text);
      if (!text) {
        log?.info?.({ op: 'transcribe', client, requested, outcome: 'no_speech', bytes: info.bytes }, 'no speech recognised');
        fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { audio: NO_SPEECH } });
      }
      let analysis = analyzeTranscript(text, requested);
      // Known model quirk: without a hint it sometimes writes Hindi/Marathi in Latin letters. When the text itself points at one
      // language, ask again with that hint; when it only looks suspicious (Latin letters, no English words), try both Hindi and
      // Marathi. A retry is kept only if it really came back in Devanagari.
      if (requested === 'auto' && (analysis.romanizedIndic || analysis.suspectRomanized)) {
        const hints = analysis.romanizedIndic ? [analysis.romanizedIndic] : ['mr-IN', 'hi-IN'];
        retried = true;
        const attempts = await Promise.allSettled(hints.map((h) => this.transcriber.transcribe({ audio, mime: info.mime, languageCode: h }, { log })));
        const usable = attempts
          .map((r, i) => ({ hint: hints[i], text: r.status === 'fulfilled' ? clean(r.value.text) : '' }))
          .filter((c) => c.text && /\p{Script=Devanagari}/u.test(c.text))
          .map((c) => ({ ...c, analysis: analyzeTranscript(c.text, 'auto') }));
        for (const r of attempts) if (r.status === 'rejected') log?.warn?.({ op: 'transcribe', code: r.reason?.code, outcome: 'retry_failed' }, 'script retry failed');
        // Prefer a retry whose own wording agrees with the hint that produced it; otherwise a lone usable retry.
        const pick = usable.find((c) => c.analysis.detectedLanguage === c.hint) ?? (usable.length === 1 ? usable[0] : undefined);
        if (pick) {
          text = pick.text;
          analysis = analyzeTranscript(text, requested);
        }
      }
      // The chosen language does not match what was actually said (e.g. English selected, Hindi spoken): switch automatically
      // instead of asking. Transcribe again with the language the text reads like and keep that result only if it really
      // reads like it; otherwise keep the first transcript and leave the suggestion for the client to show.
      let switchedTo;
      if (requested !== 'auto' && analysis.suggestedLanguage) {
        const target = analysis.suggestedLanguage;
        retried = true;
        try {
          const second = await this.transcriber.transcribe({ audio, mime: info.mime, languageCode: target }, { log });
          const secondText = clean(second.text);
          if (secondText) {
            const check = analyzeTranscript(secondText, target);
            if (!check.suggestedLanguage && (target === 'en-IN' || check.hasDevanagari)) {
              text = secondText;
              analysis = { ...check, detectedLanguage: target, languageUncertain: false };
              switchedTo = target;
            }
          }
        } catch (error) {
          log?.warn?.({ op: 'transcribe', code: error?.code, outcome: 'switch_failed' }, 'language switch retry failed');
        }
      }
      const seconds = info.durationSec ?? (Number(durationMs) > 0 ? Number(durationMs) / 1000 : 0);
      await this.store.commit(auth.userId, period, seconds);
      const response = {
        transcript: text,
        language: analysis.detectedLanguage ?? (requested !== 'auto' ? requested : ''),
        ...(analysis.detectedLanguage ? { detectedLanguage: analysis.detectedLanguage } : {}),
        requestedLanguage: requested,
        ...(switchedTo ? { switchedFrom: requested, switchedTo } : {}),
        languageUncertain: analysis.languageUncertain,
        ...(analysis.suggestedLanguage ? { suggestedLanguage: analysis.suggestedLanguage } : {}),
        possiblyIncomplete: looksIncomplete(analysis.words, info.voicedSec),
        transcriptionProvider: this.provider,
        transcriptionModel: this.transcriber.model,
        processingStatus: 'completed',
        durationMs: Math.round(seconds * 1000),
      };
      log?.info?.({
        op: 'transcribe', client, requested, outcome: 'ok', model: this.transcriber.model, bytes: info.bytes, audioMs: response.durationMs,
        words: analysis.words, detected: response.detectedLanguage ?? null, uncertain: response.languageUncertain, suggested: response.suggestedLanguage ?? null,
        incomplete: response.possiblyIncomplete, retried, latencyMs: Date.now() - started,
      }, 'transcribed');
      return response;
    } catch (error) {
      if (error instanceof SttError) {
        // Not the user's fault: give the request back so a provider outage does not eat the monthly allowance.
        await this.store.refund(auth.userId, period).catch(() => {});
        log?.warn?.({ op: 'transcribe', client, requested, outcome: 'provider_error', code: error.code, status: error.status, latencyMs: Date.now() - started }, 'transcribe failed');
        if (error.code === 'STT_BAD_AUDIO') fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { audio: 'We could not read that recording. Record again or type the task instead.' } });
        fail(503, 'AI_UNAVAILABLE', UNAVAILABLE);
      }
      throw error;
    } finally {
      this.inflight -= 1;
    }
  }
}

/** Builds the service from config().stt. `store` and `fetch` can be injected for tests. */
export function createSttService({ config, db, logger, fetch, store }) {
  const cfg = config.stt;
  const transcriber =
    cfg.provider === 'gemini' && cfg.geminiApiKey
      ? new GeminiTranscriber({ apiKey: cfg.geminiApiKey, model: cfg.model, apiRevision: cfg.apiRevision, timeoutMs: cfg.timeoutMs, fetch, logger })
      : undefined;
  return new SttService({ cfg, store: store ?? new DbSpeechStore(db, { logger }), transcriber, log: logger });
}
