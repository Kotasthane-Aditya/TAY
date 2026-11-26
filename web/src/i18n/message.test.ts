import assert from 'node:assert/strict'
import test from 'node:test'
import { formatMessage } from './message.ts'
import { chainFor, lookup } from './resolve.ts'

test('interpolation replaces known {vars} and leaves unknown braces alone', () => {
  assert.equal(formatMessage('Hello {name}', { name: 'Anita' }), 'Hello Anita')
  assert.equal(formatMessage('{n} of {total}', { n: 3, total: 10 }), '3 of 10')
  assert.equal(formatMessage('No vars {here}'), 'No vars {here}')
  assert.equal(formatMessage('Keep {missing}', { other: 1 }), 'Keep {missing}')
  assert.equal(formatMessage('Year {y}', { y: 2026 }), 'Year 2026', 'plain numbers are not grouped')
})

test('plural picks one/other, "#" is the formatted number, exact =0 wins', () => {
  const m = '{count, plural, =0 {No tasks} one {# task} other {# tasks}}'
  assert.equal(formatMessage(m, { count: 0 }), 'No tasks')
  assert.equal(formatMessage(m, { count: 1 }), '1 task')
  assert.equal(formatMessage(m, { count: 5 }), '5 tasks')
  assert.equal(formatMessage(m, { count: 12345 }, 'en-IN'), '12,345 tasks')
  assert.equal(formatMessage('{count, plural, one {# entry} other {# entries}} in {range}', { count: 2, range: 'May' }), '2 entries in May')
})

test('plural works with other locales and nested placeholders', () => {
  assert.equal(formatMessage('{count, plural, one {# कार्य} other {# कार्य}} — {who}', { count: 3, who: 'अनिता' }, 'hi-IN'), '3 कार्य — अनिता')
  assert.equal(formatMessage('{n, plural, one {a {x}} other {b {x}}}', { n: 1, x: 'Z' }), 'a Z')
})

test('malformed plural blocks do not throw', () => {
  assert.doesNotThrow(() => formatMessage('{count, plural, one {# x', { count: 1 }))
  assert.doesNotThrow(() => formatMessage('} {', { a: 1 }))
})

test('fallback chain ends with English and has no loops', () => {
  const langs = [{ code: 'en', fallback: null }, { code: 'hi', fallback: 'en' }, { code: 'mr', fallback: 'hi' }, { code: 'kok', fallback: 'mr' }, { code: 'x', fallback: 'y' }, { code: 'y', fallback: 'x' }]
  assert.deepEqual(chainFor('kok', langs), ['kok', 'mr', 'hi', 'en'])
  assert.deepEqual(chainFor('en', langs), ['en'])
  assert.deepEqual(chainFor('x', langs), ['x', 'y', 'en'])
  assert.deepEqual(chainFor('unknown', langs), ['unknown', 'en'])
})

test('lookup uses the first catalog in the chain that has the key, else the English key', () => {
  const catalogs = { kok: { A: 'a-kok' }, mr: { A: 'a-mr', B: 'b-mr' }, hi: { A: 'a-hi', B: 'b-hi', C: 'c-hi' } }
  const chain = ['kok', 'mr', 'hi', 'en']
  assert.deepEqual(lookup('A', chain, catalogs), { value: 'a-kok', from: 'kok' })
  assert.deepEqual(lookup('B', chain, catalogs), { value: 'b-mr', from: 'mr' })
  assert.deepEqual(lookup('C', chain, catalogs), { value: 'c-hi', from: 'hi' })
  assert.deepEqual(lookup('Only English', chain, catalogs), { value: 'Only English', from: 'en' })
  assert.deepEqual(lookup('A', ['hi'], { hi: { A: '' } }), { value: 'A', from: 'en' }, 'an empty translation counts as missing')
})
