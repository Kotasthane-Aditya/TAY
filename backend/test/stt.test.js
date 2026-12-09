import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import { errorHandler } from '../src/http/errors.js';
import { loggerOptions } from '../src/http/logger.js';
import speechRoutes from '../src/routes/speech.js';
import { AudioError, inspectAudio, parseWav, sniffAudio } from '../src/stt/audio.js';
import { analyzeTranscript, looksIncomplete, normalizeLanguage } from '../src/stt/language.js';
import { classifyHttpError, GeminiTranscriber, SttError } from '../src/stt/gemini-transcribe.js';
import { SttService } from '../src/stt/service.js';
import { DbSpeechStore, MemorySpeechStore, periodOf } from '../src/stt/store.js';
import { SPEECH_CONSENT_VERSION } from '../src/stt/consent.js';

// ---------------------------------------------------------------------------------------------------------------- helpers
function makeWav({ seconds = 2, rate = 16000, amp = 3000, channels = 1, bits = 16, format = 1, silent = false } = {}) {
  const frames = Math.round(seconds * rate);
  const data = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i++) {
    const v = silent ? 0 : Math.round(amp * Math.sin((2 * Math.PI * 220 * i) / rate) * (0.6 + 0.4 * Math.sin(i / 2000)));
    for (let c = 0; c < channels; c++) data.writeInt16LE(v, (i * channels + c) * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(format, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(bits, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function multipartBody(fields, file, { fileName = 'intake.wav', field = 'audio' } = {}) {
  const b = `----tay${Math.random().toString(16).slice(2)}`;
  const parts = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (file) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${field}"; filename="${fileName}"\r\nContent-Type: audio/wav\r\n\r\n`), file, Buffer.from('\r\n'));
  parts.push(Buffer.from(`--${b}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${b}` } };
}

const CFG = {
  provider: 'gemini', model: 'gemini-3.5-transcribe', maxDurationSeconds: 120, maxUploadBytes: 10 * 1024 * 1024, ratePerMinute: 6, maxConcurrent: 4,
  monthlyRequestsPerUser: 300, monthlySecondsPerUser: 7200, monthlyRequestsGlobal: 30000, monthlySecondsGlobal: 360000,
};

function fakeTranscriber(handler) {
  const t = { name: 'gemini', model: 'gemini-3.5-transcribe', calls: [], async transcribe(input) { t.calls.push(input); return handler(input, t.calls.length); } };
  return t;
}

function capture() {
  const lines = [];
  const mk = (level) => (obj, msg) => lines.push(JSON.stringify({ level, obj, msg }));
  return { lines, info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
}

async function build({ cfg = {}, transcriber = fakeTranscriber(async () => ({ text: 'उद्या सकाळी 10:00 वाजता बैठक आहे.' })), store = new MemorySpeechStore(), now } = {}) {
  // The app logs through real pino (same options as production) into `log.lines`, so privacy assertions see real output.
  const log = { lines: [] };
  const stt = new SttService({ cfg: { ...CFG, ...cfg }, store, transcriber: cfg.provider === 'none' ? undefined : transcriber, now });
  const app = Fastify({ logger: { ...loggerOptions({ logLevel: 'debug' }), stream: { write: (line) => log.lines.push(line) } } });
  app.setErrorHandler(errorHandler);
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 10 } });
  app.decorateRequest('auth', null);
  app.decorate('authenticate', async (req) => {
    req.auth = { userId: req.headers['x-user'] ?? 'user-1', orgId: 'org-1', user: { language: 'en-IN' }, requireOrg() { return 'org-1'; } };
  });
  await app.register(async (api) => speechRoutes(api, { stt }), { prefix: '/api/v1' });
  await app.ready();
  return { app, stt, store, transcriber, log };
}

const grant = (app, user = 'user-1') => app.inject({ method: 'PUT', url: '/api/v1/ai/speech/consent', headers: { 'x-user': user }, payload: { granted: true, version: SPEECH_CONSENT_VERSION } });
const send = (app, fields, file, headers = {}) => {
  const m = multipartBody(fields, file);
  return app.inject({ method: 'POST', url: '/api/v1/ai/transcribe', payload: m.payload, headers: { ...m.headers, ...headers } });
};
const errorOf = (res) => res.json().error;

// ------------------------------------------------------------------------------------------------------------------ audio
test('audio: sniffs containers by magic bytes', () => {
  assert.equal(sniffAudio(makeWav()).kind, 'wav');
  assert.equal(sniffAudio(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])).kind, 'webm');
  assert.equal(sniffAudio(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(12)])).kind, 'ogg');
  assert.equal(sniffAudio(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(8)])).kind, 'mp4');
  assert.equal(sniffAudio(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(12)])).kind, 'mp3');
  assert.equal(sniffAudio(Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(12)])).kind, 'flac');
  assert.equal(sniffAudio(Buffer.from('hello world, this is not audio')), null);
  assert.equal(sniffAudio(Buffer.alloc(3)), null);
});

test('audio: WAV duration, sample rate and channels are read from the headers', () => {
  const w = parseWav(makeWav({ seconds: 3, rate: 16000 }));
  assert.equal(Math.round(w.durationSec * 100) / 100, 3);
  assert.equal(w.sampleRate, 16000);
  assert.equal(w.channels, 1);
  assert.equal(parseWav(makeWav({ seconds: 1, rate: 44100, channels: 2 })).channels, 2);
});

test('audio: streaming WAV headers (data size 0 / 0xFFFFFFFF) use the bytes actually present', () => {
  for (const marker of [0, 0xffffffff]) {
    const buf = makeWav({ seconds: 2 });
    buf.writeUInt32LE(marker, 40);
    assert.equal(Math.round(parseWav(buf).durationSec), 2);
  }
});

