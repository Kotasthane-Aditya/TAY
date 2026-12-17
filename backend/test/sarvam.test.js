import test from 'node:test';
import assert from 'node:assert/strict';
import { SarvamTranscriber, SarvamSttError } from '../src/stt/sarvam-transcribe.js';

function response(status, body) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('Sarvam REST uses saaras:v4, codemix and the subscription key header', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return response(200, { request_id: 'req-1', transcript: 'उद्या meeting आहे', language_code: 'mr-IN' });
  };
  const provider = new SarvamTranscriber({ apiKey: 'svm-secret', model: 'saaras:v4', fetch, retryDelayMs: 1 });
  const out = await provider.transcribe({ audio: Buffer.from([1, 2, 3]), mime: 'audio/wav', languageCode: 'unknown', durationSec: 10 });
  assert.equal(out.text, 'उद्या meeting आहे');
  assert.equal(out.languageCode, 'mr-IN');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.sarvam.ai/speech-to-text');
  assert.equal(calls[0].init.headers['api-subscription-key'], 'svm-secret');
  assert.equal(calls[0].init.body.get('model'), 'saaras:v4');
  assert.equal(calls[0].init.body.get('mode'), 'codemix');
});

test('Sarvam REST maps invalid audio and quota failures', async () => {
  const bad = new SarvamTranscriber({
    apiKey: 'svm-secret',
    fetch: async () => response(400, { error: { code: 'invalid_request_error', message: 'bad audio' } }),
  });
  await assert.rejects(() => bad.transcribe({ audio: Buffer.from([1]), mime: 'audio/wav', durationSec: 10 }), (error) => error instanceof SarvamSttError && error.code === 'STT_BAD_AUDIO');

  const quota = new SarvamTranscriber({
    apiKey: 'svm-secret',
    fetch: async () => response(429, { error: { code: 'rate_limit_exceeded_error', message: 'quota' } }),
  });
  await assert.rejects(() => quota.transcribe({ audio: Buffer.from([1]), mime: 'audio/wav', durationSec: 10 }), (error) => error instanceof SarvamSttError && error.code === 'STT_QUOTA');
});

test('Sarvam Batch is selected for audio longer than 30 seconds', async () => {
  let step = 0;
  const fetch = async (url, init) => {
    step++;
    if (step === 1) return response(202, { job_id: 'job-123', job_state: 'Accepted' });
    if (step === 2) return response(200, { upload_urls: { 'audio.wav': { file_url: 'https://uploads.test/audio.wav' } }, job_state: 'Accepted' });
    if (url === 'https://uploads.test/audio.wav') return new Response('', { status: 200 });
    if (step === 4) return response(200, { job_state: 'Running', job_id: 'job-123' });
    if (step === 5) return response(200, {
      job_state: 'Completed',
      job_id: 'job-123',
      job_details: [{ state: 'Success', outputs: [{ file_name: '0.json', file_id: 'out-1' }] }],
    });
    if (step === 6) return response(200, { download_urls: { '0.json': { file_url: 'https://downloads.test/0.json' } } });
    if (url === 'https://downloads.test/0.json') return response(200, { transcript: 'Long recording transcript' });
    return response(500, { error: { message: 'unexpected' } });
  };
  const provider = new SarvamTranscriber({ apiKey: 'svm-secret', fetch, retryDelayMs: 1 });
  const out = await provider.transcribe({ audio: Buffer.alloc(200), mime: 'audio/wav', languageCode: 'unknown', durationSec: 90 });
  assert.equal(out.text, 'Long recording transcript');
});
