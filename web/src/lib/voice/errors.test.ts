import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyTranscribeError, consentDeclinedMessage, MAX_RECORDING_MS, noSpeechMessage, offlineTranscribeMessage } from './errors.ts'

test('classify: consent / quota / rate limit', () => {
  const c = classifyTranscribeError({ code: 'SPEECH_CONSENT_REQUIRED', status: 403 }, 'the expense')
  assert.deepEqual([c.kind, c.canRetry], ['consent', false])
  const q = classifyTranscribeError({ code: 'SPEECH_QUOTA_EXCEEDED', status: 429 }, 'the expense')
  assert.equal(q.kind, 'quota')
  assert.equal(q.canRetry, false)
  assert.match(q.message, /Type the expense/)
  const r = classifyTranscribeError({ code: 'RATE_LIMITED', status: 429 }, 'x')
  assert.deepEqual([r.kind, r.canRetry], ['rate-limited', true])
})

test('classify: 422 language vs other, and everything else is unavailable + retryable', () => {
  assert.equal(classifyTranscribeError({ status: 422, fields: { language: 'x' } }, 'x').kind, 'language')
  const inv = classifyTranscribeError({ status: 422, message: 'Recording too long.' }, 'your tasks')
  assert.equal(inv.kind, 'invalid')
  assert.equal(inv.message, 'Recording too long. Record again, or type your tasks.')
  for (const e of [{ status: 503, code: 'AI_UNAVAILABLE' }, { status: 0, code: 'NETWORK' }, new Error('boom'), undefined]) {
    const f = classifyTranscribeError(e, 'x')
    assert.deepEqual([f.kind, f.canRetry], ['unavailable', true])
  }
})

test('messages name the content', () => {
  assert.match(noSpeechMessage('the expense'), /or type the expense\.$/)
  assert.match(offlineTranscribeMessage('your tasks'), /or type your tasks\.$/)
  assert.match(consentDeclinedMessage('the expense'), /Type the expense,/)
  assert.equal(MAX_RECORDING_MS, 120_000)
})
