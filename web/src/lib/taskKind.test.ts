import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_TASK_KIND, dominantKind, filterByKind, isIndividualTask, legacyScopeFor, matchesKind, resolveTaskKind } from './taskKind.ts'

const ME = 'u_me'
const t = (createdBy: string, assigneeIds: string[]) => ({ createdBy, assigneeIds })

test('individual = created by me and assigned to nobody but me', () => {
  assert.equal(isIndividualTask(t(ME, [ME]), ME), true)
  assert.equal(isIndividualTask(t(ME, []), ME), true)
  assert.equal(isIndividualTask(t(ME, [ME, ME]), ME), true)
})

test('everything else is organizational', () => {
  assert.equal(isIndividualTask(t('boss', [ME]), ME), false) // assigned to me by someone else
  assert.equal(isIndividualTask(t(ME, ['other']), ME), false) // delegated
  assert.equal(isIndividualTask(t(ME, [ME, 'other']), ME), false) // shared
  assert.equal(isIndividualTask(t('boss', ['other']), ME), false) // org-wide task seen via task.view_all
  assert.equal(matchesKind(t('boss', [ME]), 'organizational', ME), true)
  assert.equal(matchesKind(t(ME, [ME]), 'organizational', ME), false)
  assert.equal(matchesKind(t(ME, [ME]), 'individual', ME), true)
})

test('the two kinds partition any list and filtering is idempotent', () => {
  const all = [t(ME, [ME]), t('boss', [ME]), t(ME, ['x']), t('a', ['b']), t(ME, [])]
  const ind = filterByKind(all, 'individual', ME)
  const org = filterByKind(all, 'organizational', ME)
  assert.equal(ind.length + org.length, all.length)
  assert.deepEqual(filterByKind(ind, 'individual', ME), ind)
  assert.deepEqual(filterByKind(org, 'organizational', ME), org)
  assert.equal(filterByKind(all, undefined, ME), all)
  assert.equal(filterByKind(all, 'individual', undefined), all)
})

test('legacy scope sent with kind', () => {
  assert.equal(legacyScopeFor('individual', true), 'mine')
  assert.equal(legacyScopeFor('individual', false), 'mine')
  assert.equal(legacyScopeFor('organizational', true), 'org')
  assert.equal(legacyScopeFor('organizational', false), 'mine', 'created-by-me tasks assigned to others must stay visible to the assigner on an older server')
})

test('every account has a kind; the default list is the one that holds its work', () => {
  assert.equal(DEFAULT_TASK_KIND, 'organizational')
  assert.equal(resolveTaskKind({ isBusiness: true }), 'organizational')
  assert.equal(resolveTaskKind({ isBusiness: false }), 'individual', 'a one-person workspace starts on its personal tasks')
  assert.equal(resolveTaskKind({ kind: 'organizational', isBusiness: false }), 'organizational')
  assert.equal(resolveTaskKind({ stored: 'organizational', isBusiness: false }), 'organizational')
  assert.equal(resolveTaskKind({ scope: 'org', stored: 'organizational', isBusiness: false }), 'individual', 'legacy scope links land on the home list')
})

test('kind resolution order: ?kind, legacy ?scope, remembered choice, default', () => {
  assert.equal(resolveTaskKind({ kind: 'individual', stored: 'organizational', isBusiness: true }), 'individual')
  assert.equal(resolveTaskKind({ stored: 'individual', isBusiness: true }), 'individual')
  assert.equal(resolveTaskKind({ kind: 'bogus', stored: 'individual', isBusiness: true }), 'individual')
  assert.equal(resolveTaskKind({ stored: 'nonsense', isBusiness: true }), 'organizational')
  for (const scope of ['mine', 'assigned', 'org']) assert.equal(resolveTaskKind({ scope, stored: 'individual', isBusiness: true }), 'organizational')
  assert.equal(resolveTaskKind({ scope: 'mine', kind: 'individual', isBusiness: true }), 'individual')
  assert.equal(resolveTaskKind({ scope: 'weird', stored: 'individual', isBusiness: true }), 'individual')
})

test('a kind stored on the task (individual accounts) wins over the derived rule', () => {
  const stored = (kind: 'individual' | 'organizational') => ({ createdBy: ME, assigneeIds: [ME], kind })
  assert.equal(isIndividualTask(stored('individual'), ME), true)
  assert.equal(isIndividualTask(stored('organizational'), ME), false)
  assert.equal(matchesKind(stored('organizational'), 'organizational', ME), true)
  const all = [stored('individual'), stored('organizational'), stored('organizational'), t(ME, [ME])]
  assert.equal(filterByKind(all, 'individual', ME).length, 2)
  assert.equal(filterByKind(all, 'organizational', ME).length, 2)
})

test('dominantKind picks the kind holding most tasks (ties and empty go to the account home list)', () => {
  assert.equal(dominantKind([t(ME, [ME]), t(ME, [ME]), t('boss', [ME])], ME), 'individual')
  assert.equal(dominantKind([t(ME, [ME]), t('boss', [ME])], ME), 'organizational')
  assert.equal(dominantKind([], ME), 'organizational')
  assert.equal(dominantKind([], ME, 'individual'), 'individual')
  assert.equal(dominantKind([t(ME, [ME]), t('boss', [ME])], ME, 'individual'), 'individual')
})