test('audio: rejects empty, damaged, non-PCM, 8-bit, absurd and silent recordings with user-facing messages', () => {
  const opts = { maxBytes: 10 * 1024 * 1024, maxDurationSec: 120 };
  const code = (buf, o = opts) => { try { inspectAudio(buf, o); return 'ok'; } catch (e) { assert.ok(e instanceof AudioError); assert.ok(e.message.length > 10); return e.code; } };
  assert.equal(code(Buffer.alloc(0)), 'empty');
  assert.equal(code(null), 'empty');
  assert.equal(code(Buffer.from('not audio at all, just some text bytes')), 'unsupported');
  assert.equal(code(makeWav({ seconds: 0.1 })), 'too_short');
  assert.equal(code(makeWav({ seconds: 125 })), 'too_long');
  assert.equal(code(makeWav({ seconds: 121.5 })), 'ok', 'within the 2 s tolerance');
  assert.equal(code(makeWav({ seconds: 3, silent: true })), 'no_speech');
  assert.equal(code(makeWav({ seconds: 3, amp: 20 })), 'no_speech', 'near-digital silence');
  assert.equal(code(makeWav({ seconds: 3, format: 3 })), 'unsupported', 'float WAV');
  assert.equal(code(makeWav({ seconds: 3, bits: 8 })), 'unsupported');
  assert.equal(code(makeWav({ seconds: 3, rate: 4000 })), 'unsupported');
  assert.equal(code(makeWav({ seconds: 3 }).subarray(0, 30)), 'corrupt');
  assert.equal(code(makeWav({ seconds: 3 }), { ...opts, maxBytes: 1000 }), 'too_large');
});

test('audio: a quiet speaker is not rejected as silence', () => {
  const info = inspectAudio(makeWav({ seconds: 3, amp: 400 }), { maxBytes: 1e7, maxDurationSec: 120 });
  assert.ok(info.voicedSec > 1);
});

test('audio: other containers are accepted by magic bytes only (duration unknown)', () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2000, 1)]);
  const info = inspectAudio(webm, { maxBytes: 1e7, maxDurationSec: 120 });
  assert.equal(info.kind, 'webm');
  assert.equal(info.durationSec, null);
});

// -------------------------------------------------------------------------------------------------------------- language
test('language: normalisation never turns an unsupported language into English', () => {
  assert.deepEqual(normalizeLanguage(undefined), { ok: true, value: 'auto' });
  assert.deepEqual(normalizeLanguage(' AUTO '), { ok: true, value: 'auto' });
  assert.equal(normalizeLanguage('en-US').value, 'en-IN');
  assert.equal(normalizeLanguage('en').value, 'en-IN');
  assert.equal(normalizeLanguage('hi_IN').value, 'hi-IN');
  assert.equal(normalizeLanguage('mr').value, 'mr-IN');
  for (const bad of ['gu-IN', 'ta-IN', 'fr-FR', 'es-ES', 'xx', 'zh-CN']) assert.equal(normalizeLanguage(bad).ok, false, bad);
});

test('language: detection from the transcript is one-sided evidence only', () => {
  const d = (t, r = 'auto') => analyzeTranscript(t, r);
  assert.equal(d('उद्या सकाळी 10:00 वाजता बैठक आहे.').detectedLanguage, 'mr-IN');
  assert.equal(d('उद्या morning 10:00 वाजता client meeting ठेव').detectedLanguage, 'mr-IN');
  assert.equal(d('कल सुबह 10:00 बजे मीटिंग रखना।').detectedLanguage, 'hi-IN');
  assert.equal(d('कल morning 10 बजे client meeting रखना').detectedLanguage, 'hi-IN');
  assert.equal(d('परवा संध्याकाळी 5:00 सुनील सरांना भेटायचं आहे.').detectedLanguage, 'mr-IN');
  assert.equal(d('रमेशला 5000 रुपये द्यायचेत, तातडीने.').detectedLanguage, 'mr-IN', 'Marathi -यचेत ending counts as a marker');
  assert.equal(d('कल क्लाइंट को फोन करना है, बहुत जरूरी है।').detectedLanguage, 'hi-IN');
  assert.equal(d('Remind me to send the quarterly report to finance by Friday evening.').detectedLanguage, 'en-IN');
  // not enough evidence: uncertain, never a guess
  const short = d('बैठक ठेव');
  assert.equal(short.detectedLanguage, undefined);
  assert.equal(short.languageUncertain, true);
  assert.equal(d('सुनील').languageUncertain, true);
  // contradictory evidence stays uncertain
  assert.equal(d('उद्या सकाळी कल बजे आहे है').detectedLanguage, undefined);
  // two Latin words are not enough to call it English
  assert.equal(d('ok sir').detectedLanguage, undefined);
  assert.equal(d('').languageUncertain, false, 'nothing to judge');
});

test('language: romanised Hindi/Marathi is recognised, plain English and names are not', () => {
  assert.equal(analyzeTranscript('Kal client ko phone karna hai bahut zaroori hai').romanizedIndic, 'hi-IN');
  assert.equal(analyzeTranscript('Udya sakali dahा vajta meeting thev'.replace('ा', 'a')).romanizedIndic, 'mr-IN');
  assert.equal(analyzeTranscript('Send the invoice to Kal Penn before Friday').romanizedIndic, null);
  assert.equal(analyzeTranscript('Pay 5 lakh to the vendor by Friday').romanizedIndic, null, '"lakh" alone is Indian English');
  assert.equal(analyzeTranscript('उद्या morning 10 वाजता client meeting ठेव').romanizedIndic, null, 'mixed script is not romanised Indic');
});

test('language: a forced language is respected; a different-looking transcript only produces a suggestion', () => {
  assert.equal(analyzeTranscript('Kal client ko phone karna hai', 'en-IN').suggestedLanguage, 'hi-IN');
  assert.equal(analyzeTranscript('कल क्लाइंट को फोन करना है, बहुत जरूरी है', 'mr-IN').suggestedLanguage, 'hi-IN');
  assert.equal(analyzeTranscript('उद्या सकाळी 10:00 वाजता बैठक आहे', 'hi-IN').suggestedLanguage, 'mr-IN');
  assert.equal(analyzeTranscript('Remind me to send the report to finance', 'hi-IN').suggestedLanguage, 'en-IN');
  assert.equal(analyzeTranscript('उद्या सकाळी 10:00 वाजता बैठक आहे', 'mr-IN').suggestedLanguage, undefined);
  assert.equal(analyzeTranscript('उद्या सकाळी 10:00 वाजता बैठक आहे', 'mr-IN').detectedLanguage, undefined, 'forced mode never claims detection');
});

