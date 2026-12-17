// Sarvam Saaras REST and Batch speech-to-text integration.
// REST is used for clips up to 30 seconds; the Batch API is used for longer audio.
// The API key is held only in this server-side provider and is never included in logs or URLs.

export class SarvamSttError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function audioFilename(mime, index = 0) {
  const names = {
    'audio/wav': 'audio.wav',
    'audio/x-wav': 'audio.wav',
    'audio/mpeg': 'audio.mp3',
    'audio/mp3': 'audio.mp3',
    'audio/aac': 'audio.aac',
    'audio/flac': 'audio.flac',
    'audio/ogg': 'audio.ogg',
    'audio/opus': 'audio.opus',
    'audio/m4a': 'audio.m4a',
    'audio/mp4': 'audio.mp4',
    'audio/webm': 'audio.webm',
  };
  return names[mime] ?? `audio-${index + 1}.bin`;
}

export class SarvamTranscriber {
  constructor({ apiKey, model = 'saaras:v4', timeoutMs = 30000, fetch: fetchImpl, retryDelayMs = 700, logger } = {}) {
    if (!apiKey) throw new Error('SarvamTranscriber needs an API key');
    Object.defineProperty(this, 'apiKey', { value: apiKey, enumerable: false });
    this.name = 'sarvam';
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.retryDelayMs = retryDelayMs;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.logger = logger;
  }

  toJSON() {
    return { name: this.name, model: this.model };
  }

