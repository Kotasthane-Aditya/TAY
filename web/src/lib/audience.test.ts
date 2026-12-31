import test from 'node:test'
import assert from 'node:assert/strict'
import { applyMode, lacksPeople, modeOf, sameIds } from './audience.ts'
import { isDirectReport } from './reporting.ts'

test('the mode follows from who is assigned', () => {
  assert.equal(modeOf(['me'], 'me'), 'me')
  assert.equal(modeOf(['me', 'a'], 'me'), 'me_and_others')
  assert.equal(modeOf(['a', 'b'], 'me'), 'others')
  assert.equal(modeOf([], 'me'), 'others')
})

test('switching keeps the other people and only adds or removes me', () => {
  assert.deepEqual(applyMode(['me', 'a', 'b'], 'others', 'me'), ['a', 'b'])
  assert.deepEqual(applyMode(['a', 'b'], 'me_and_others', 'me'), ['me', 'a', 'b'])
  assert.deepEqual(applyMode(['a', 'b'], 'me', 'me'), ['me'])
})

test('others without anyone chosen is incomplete', () => {
  assert.ok(lacksPeople([], 'others', 'me'))
  assert.ok(lacksPeople(['me'], 'me_and_others', 'me'))
  assert.ok(!lacksPeople(['me'], 'me', 'me'))
  assert.ok(!lacksPeople(['a'], 'others', 'me'))
  assert.ok(sameIds(['a', 'b'], ['b', 'a']) && !sameIds(['a'], ['b']))
})

test('direct reports: every form "Reports to" is saved in, and a manager set by an admin', () => {
  const me = { id: 'me', name: 'Asha Rane', phone: '+91 98200 11111', jobRole: 'Tech Lead' }
  for (const reportsTo of ['Tech Lead', 'asha rane', 'Tech Lead — Asha Rane', 'CTO — Asha Rane · 9820011111', 'Someone, +919820011111']) assert.ok(isDirectReport(me, { id: 'x', reportsTo }), reportsTo)
  assert.ok(isDirectReport(me, { id: 'x', managerId: 'me' }))
  for (const reportsTo of [undefined, '', 'Tech Lead — Other Person', 'Lead']) assert.ok(!isDirectReport(me, { id: 'x', reportsTo }))
  assert.ok(!isDirectReport(me, { id: 'me', reportsTo: 'Tech Lead' }))
})