test('language: completeness guard flags transcripts far shorter than the voiced audio', () => {
  assert.equal(looksIncomplete(20, 100), true);
  assert.equal(looksIncomplete(90, 30), false);
  assert.equal(looksIncomplete(2, 5), false, 'too little audio to judge');
  assert.equal(looksIncomplete(10, undefined), false);
});

// ------------------------------------------------------------------------------------------------------------ provider
const okResponse = (text = 'नमस्कार') => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ status: 'completed', usage: { total_input_tokens: 70, total_output_tokens: 9 }, steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }) });
const errResponse = (status, body = '{}') => ({ ok: false, status, headers: new Headers(), text: async () => body });

test('provider: sends the documented Interactions request (inline audio, ONE language hint, vocabulary, key in a header)', async () => {
  let seen;
  const t = new GeminiTranscriber({ apiKey: 'sekret-key', apiRevision: '2026-05-20', fetch: async (url, init) => { seen = { url, init, body: JSON.parse(init.body) }; return okResponse('उद्या बैठक'); } });
  const audio = Buffer.from('RIFFxxxxWAVE-pretend');
  const r = await t.transcribe({ audio, mime: 'audio/wav', languageCode: 'mr-IN' });
  assert.equal(r.text, 'उद्या बैठक');
  assert.equal(seen.url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['x-goog-api-key'], 'sekret-key');
  assert.equal(seen.init.headers['Api-Revision'], '2026-05-20');
  assert.ok(!seen.url.includes('sekret-key'), 'key never in the URL');
  assert.equal(seen.body.model, 'gemini-3.5-transcribe');
  assert.deepEqual(seen.body.input, [{ type: 'audio', data: audio.toString('base64'), mime_type: 'audio/wav' }]);
  assert.deepEqual(seen.body.generation_config.transcription_config.language_codes, ['mr-IN']);
  assert.ok(seen.body.generation_config.transcription_config.custom_vocabulary.includes('client'));
  assert.ok(seen.body.generation_config.transcription_config.custom_vocabulary.length <= 100);
});

test('provider: auto mode sends no language hint; an empty revision omits the header', async () => {
  let body, headers;
  const t = new GeminiTranscriber({ apiKey: 'k', apiRevision: '', fetch: async (_u, init) => { body = JSON.parse(init.body); headers = init.headers; return okResponse(); } });
  await t.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' });
  assert.equal(body.generation_config.transcription_config.language_codes, undefined);
  assert.equal(headers['Api-Revision'], undefined);
});

test('provider: HTTP errors map to stable codes (invalid key, bad audio, unknown model, quota, server)', () => {
  assert.equal(classifyHttpError(400, '[{"error":{"message":"API key not valid. Please pass a valid API key."}}]').code, 'STT_AUTH');
  assert.equal(classifyHttpError(401, '').code, 'STT_AUTH');
  assert.equal(classifyHttpError(403, '').code, 'STT_AUTH');
  assert.equal(classifyHttpError(400, '{"error":{"message":"Request contains an invalid argument.","code":"invalid_request"}}').code, 'STT_BAD_AUDIO');
  assert.equal(classifyHttpError(404, '').code, 'STT_MODEL');
  assert.equal(classifyHttpError(429, '').code, 'STT_QUOTA');
  assert.equal(classifyHttpError(500, '').code, 'STT_PROVIDER');
  assert.equal(classifyHttpError(503, '').code, 'STT_PROVIDER');
});

