import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyLoginIdentifier, phoneKey } from './loginIdentifier.ts'

test('emails are lower-cased and trimmed', () => {
  assert.deepEqual(classifyLoginIdentifier('  Admin@Acme.Test '), { kind: 'email', email: 'admin@acme.test' })
})

test('phone numbers in common formats are accepted and share a key', () => {
  for (const v of ['9876543210', '+91 98765 43210', '098765-43210', '(+91) 98765.43210']) {
    assert.equal(classifyLoginIdentifier(v).kind, 'phone', v)
    assert.equal(phoneKey(v), '9876543210', v)
  }
})

test('empty, short, lettered or half-typed values are invalid', () => {
  assert.deepEqual(classifyLoginIdentifier('  '), { kind: 'invalid', reason: 'empty' })
  for (const v of ['abc', '12345', '98765 abcde', 'nope@', 'a@b']) assert.equal(classifyLoginIdentifier(v).kind, 'invalid', v)
})
