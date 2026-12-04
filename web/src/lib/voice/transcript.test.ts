import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeTranscript } from './transcript.ts'

test('appends to existing text', () => {
  assert.equal(mergeTranscript('buy milk', undefined, 'call Priya'), 'buy milk call Priya')
  assert.equal(mergeTranscript('', undefined, ' hello '), 'hello')
})

test('blank result never changes the text', () => {
  assert.equal(mergeTranscript('keep me', undefined, '   '), 'keep me')
  assert.equal(mergeTranscript('keep me', 'x', ''), 'keep me')
})

test('re-transcribe replaces the previous server text instead of duplicating', () => {
  assert.equal(mergeTranscript('note: उद्या मीटिंग ठेव', 'उद्या मीटिंग ठेव', 'कल मीटिंग रखो'), 'note: कल मीटिंग रखो')
})

test('user edited the previous text away => append', () => {
  assert.equal(mergeTranscript('edited text', 'original server text', 'new'), 'edited text new')
})