test('provider: retries once on 429/5xx, not on auth/bad-audio errors', async () => {
  let calls = 0;
  const flaky = new GeminiTranscriber({ apiKey: 'k', retryDelayMs: 1, fetch: async () => (++calls === 1 ? errResponse(503) : okResponse('ठीक आहे')) });
  assert.equal((await flaky.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' })).text, 'ठीक आहे');
  assert.equal(calls, 2);
  calls = 0;
  const quota = new GeminiTranscriber({ apiKey: 'k', retryDelayMs: 1, fetch: async () => { calls++; return errResponse(429); } });
  await assert.rejects(quota.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' }), (e) => e instanceof SttError && e.code === 'STT_QUOTA');
  assert.equal(calls, 2);
  calls = 0;
  const auth = new GeminiTranscriber({ apiKey: 'k', retryDelayMs: 1, fetch: async () => { calls++; return errResponse(403); } });
  await assert.rejects(auth.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' }), (e) => e.code === 'STT_AUTH');
  assert.equal(calls, 1);
});

test('provider: a timeout aborts the request, is reported as STT_TIMEOUT and is not retried', async () => {
  let calls = 0;
  const t = new GeminiTranscriber({ apiKey: 'k', timeoutMs: 30, retryDelayMs: 1, fetch: (_u, init) => { calls++; return new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))); } });
  await assert.rejects(t.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' }), (e) => e.code === 'STT_TIMEOUT');
  assert.equal(calls, 1);
});

test('provider: network failure retries once then reports STT_NETWORK', async () => {
  let calls = 0;
  const t = new GeminiTranscriber({ apiKey: 'k', retryDelayMs: 1, fetch: async () => { calls++; throw new TypeError('fetch failed'); } });
  await assert.rejects(t.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' }), (e) => e.code === 'STT_NETWORK');
  assert.equal(calls, 2);
});

test('provider: unfinished/odd responses are errors or empty text, never a fake transcript', async () => {
  const mk = (payload) => new GeminiTranscriber({ apiKey: 'k', fetch: async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => payload }) });
  const input = { audio: Buffer.from('x'), mime: 'audio/wav' };
  await assert.rejects(mk('{"status":"failed"}').transcribe(input), (e) => e.code === 'STT_PROVIDER');
  await assert.rejects(mk('not json').transcribe(input), (e) => e.code === 'STT_PROVIDER');
  assert.equal((await mk('{"status":"completed","steps":[]}').transcribe(input)).text, '');
  assert.equal((await mk('{"status":"completed"}').transcribe(input)).text, '');
});

test('provider: the API key is not enumerable and never logged', async () => {
  const log = capture();
  const t = new GeminiTranscriber({ apiKey: 'AIza-secret-123', logger: log, fetch: async () => okResponse('गुप्त मजकूर') });
  await t.transcribe({ audio: Buffer.from('x'), mime: 'audio/wav' });
  assert.ok(!JSON.stringify(t).includes('AIza-secret-123'));
  assert.ok(!Object.keys(t).includes('apiKey'));
  const all = log.lines.join('\n');
  assert.ok(!all.includes('AIza-secret-123'));
  assert.ok(!all.includes('गुप्त मजकूर'), 'transcript text must not be logged');
});

// -------------------------------------------------------------------------------------------------------------- routes
test('config: reports disabled/not_configured/consent_storage_unavailable honestly', async () => {
  const off = await build({ cfg: { provider: 'none' } });
  let c = (await off.app.inject({ url: '/api/v1/ai/speech/config' })).json();
  assert.equal(c.enabled, false);
  assert.equal(c.reason, 'disabled');
  assert.equal(c.provider, undefined);
  assert.deepEqual(c.languages, ['auto', 'en-IN', 'hi-IN', 'mr-IN']);
  assert.equal(c.consent.version, SPEECH_CONSENT_VERSION);
  assert.ok(c.consent.disclosure.title && c.consent.disclosure.body && c.consent.disclosure.bullets.length);

  const nokey = await build({ cfg: { provider: 'gemini' }, transcriber: undefined });
  nokey.stt.transcriber = undefined;
  c = (await nokey.app.inject({ url: '/api/v1/ai/speech/config' })).json();
  assert.equal(c.reason, 'not_configured');

  const store = new MemorySpeechStore();
  store.ready = async () => false;
  const nostore = await build({ store });
  c = (await nostore.app.inject({ url: '/api/v1/ai/speech/config' })).json();
  assert.equal(c.enabled, false);
  assert.equal(c.reason, 'consent_storage_unavailable');
  assert.equal(c.consent.status, 'not_granted');
  const put = await nostore.app.inject({ method: 'PUT', url: '/api/v1/ai/speech/consent', payload: { granted: true, version: SPEECH_CONSENT_VERSION } });
  assert.equal(put.statusCode, 503, 'consent cannot be recorded without storage');

  const on = await build();
  c = (await on.app.inject({ url: '/api/v1/ai/speech/config' })).json();
  assert.equal(c.enabled, true);
  assert.equal(c.provider, 'gemini');
  assert.equal(c.model, 'gemini-3.5-transcribe');
  assert.deepEqual(c.limits, { maxDurationSeconds: 120, maxUploadBytes: 10485760 });
  assert.equal(c.consent.status, 'not_granted');
  assert.equal(c.consent.grantedAt, undefined);
  for (const x of [off, nokey, nostore, on]) await x.app.close();
});

test('consent: grant, version check, withdraw, per user, latest row wins', async () => {
  const { app } = await build();
  const put = (payload, user = 'user-1') => app.inject({ method: 'PUT', url: '/api/v1/ai/speech/consent', headers: { 'x-user': user }, payload });
  assert.equal((await put({ granted: true, version: 'old-text' })).statusCode, 422);
  assert.equal((await put({ granted: 'yes', version: SPEECH_CONSENT_VERSION })).statusCode, 422);
  assert.equal((await put({ version: SPEECH_CONSENT_VERSION })).statusCode, 422);
  const granted = (await put({ granted: true, version: SPEECH_CONSENT_VERSION })).json();
  assert.equal(granted.status, 'granted');
  assert.ok(granted.grantedAt);
  const cfg = (user) => app.inject({ url: '/api/v1/ai/speech/config', headers: { 'x-user': user } }).then((r) => r.json().consent.status);
  assert.equal(await cfg('user-1'), 'granted');
  assert.equal(await cfg('user-2'), 'not_granted');
  assert.equal((await put({ granted: false, version: SPEECH_CONSENT_VERSION })).json().status, 'withdrawn');
  assert.equal(await cfg('user-1'), 'withdrawn');
  await app.close();
});

test('consent: an older consent version no longer counts', async () => {
  const store = new MemorySpeechStore();
  await store.setConsent('user-1', { granted: true, version: '2025-01-v0' });
  const { app } = await build({ store });
  assert.equal((await app.inject({ url: '/api/v1/ai/speech/config' })).json().consent.status, 'not_granted');
  await app.close();
});

test('legacy: transcriptHint is still echoed (no confidence, no provider call) and never needs consent', async () => {
  const { app, transcriber } = await build({ cfg: { provider: 'none' } });
  const res = await send(app, { transcriptHint: ' remind me tomorrow ', language: 'en-IN', durationMs: '4200' });
  assert.equal(res.statusCode, 200);
  const b = res.json();
  assert.equal(b.transcript, 'remind me tomorrow');
  assert.equal(b.processingStatus, 'client_transcript');
  assert.equal(b.transcriptionProvider, 'client');
  assert.equal(b.durationMs, 4200);
  assert.equal('confidence' in b, false, 'no fabricated confidence');
  assert.equal(transcriber.calls.length, 0);
  // JSON body form
  const json = await app.inject({ method: 'POST', url: '/api/v1/ai/transcribe', payload: { transcriptHint: 'hello there', language: 'hi-IN' } });
  assert.equal(json.json().language, 'hi-IN');
  await app.close();
});

test('legacy: audio + hint without consent echoes the hint and never sends audio anywhere', async () => {
  const { app, transcriber } = await build();
  const res = await send(app, { transcriptHint: 'browser text', language: 'en-IN' }, makeWav());
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().processingStatus, 'client_transcript');
  assert.equal(transcriber.calls.length, 0);
  await app.close();
});

