import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyLogin, phoneKeySqlPattern } from '../src/routes/auth.js';

test('an email is classified and normalised', () => {
  assert.deepEqual(classifyLogin('  Admin@Acme.Test '), { kind: 'email', email: 'admin@acme.test' });
});

test('phone numbers in any common format share one key (last 10 digits)', () => {
  for (const v of ['9876543210', '+91 98765 43210', '098765-43210', '(+91) 98765.43210', '+919876543210']) {
    assert.deepEqual(classifyLogin(v), { kind: 'phone', key: '9876543210' }, v);
  }
});

test('phone lookup pattern matches formatted numbers by their final digits', () => {
  const pattern = new RegExp(phoneKeySqlPattern('9876543210'));
  for (const v of ['9876543210', '+91 98765 43210', '(+91) 98765.43210']) assert.match(v, pattern);
  assert.doesNotMatch('+91 98765 43211', pattern);
  assert.doesNotMatch('+91 98765 432100', pattern);
});

test('short or non-numeric values are not a phone number', () => {
  for (const v of ['', '   ', undefined, 'abc', '12345', '98765 abcde', '1234567890123456', '12--', 'a@b', 'x@y.']) {
    assert.equal(classifyLogin(v).kind, 'invalid', String(v));
  }
});

test('an empty value asks for an email or phone number', () => {
  assert.equal(classifyLogin('').message, 'Enter your email or phone number');
  assert.equal(classifyLogin('nope@').message, 'Enter a valid email or phone number');
});