  async #request(url, init, log, operation) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let res;
      let payload = '';
      try {
        res = await this.fetch(url, { ...init, signal: controller.signal });
        payload = await res.text();
      } catch (error) {
        const timeout = controller.signal.aborted || error?.name === 'AbortError';
        log?.warn?.({ op: operation, attempt, latencyMs: Date.now() - started, reason: timeout ? 'timeout' : 'network' }, 'Sarvam STT request failed');
        if (timeout) throw new SarvamSttError('STT_TIMEOUT', 'Speech provider timed out');
        if (attempt === 1) {
          await sleep(this.retryDelayMs);
          continue;
        }
        throw new SarvamSttError('STT_NETWORK', 'Speech provider unreachable');
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) {
        let code = 'STT_PROVIDER';
        let body;
        try { body = JSON.parse(payload); } catch { body = null; }
        const providerCode = String(body?.error?.code ?? '').toLowerCase();
        if (res.status === 401 || res.status === 403 || providerCode.includes('authentication') || providerCode.includes('api_key')) code = 'STT_AUTH';
        else if (res.status === 400 || res.status === 422) code = 'STT_BAD_AUDIO';
        else if (res.status === 429) code = 'STT_QUOTA';
        else if (res.status >= 500) code = 'STT_PROVIDER';
        log?.warn?.({ op: operation, attempt, status: res.status, code, latencyMs: Date.now() - started }, 'Sarvam STT error response');
        if ((res.status === 429 || res.status >= 500) && attempt === 1) {
          await sleep(this.retryDelayMs);
          continue;
        }
        throw new SarvamSttError(code, body?.error?.message || `Speech provider answered ${res.status}`, res.status);
      }
      try { return payload ? JSON.parse(payload) : {}; }
      catch { throw new SarvamSttError('STT_PROVIDER', 'Speech provider answered with invalid JSON', res.status); }
    }
    throw new SarvamSttError('STT_PROVIDER', 'Speech provider unavailable');
  }

  async #transcribeRest({ audio, mime, languageCode, keyterms }, { log }) {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: mime }), audioFilename(mime));
    form.append('model', this.model);
    form.append('mode', 'codemix');
    if (languageCode) form.append('language_code', languageCode);
    if (keyterms?.length) form.append('keyterms', JSON.stringify(keyterms.slice(0, 50)));
    const data = await this.#request('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': this.apiKey },
      body: form,
    }, log, 'sarvam-rest');
    return { text: String(data?.transcript ?? '').trim(), languageCode: data?.language_code ?? undefined };
  }

  async #transcribeBatch({ audio, mime, languageCode, keyterms }, { log }) {
    const fileName = audioFilename(mime);
    const codec = mime === 'audio/wav' ? 'wav' : mime === 'audio/mpeg' || mime === 'audio/mp3' ? 'mp3' : mime === 'audio/m4a' || mime === 'audio/mp4' ? 'mp4' : undefined;
    const headers = { 'api-subscription-key': this.apiKey, 'content-type': 'application/json' };
    const init = await this.#request('https://api.sarvam.ai/speech-to-text/job/v1', {
      method: 'POST', headers,
      body: JSON.stringify({ job_parameters: { model: this.model, mode: 'codemix', language_code: languageCode || 'unknown', ...(codec ? { input_audio_codec: codec } : {}), ...(keyterms?.length ? { keyterms: keyterms.slice(0, 50) } : {}) } }),
    }, log, 'sarvam-batch-init');
    const jobId = init?.job_id;
    if (!jobId) throw new SarvamSttError('STT_PROVIDER', 'Batch job did not return an identifier');

    const upload = await this.#request('https://api.sarvam.ai/speech-to-text/job/v1/upload-files', {
      method: 'POST', headers,
      body: JSON.stringify({ job_id: jobId, files: [fileName] }),
    }, log, 'sarvam-batch-upload-url');
    const uploadUrl = upload?.upload_urls?.[fileName]?.file_url;
    if (!uploadUrl) throw new SarvamSttError('STT_PROVIDER', 'Batch job did not return an upload URL');
    await this.#request(uploadUrl, { method: 'PUT', headers: { 'content-type': mime }, body: audio }, log, 'sarvam-batch-upload');

    await this.#request(`https://api.sarvam.ai/speech-to-text/job/v1/${encodeURIComponent(jobId)}/start`, {
      method: 'POST', headers: { 'api-subscription-key': this.apiKey },
    }, log, 'sarvam-batch-start');

    let status;
    for (let i = 0; i < 120; i++) {
      await sleep(i === 0 ? 1000 : 5000);
      status = await this.#request(`https://api.sarvam.ai/speech-to-text/job/v1/${encodeURIComponent(jobId)}/status`, {
        method: 'GET', headers: { 'api-subscription-key': this.apiKey },
      }, log, 'sarvam-batch-status');
      if (status.job_state === 'Completed' || status.job_state === 'PartiallyCompleted' || status.job_state === 'Failed') break;
    }
    if (status?.job_state === 'Failed') throw new SarvamSttError('STT_PROVIDER', 'Batch transcription failed');
    if (status?.job_state !== 'Completed' && status?.job_state !== 'PartiallyCompleted') throw new SarvamSttError('STT_TIMEOUT', 'Batch transcription timed out');

    const outputs = (status.job_details ?? []).flatMap((detail) => (detail.outputs ?? []).map((x) => x.file_name)).filter(Boolean);
    if (!outputs.length) throw new SarvamSttError('STT_PROVIDER', 'Batch transcription returned no output');
    const downloads = await this.#request('https://api.sarvam.ai/speech-to-text/job/v1/download-files', {
      method: 'POST', headers,
      body: JSON.stringify({ job_id: jobId, files: outputs }),
    }, log, 'sarvam-batch-download-url');
    const texts = [];
    for (const fileNameOut of outputs) {
      const url = downloads?.download_urls?.[fileNameOut]?.file_url;
      if (!url) continue;
      const res = await this.fetch(url);
      if (!res.ok) throw new SarvamSttError('STT_PROVIDER', 'Could not download batch transcript');
      const result = await res.json();
      if (typeof result?.transcript === 'string') texts.push(result.transcript.trim());
    }
    return { text: texts.filter(Boolean).join('\n').trim(), languageCode: status?.language_code ?? undefined };
  }

  async transcribe({ audio, mime, languageCode, durationSec, keyterms }, { log = this.logger } = {}) {
    if (durationSec && durationSec > 30) return this.#transcribeBatch({ audio, mime, languageCode, keyterms }, { log });
    return this.#transcribeRest({ audio, mime, languageCode, keyterms }, { log });
  }
}