test('disabled: audio only → 503 AI_UNAVAILABLE (as before); nothing at all → 503 too', async () => {
  const { app } = await build({ cfg: { provider: 'none' } });
  const a = await send(app, { language: 'auto' }, makeWav());
  assert.equal(a.statusCode, 503);
  assert.equal(errorOf(a).code, 'AI_UNAVAILABLE');
  const n = await app.inject({ method: 'POST', url: '/api/v1/ai/transcribe', payload: {} });
  assert.equal(n.statusCode, 503);
  await app.close();
});

test('consent required: audio without consent → 403 SPEECH_CONSENT_REQUIRED and no provider call', async () => {
  const { app, transcriber } = await build();
  const res = await send(app, { language: 'auto' }, makeWav());
  assert.equal(res.statusCode, 403);
  assert.equal(errorOf(res).code, 'SPEECH_CONSENT_REQUIRED');
  assert.equal(transcriber.calls.length, 0);
  await grant(app);
  assert.equal((await send(app, { language: 'auto' }, makeWav())).statusCode, 200);
  await app.inject({ method: 'PUT', url: '/api/v1/ai/speech/consent', payload: { granted: false, version: SPEECH_CONSENT_VERSION } });
  assert.equal((await send(app, { language: 'auto' }, makeWav())).statusCode, 403, 'withdrawn consent stops server transcription');
  await app.close();
});

test('transcribe (auto): contract response, one provider call, no hint, no confidence', async () => {
  const { app, transcriber } = await build({ transcriber: fakeTranscriber(async () => ({ text: '  उद्या morning 10:00 वाजता   client meeting ठेव\n' })) });
  await grant(app);
  const res = await send(app, { language: 'auto', client: 'android', durationMs: '2000' }, makeWav({ seconds: 2 }));
  assert.equal(res.statusCode, 200, res.body);
  const b = res.json();
  assert.equal(b.transcript, 'उद्या morning 10:00 वाजता client meeting ठेव', 'whitespace tidied, nothing rewritten');
  assert.equal(b.detectedLanguage, 'mr-IN');
  assert.equal(b.language, 'mr-IN');
  assert.equal(b.requestedLanguage, 'auto');
  assert.equal(b.languageUncertain, false);
  assert.equal(b.possiblyIncomplete, false);
  assert.equal(b.transcriptionProvider, 'gemini');
  assert.equal(b.transcriptionModel, 'gemini-3.5-transcribe');
  assert.equal(b.processingStatus, 'completed');
  assert.equal(b.durationMs, 2000);
  assert.equal('confidence' in b, false);
  assert.equal(transcriber.calls.length, 1);
  assert.equal(transcriber.calls[0].languageCode, undefined);
  assert.equal(transcriber.calls[0].mime, 'audio/wav');
  await app.close();
});

test('transcribe (auto): uncertain Hindi-vs-Marathi is reported as uncertain, not guessed', async () => {
  const { app } = await build({ transcriber: fakeTranscriber(async () => ({ text: 'बैठक ठेव' })) });
  await grant(app);
  const b = (await send(app, { language: 'auto' }, makeWav())).json();
  assert.equal(b.detectedLanguage, undefined);
  assert.equal(b.languageUncertain, true);
  assert.equal(b.language, '');
  await app.close();
});

test('transcribe (manual): one language hint, never translated; en-US is English; unsupported languages are rejected, not turned into English', async () => {
  const { app, transcriber } = await build();
  await grant(app);
  for (const [sent, hint] of [['hi-IN', 'hi-IN'], ['mr-IN', 'mr-IN'], ['en-IN', 'en-IN'], ['en-US', 'en-IN'], ['mr', 'mr-IN']]) {
    transcriber.calls.length = 0;
    const res = await send(app, { language: sent }, makeWav());
    assert.equal(res.statusCode, 200, `${sent}: ${res.body}`);
    assert.equal(transcriber.calls[0].languageCode, hint);
    assert.equal(res.json().requestedLanguage, hint);
  }
  transcriber.calls.length = 0;
  for (const bad of ['gu-IN', 'ta-IN', 'fr-FR', 'xx']) {
    const res = await send(app, { language: bad }, makeWav());
    assert.equal(res.statusCode, 422, bad);
    assert.ok(errorOf(res).fields.language);
  }
  assert.equal(transcriber.calls.length, 0, 'the provider is never called for an unsupported language');
  await app.close();
});

test('romanisation guard (auto): Hindi written in Latin letters is retried once with the hint the text points to', async () => {
  const answers = ['Kal client ko phone karna hai, bahut zaroori hai.', 'कल client को फोन करना है, बहुत जरूरी है।'];
  const { app, transcriber } = await build({ transcriber: fakeTranscriber(async (_i, n) => ({ text: answers[n - 1] })) });
  await grant(app);
  const b = (await send(app, { language: 'auto' }, makeWav())).json();
  assert.equal(transcriber.calls.length, 2);
  assert.equal(transcriber.calls[0].languageCode, undefined);
  assert.equal(transcriber.calls[1].languageCode, 'hi-IN');
  assert.equal(b.transcript, answers[1]);
  assert.equal(b.detectedLanguage, 'hi-IN');
  await app.close();
});

test('romanisation guard: a retry that is still Latin (or fails) keeps the first transcript; a forced language is never retried', async () => {
  const romanised = 'Kal client ko phone karna hai, bahut zaroori hai.';
  const still = await build({ transcriber: fakeTranscriber(async () => ({ text: romanised })) });
  await grant(still.app);
  assert.equal((await send(still.app, { language: 'auto' }, makeWav())).json().transcript, romanised);
  assert.equal(still.transcriber.calls.length, 2);

  const failing = await build({ transcriber: fakeTranscriber(async (_i, n) => { if (n === 2) throw new SttError('STT_TIMEOUT', 'x'); return { text: romanised }; }) });
  await grant(failing.app);
  const r = await send(failing.app, { language: 'auto' }, makeWav());
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().transcript, romanised);

  // A forced language that does not match what was said is switched automatically (one retry with the language the text reads
  // like). A retry that is still wrong keeps the first transcript and only suggests the language.
  const forced = await build({ transcriber: fakeTranscriber(async () => ({ text: romanised })) });
  await grant(forced.app);
  const f = (await send(forced.app, { language: 'en-IN' }, makeWav())).json();
  assert.equal(forced.transcriber.calls.length, 2);
  assert.equal(forced.transcriber.calls[1].languageCode, 'hi-IN');
  assert.equal(f.suggestedLanguage, 'hi-IN');
  assert.equal(f.transcript, romanised, 'the retry was still Latin, so the first transcript is kept');
  for (const x of [still, failing, forced]) await x.app.close();
});

