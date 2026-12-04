// Google's dedicated speech-to-text model (gemini-3.5-transcribe) through the Interactions API:
//   POST https://generativelanguage.googleapis.com/v1beta/interactions
//   { model, input:[{type:'audio', data:<base64>, mime_type}],
//     generation_config:{ transcription_config:{ language_codes?:[one BCP-47 code], custom_vocabulary?:[…] } } }
//   → { status:'completed', steps:[{type:'model_output', content:[{type:'text', text}]}], usage:{…} }
// Verified against the live API (see docs/multilingual-voice/03-GEMINI-VERIFICATION.md). The older generateContent shape also
// answers for this model but is not what Google documents for it, so it is not used.
//
// Audio goes inline as base64 (no Files API upload), so nothing is left on Google's side to delete and nothing is written
// to local disk. Logging: operation, model, HTTP status, latency, sizes. Never the key, the audio or the text.
import { ENGLISH_VOCABULARY } from './vocabulary.js';

export const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export class SttError extends Error {
  /** @param code STT_TIMEOUT | STT_NETWORK | STT_AUTH | STT_MODEL | STT_QUOTA | STT_BAD_AUDIO | STT_PROVIDER | STT_EMPTY */
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Maps a Google error response to an SttError. Exported for tests. */
export function classifyHttpError(status, bodyText) {
  const text = String(bodyText ?? '').toLowerCase();
  if (status === 401 || status === 403) return new SttError('STT_AUTH', 'Speech provider rejected the credentials', status);
  if (status === 400 && /api key|api_key|credential/.test(text)) return new SttError('STT_AUTH', 'Speech provider rejected the credentials', status);
  if (status === 400 || status === 422) return new SttError('STT_BAD_AUDIO', 'Speech provider could not read the audio', status);
  if (status === 404) return new SttError('STT_MODEL', 'Speech model not available', status);
  if (status === 429) return new SttError('STT_QUOTA', 'Speech provider quota or rate limit reached', status);
  return new SttError('STT_PROVIDER', `Speech provider answered ${status}`, status);
}

export class GeminiTranscriber {
  constructor({ apiKey, model = 'gemini-3.5-transcribe', apiRevision = '', timeoutMs = 30000, fetch: fetchImpl, retryDelayMs = 700, vocabulary = ENGLISH_VOCABULARY, logger } = {}) {
    if (!apiKey) throw new Error('GeminiTranscriber needs an API key');
    // Non-enumerable so the key never shows up when this object is logged or serialised.
    Object.defineProperty(this, 'apiKey', { value: apiKey, enumerable: false });
    this.name = 'gemini';
    this.model = model;
    this.apiRevision = apiRevision;
    this.timeoutMs = timeoutMs;
    this.retryDelayMs = retryDelayMs;
    this.vocabulary = vocabulary;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.logger = logger;
  }

  toJSON() {
    return { name: this.name, model: this.model };
  }

  /**
   * @param {{ audio: Buffer, mime: string, languageCode?: string }} input one hint at most: two codes make the model romanise Hindi
   * @returns {Promise<{ text: string, latencyMs: number, inputTokens?: number, outputTokens?: number }>}
   */
  async transcribe({ audio, mime, languageCode }, { log = this.logger } = {}) {
    const body = JSON.stringify({
      model: this.model,
      input: [{ type: 'audio', data: audio.toString('base64'), mime_type: mime }],
      generation_config: {
        transcription_config: { ...(languageCode ? { language_codes: [languageCode] } : {}), ...(this.vocabulary.length ? { custom_vocabulary: this.vocabulary } : {}) },
      },
    });
    const headers = { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey, ...(this.apiRevision ? { 'Api-Revision': this.apiRevision } : {}) };
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let res;
      let payload = '';
      try {
        res = await this.fetch(ENDPOINT, { method: 'POST', headers, body, signal: controller.signal });
        payload = await res.text();
      } catch (error) {
        const timeout = controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError';
        log?.warn?.({ op: 'stt', model: this.model, attempt, latencyMs: Date.now() - started, reason: timeout ? 'timeout' : 'network' }, 'speech request failed');
        // A timeout is not retried: the user is waiting and the clip may already be billed.
        if (timeout) throw new SttError('STT_TIMEOUT', 'Speech provider timed out');
        if (attempt === 1) {
          await sleep(this.retryDelayMs);
          continue;
        }
        throw new SttError('STT_NETWORK', 'Speech provider unreachable');
      } finally {
        clearTimeout(timer);
      }
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const err = classifyHttpError(res.status, payload);
        log?.warn?.({ op: 'stt', model: this.model, attempt, status: res.status, code: err.code, latencyMs }, 'speech error response');
        if ((err.code === 'STT_QUOTA' || err.code === 'STT_PROVIDER') && attempt === 1) {
          const retryAfter = Number(res.headers?.get?.('retry-after'));
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 3000) : this.retryDelayMs);
          continue;
        }
        throw err;
      }
      let data;
      try {
        data = JSON.parse(payload);
      } catch {
        throw new SttError('STT_PROVIDER', 'Speech provider answered with invalid JSON');
      }
      if (data?.status && data.status !== 'completed') throw new SttError('STT_PROVIDER', `Speech interaction ended as ${data.status}`);
      const text = (data?.steps ?? [])
        .filter((s) => s?.type === 'model_output' || Array.isArray(s?.content))
        .flatMap((s) => s.content ?? [])
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join(' ');
      log?.info?.({ op: 'stt', model: this.model, attempt, status: res.status, latencyMs, inputTokens: data?.usage?.total_input_tokens, outputTokens: data?.usage?.total_output_tokens }, 'speech ok');
      return { text, latencyMs, inputTokens: data?.usage?.total_input_tokens, outputTokens: data?.usage?.total_output_tokens };
    }
    throw new SttError('STT_PROVIDER', 'Speech provider unavailable');
  }
}
