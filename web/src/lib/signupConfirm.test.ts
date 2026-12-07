import test from 'node:test'
import assert from 'node:assert/strict'
import { emailsMatch, phonesMatch } from './signupConfirm.ts'

test('the same phone number written differently matches', () => {
  assert.ok(phonesMatch('8999726068', '8999726068'))
  assert.ok(phonesMatch('+91 89997 26068', '8999726068'))
  assert.ok(phonesMatch('089997-26068', '+918999726068'))
})

test('different or empty phone numbers do not match', () => {
  assert.ok(!phonesMatch('8999726068', '8999726069'))
  assert.ok(!phonesMatch('', ''))
  assert.ok(!phonesMatch('abc', 'abc'))
})

test('emails match ignoring case and spaces only', () => {
  assert.ok(emailsMatch('Admin@Tay.com ', 'admin@tay.com'))
  assert.ok(!emailsMatch('admin@tay.com', 'admins@tay.com'))
})