test('a forced language that is not what was spoken is switched automatically when the retry comes back in that language', async () => {
  const hindi = 'कल क्लाइंट को फोन करना है, बहुत जरूरी है';
  const { app, transcriber } = await build({ transcriber: fakeTranscriber(async (input) => ({ text: input.languageCode === 'hi-IN' ? hindi : 'Kal client ko phone karna hai, bahut zaroori hai.' })) });
  await grant(app);
  const r = (await send(app, { language: 'en-IN' }, makeWav())).json();
  assert.equal(transcriber.calls.length, 2);
  assert.equal(r.transcript, hindi);
  assert.equal(r.detectedLanguage, 'hi-IN');
  assert.equal(r.suggestedLanguage, undefined, 'nothing left to ask the user');
  assert.equal(r.switchedFrom, 'en-IN');
  assert.equal(r.switchedTo, 'hi-IN');
  await app.close();
});

test('invalid audio is rejected with 422 before any provider call, any usage or any rate-limit token', async () => {
  const { app, transcriber, store } = await build();
  await grant(app);
  const cases = [
    ['empty file', Buffer.alloc(0)],
    ['text bytes', Buffer.from('this is definitely not an audio file at all')],
    ['too short', makeWav({ seconds: 0.1 })],
    ['too long', makeWav({ seconds: 130 })],
    ['silence', makeWav({ seconds: 3, silent: true })],
    ['float wav', makeWav({ seconds: 3, format: 3 })],
  ];
  for (const [name, file] of cases) {
    const res = await send(app, { language: 'auto' }, file);
    assert.equal(res.statusCode, 422, name);
    assert.equal(errorOf(res).code, 'VALIDATION_FAILED', name);
    assert.ok(errorOf(res).fields.audio.length > 10, name);
  }
  assert.equal(transcriber.calls.length, 0);
  assert.equal((await store.summary('user-1', periodOf())).user.requests, 0);
  // none of those consumed the 6/min allowance
  for (let i = 0; i < 6; i++) assert.equal((await send(app, { language: 'auto' }, makeWav())).statusCode, 200);
  await app.close();
});

test('oversized uploads are refused (10 MB) with a friendly 422', async () => {
  const { app, transcriber } = await build({ cfg: { maxUploadBytes: 1024 * 1024 } });
  await grant(app);
  const res = await send(app, { language: 'auto' }, makeWav({ seconds: 60 })); // ~1.9 MB
  assert.equal(res.statusCode, 422);
  assert.match(errorOf(res).fields.audio, /too large/i);
  assert.equal(transcriber.calls.length, 0);
  await app.close();
});

test('missing audio part with STT on → 422; file under another field name is ignored', async () => {
  const { app } = await build();
  await grant(app);
  const none = await send(app, { language: 'auto' });
  assert.equal(none.statusCode, 422);
  const m = multipartBody({ language: 'auto' }, makeWav(), { field: 'file' });
  const wrong = await app.inject({ method: 'POST', url: '/api/v1/ai/transcribe', payload: m.payload, headers: m.headers });
  assert.equal(wrong.statusCode, 422);
  await app.close();
});

test('provider failures → 503 AI_UNAVAILABLE and the request is given back (no usage charged)', async () => {
  for (const code of ['STT_TIMEOUT', 'STT_NETWORK', 'STT_AUTH', 'STT_MODEL', 'STT_QUOTA', 'STT_PROVIDER']) {
    const { app, store } = await build({ transcriber: fakeTranscriber(async () => { throw new SttError(code, 'boom'); }) });
    await grant(app);
    const res = await send(app, { language: 'auto' }, makeWav());
    assert.equal(res.statusCode, 503, code);
    assert.equal(errorOf(res).code, 'AI_UNAVAILABLE', code);
    assert.ok(!JSON.stringify(res.json()).includes('boom'), 'provider details are not leaked');
    assert.equal((await store.summary('user-1', periodOf())).user.requests, 0, `${code} refunded`);
    await app.close();
  }
});

test('provider says the audio is unreadable → 422 for the user (not 503)', async () => {
  const { app } = await build({ transcriber: fakeTranscriber(async () => { throw new SttError('STT_BAD_AUDIO', 'x'); }) });
  await grant(app);
  const res = await send(app, { language: 'auto' }, makeWav());
  assert.equal(res.statusCode, 422);
  assert.ok(errorOf(res).fields.audio);
  await app.close();
});

test('unintelligible audio is a 422, never an empty 200 transcript', async () => {
  for (const text of ['', '   ', '\n']) {
    const { app } = await build({ transcriber: fakeTranscriber(async () => ({ text })) });
    await grant(app);
    const res = await send(app, { language: 'auto' }, makeWav());
    assert.equal(res.statusCode, 422);
    assert.match(errorOf(res).fields.audio, /make out any speech/i);
    await app.close();
  }
});

test('usage: successful transcription counts one request and its audio seconds', async () => {
  const { app, store } = await build();
  await grant(app);
  await send(app, { language: 'auto' }, makeWav({ seconds: 4 }));
  await send(app, { language: 'auto' }, makeWav({ seconds: 6 }));
  const s = await store.summary('user-1', periodOf());
  assert.equal(s.user.requests, 2);
  assert.equal(s.user.seconds, 10);
  await app.close();
});

test('rate limit: per user per minute (429 RATE_LIMITED), other users unaffected, window slides', async () => {
  let t = new Date('2026-11-18T10:00:00Z').getTime();
  const { app } = await build({ cfg: { ratePerMinute: 3 }, now: () => new Date(t) });
  await grant(app, 'a');
  await grant(app, 'b');
  const go = (u) => send(app, { language: 'auto' }, makeWav(), { 'x-user': u });
  for (let i = 0; i < 3; i++) assert.equal((await go('a')).statusCode, 200);
  const limited = await go('a');
  assert.equal(limited.statusCode, 429);
  assert.equal(errorOf(limited).code, 'RATE_LIMITED');
  assert.equal((await go('b')).statusCode, 200);
  t += 61_000;
  assert.equal((await go('a')).statusCode, 200);
  await app.close();
});

test('monthly quota: per-user request cap, seconds cap and global cap → 429 SPEECH_QUOTA_EXCEEDED; resets next month', async () => {
  let t = new Date('2026-11-18T10:00:00Z').getTime();
  const a = await build({ cfg: { ratePerMinute: 0, monthlyRequestsPerUser: 2 }, now: () => new Date(t) });
  await grant(a.app);
  const go = (app) => send(app, { language: 'auto' }, makeWav());
  assert.equal((await go(a.app)).statusCode, 200);
  assert.equal((await go(a.app)).statusCode, 200);
  const blocked = await go(a.app);
  assert.equal(blocked.statusCode, 429);
  assert.equal(errorOf(blocked).code, 'SPEECH_QUOTA_EXCEEDED');
  assert.equal(a.transcriber.calls.length, 2, 'blocked request never reached the provider');
  t = new Date('2026-12-01T00:00:10Z').getTime();
  assert.equal((await go(a.app)).statusCode, 200, 'a new month starts fresh');

  const b = await build({ cfg: { ratePerMinute: 0, monthlySecondsPerUser: 2 } });
  await grant(b.app);
  assert.equal((await go(b.app)).statusCode, 200);
  assert.equal(errorOf(await go(b.app)).code, 'SPEECH_QUOTA_EXCEEDED');

  const g = await build({ cfg: { ratePerMinute: 0, monthlyRequestsGlobal: 2 } });
  await grant(g.app, 'u1');
  await grant(g.app, 'u2');
  await grant(g.app, 'u3');
  const as = (u) => send(g.app, { language: 'auto' }, makeWav(), { 'x-user': u });
  assert.equal((await as('u1')).statusCode, 200);
  assert.equal((await as('u2')).statusCode, 200);
  const cap = await as('u3');
  assert.equal(cap.statusCode, 429);
  assert.match(errorOf(cap).message, /paused/i);
  for (const x of [a, b, g]) await x.app.close();
});

test('quota 0 means unlimited', async () => {
  const { app } = await build({ cfg: { ratePerMinute: 0, monthlyRequestsPerUser: 0, monthlySecondsPerUser: 0, monthlyRequestsGlobal: 0, monthlySecondsGlobal: 0 } });
  await grant(app);
  for (let i = 0; i < 12; i++) assert.equal((await send(app, { language: 'auto' }, makeWav())).statusCode, 200);
  await app.close();
});

test('concurrency: more simultaneous transcriptions than allowed get a retryable 429', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { app } = await build({ cfg: { ratePerMinute: 0, maxConcurrent: 1 }, transcriber: fakeTranscriber(async () => { await gate; return { text: 'उद्या बैठक आहे' }; }) });
  await grant(app);
  const first = send(app, { language: 'auto' }, makeWav());
  await new Promise((r) => setTimeout(r, 40));
  const second = await send(app, { language: 'auto' }, makeWav());
  assert.equal(second.statusCode, 429);
  assert.equal(errorOf(second).code, 'RATE_LIMITED');
  release();
  assert.equal((await first).statusCode, 200);
  assert.equal((await send(app, { language: 'auto' }, makeWav())).statusCode, 200, 'slot released');
  await app.close();
});

test('completeness guard: a long recording with a tiny transcript is flagged possiblyIncomplete', async () => {
  const { app } = await build({ transcriber: fakeTranscriber(async () => ({ text: 'Remind me to send the report to finance by Friday.' })) });
  await grant(app);
  const b = (await send(app, { language: 'auto' }, makeWav({ seconds: 60 }))).json();
  assert.equal(b.possiblyIncomplete, true);
  await app.close();
});

test('other containers pass through with their own mime type', async () => {
  const { app, transcriber } = await build();
  await grant(app);
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(5000, 3)]);
  const res = await send(app, { language: 'auto' }, webm);
  assert.equal(res.statusCode, 200);
  assert.equal(transcriber.calls[0].mime, 'audio/webm');
  await app.close();
});

test('privacy: logs never contain the transcript, the audio or auth headers', async () => {
  const secretText = 'गुप्त बैठक उद्या सकाळी आहे';
  const { app, log } = await build({ transcriber: fakeTranscriber(async () => ({ text: secretText })) });
  await grant(app);
  await send(app, { language: 'auto', client: 'web' }, makeWav(), { authorization: 'Bearer topsecrettoken' });
  const blob = log.lines.join('\n');
  assert.ok(blob.includes('"op":"transcribe"'), 'it does log the operation');
  assert.ok(!blob.includes('गुप्त'));
  assert.ok(!blob.includes('topsecrettoken'));
  assert.ok(!blob.includes('UklGR'), 'no base64 audio');
  await app.close();
});

test('privacy: audio is only ever held in memory (the service never touches the filesystem)', async () => {
  const fs = await import('node:fs');
  const src = ['service.js', 'audio.js', 'gemini-transcribe.js', 'store.js'].map((f) => fs.readFileSync(new URL(`../src/stt/${f}`, import.meta.url), 'utf8')).join('\n');
  assert.ok(!/from 'node:fs'|require\('fs'\)|writeFile|createWriteStream|tmpdir/.test(src));
});

// ------------------------------------------------------------------------------------------------------------ db store
test('DbSpeechStore: tables missing ⇒ not ready (feature stays off), present ⇒ ready; queries are parameterised', async () => {
  const missing = new DbSpeechStore({ query: async () => { throw Object.assign(new Error('no table'), { code: 'ER_NO_SUCH_TABLE' }); } });
  assert.equal(await missing.ready(), false);
  const seen = [];
  const present = new DbSpeechStore({ query: async (sql, params) => { seen.push([sql, params]); return [[]]; } });
  assert.equal(await present.ready(), true);
  await present.setConsent('11111111-1111-4111-8111-111111111111', { granted: true, version: 'v1' });
  const insert = seen.find(([sql]) => /INSERT INTO user_speech_consents/.test(sql));
  assert.ok(insert);
  assert.equal(insert[1][2], 'GRANTED');
  assert.ok(!insert[0].includes('11111111'), 'ids are bound, not interpolated');
  assert.deepEqual(await present.getConsent('11111111-1111-4111-8111-111111111111'), { status: 'not_granted' });
});

test('SttService is built disabled by default and needs both a key and STT_PROVIDER=gemini', async () => {
  const { createSttService } = await import('../src/stt/service.js');
  const { config } = await import('../src/config.js');
  assert.equal(config({ NODE_ENV: 'development' }).stt.provider, 'none');
  const none = createSttService({ config: config({ NODE_ENV: 'development', GEMINI_API_KEY: 'k' }), db: {}, store: new MemorySpeechStore() });
  assert.equal((await none.status()).reason, 'disabled');
  const nokey = createSttService({ config: config({ NODE_ENV: 'development', STT_PROVIDER: 'gemini' }), db: {}, store: new MemorySpeechStore() });
  assert.equal((await nokey.status()).reason, 'not_configured');
  const on = createSttService({ config: config({ NODE_ENV: 'development', STT_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }), db: {}, store: new MemorySpeechStore() });
  assert.equal((await on.status()).enabled, true);
  assert.equal(on.transcriber.model, 'gemini-3.5-transcribe');
  const cfg = config({ NODE_ENV: 'development', STT_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }).stt;
  assert.equal(cfg.maxDurationSeconds, 120);
  assert.equal(cfg.maxUploadBytes, 10 * 1024 * 1024);
});

// ---------------------------------------------------- hardening added after the first provisional (synthetic) evaluation run
test('language: Latin text with no English words is "suspect", never claimed to be English', () => {
  const a = analyzeTranscript('Uday dupari 2:30 Priya la report pathav.', 'auto');
  assert.equal(a.suspectRomanized, true);
  assert.equal(a.detectedLanguage, undefined);
  assert.equal(a.languageUncertain, true);
  assert.equal(analyzeTranscript('Remind me to send the report to finance by Friday', 'auto').detectedLanguage, 'en-IN');
  assert.equal(analyzeTranscript('Send Rahul the presentation, no rush.', 'auto').detectedLanguage, 'en-IN');
  assert.equal(analyzeTranscript('Friday GST return file', 'auto').suspectRomanized, true);
});

test('language: added Marathi/Hindi markers (past tense, postpositions) decide short sentences', () => {
  const d = (t) => analyzeTranscript(t, 'auto').detectedLanguage;
  assert.equal(d('काल टॅक्सीसाठी 400 रुपये खर्च झाले.'), 'mr-IN');
  assert.equal(d('परवा मी सुनीलला भेटलो होतो.'), 'mr-IN');
  assert.equal(d('कल मैंने कैब के लिए ₹500 खर्च किए।'), 'hi-IN');
  assert.equal(d('आज रात्री 9:00 राहुलला पेमेंट करायचंय, 5000 रुपये.'), 'mr-IN');
  assert.equal(d('आज evening 6:00 team call आहे.'), undefined, 'one marker is still not enough');
});

test('script retry: suspicious Latin output is retried with BOTH Marathi and Hindi hints; the Devanagari answer that agrees with its hint wins', async () => {
  const t = fakeTranscriber(async ({ languageCode }) => {
    if (!languageCode) return { text: 'Uday dupari 2:30 Priya la report pathav.' };
    if (languageCode === 'mr-IN') return { text: 'उद्या दुपारी 2:30 प्रियाला रिपोर्ट पाठव.' };
    return { text: 'उदय दोपहर 2:30 प्रिया ला रिपोर्ट पठाव' };
  });
  const { app } = await build({ transcriber: t });
  await grant(app);
  const b = (await send(app, { language: 'auto' }, makeWav())).json();
  assert.deepEqual(t.calls.map((c) => c.languageCode).sort(), ['hi-IN', 'mr-IN', undefined].sort());
  assert.equal(b.transcript, 'उद्या दुपारी 2:30 प्रियाला रिपोर्ट पाठव.');
  assert.equal(b.detectedLanguage, 'mr-IN');
  await app.close();
});

test('script retry: when the retries are still Latin the first result is kept and the language stays uncertain', async () => {
  const t = fakeTranscriber(async () => ({ text: 'Udaya morning client meeting kheyyo' }));
  const { app } = await build({ transcriber: t });
  await grant(app);
  const b = (await send(app, { language: 'auto' }, makeWav())).json();
  assert.equal(t.calls.length, 3);
  assert.equal(b.transcript, 'Udaya morning client meeting kheyyo');
  assert.equal(b.languageUncertain, true);
  assert.equal(b.detectedLanguage, undefined);
  await app.close();
});

test('script retry: real English (has English words) is never retried, and a forced language never triggers retries', async () => {
  const en = fakeTranscriber(async () => ({ text: 'Remind me to send the report to finance.' }));
  const a = await build({ transcriber: en });
  await grant(a.app);
  await send(a.app, { language: 'auto' }, makeWav());
  assert.equal(en.calls.length, 1);
  const forced = fakeTranscriber(async () => ({ text: 'Uday dupari 2:30 Priya la report pathav.' }));
  const b = await build({ transcriber: forced });
  await grant(b.app);
  await send(b.app, { language: 'mr-IN' }, makeWav());
  assert.equal(forced.calls.length, 1);
  for (const x of [a, b]) await x.app.close();
});
