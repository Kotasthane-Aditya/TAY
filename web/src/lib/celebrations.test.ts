import test from 'node:test'
import assert from 'node:assert/strict'
import type { CelebrationEntry } from '../api/contracts.ts'
import { candidateToDraft, celebrationCounts, daysInMonth, draftMonthDay, emptyValues, entryYears, groupEntries, joinSummary, sortUpcoming, toPatch, toRequest, validateValues, valuesFromEntry } from './celebrations.ts'

const v = (over: Partial<ReturnType<typeof emptyValues>> = {}) => ({ ...emptyValues(), name: 'Aditya', day: '31', month: '12', ...over })

test('days in a month: 29 February is allowed unless the year is known and not a leap year', () => {
  assert.equal(daysInMonth(2), 29)
  assert.equal(daysInMonth(2, 2024), 29)
  assert.equal(daysInMonth(2, 2023), 28)
  assert.equal(daysInMonth(4), 30)
  assert.equal(daysInMonth(12), 31)
})

test('grouping: today, this week (1-6 days), later; order is kept', () => {
  const items = [0, 0, 1, 6, 7, 40].map((daysAway, i) => ({ daysAway, name: `n${i}` }))
  const g = groupEntries(items)
  assert.deepEqual(g.today.map((i) => i.name), ['n0', 'n1'])
  assert.deepEqual(g.week.map((i) => i.name), ['n2', 'n3'])
  assert.deepEqual(g.later.map((i) => i.name), ['n4', 'n5'])
  assert.deepEqual(groupEntries([]), { today: [], week: [], later: [] })
})

test('sortUpcoming: soonest first, then by name, without mutating', () => {
  const input = [{ daysAway: 5, name: 'b' }, { daysAway: 5, name: 'a' }, { daysAway: 0, name: 'z' }]
  assert.deepEqual(sortUpcoming(input).map((i) => i.name), ['z', 'a', 'b'])
  assert.equal(input[0].name, 'b')
})

test('a complete form is valid; 29 Feb is fine', () => {
  assert.deepEqual(validateValues(v()), {})
  assert.deepEqual(validateValues(v({ month: '2', day: '29' })), {})
})

test('required fields', () => {
  assert.equal(validateValues(v({ name: '   ' })).name, 'Enter a name')
  assert.equal(validateValues(v({ month: '' })).month, 'Pick a month')
  assert.equal(validateValues(v({ day: '' })).day, 'Pick a day')
  assert.equal(validateValues(v({ day: '32' })).day, 'Pick a day')
  assert.equal(validateValues(v({ month: '13' })).month, 'Pick a month')
  assert.equal(validateValues(v({ name: 'x'.repeat(201) })).name, 'Keep the name under 200 characters')
  assert.equal(validateValues(v({ note: 'x'.repeat(301) })).note, 'Keep the note under 300 characters')
})

test('a day that does not exist in that month is rejected, also with a non-leap year', () => {
  assert.equal(validateValues(v({ month: '2', day: '30' })).day, 'That day does not exist in that month')
  assert.equal(validateValues(v({ month: '4', day: '31' })).day, 'That day does not exist in that month')
  assert.equal(validateValues(v({ month: '2', day: '29', year: '2023' })).day, 'That day does not exist in that month')
  assert.deepEqual(validateValues(v({ month: '2', day: '29', year: '2024' })), {})
})

test('year is optional but must be sensible', () => {
  assert.deepEqual(validateValues(v({ year: '' })), {})
  assert.equal(validateValues(v({ year: '1800' }), 2026).year, 'Use a year from 1900')
  assert.equal(validateValues(v({ year: 'abc' }), 2026).year, 'Use a year from 1900')
  assert.equal(validateValues(v({ year: '2999' }), 2026).year, 'That year is in the future')
  assert.deepEqual(validateValues(v({ year: '1994' }), 2026), {})
})

test('toRequest trims, parses numbers and drops blanks', () => {
  assert.deepEqual(toRequest(v({ name: ' Aditya ', note: ' ', year: '' }), 'ai'), { kind: 'birthday', name: 'Aditya', month: 12, day: 31, year: undefined, note: undefined, source: 'ai' })
  const r = toRequest(v({ kind: 'anniversary', year: '2015', note: 'Wedding' }), 'manual')
  assert.equal(r.kind, 'anniversary')
  assert.equal(r.year, 2015)
  assert.equal(r.note, 'Wedding')
  assert.equal(r.source, 'manual')
})

const entry: CelebrationEntry = { id: 'e1', kind: 'birthday', name: 'Aditya', month: 12, day: 31, date: '2026-12-31', daysAway: 27, source: 'ai', createdAt: '2026-12-04T00:00:00.000Z', year: 1994, years: 32, note: 'Gift' }

test('editing: values round-trip and the patch holds only what changed (null clears year/note)', () => {
  const vals = valuesFromEntry(entry)
  assert.deepEqual(vals, { kind: 'birthday', name: 'Aditya', day: '31', month: '12', year: '1994', note: 'Gift' })
  assert.deepEqual(toPatch(vals, entry), {})
  assert.deepEqual(toPatch({ ...vals, name: 'Aditya K', day: '30', year: '', note: '' }, entry), { name: 'Aditya K', day: 30, year: null, note: null })
  assert.deepEqual(toPatch({ ...vals, kind: 'anniversary' }, entry), { kind: 'anniversary' })
  const bare: CelebrationEntry = { ...entry, year: undefined, years: undefined, note: undefined }
  assert.deepEqual(toPatch(valuesFromEntry(bare), bare), {})
})

test('entryYears only when at least one year', () => {
  assert.equal(entryYears({ years: 32 }), 32)
  assert.equal(entryYears({ years: 0 }), undefined)
  assert.equal(entryYears({}), undefined)
})

test('AI candidate with plain fields becomes an editable draft', () => {
  const d = candidateToDraft({ candidateId: 'c1', kind: 'birthday', name: ' aditya ', month: 12, day: 31, sourceText: 'remind me on 31 dec to wish aditya', confidence: 0.9 })
  assert.deepEqual({ ...d, corrections: undefined }, { candidateId: 'c1', include: true, sourceText: 'remind me on 31 dec to wish aditya', kind: 'birthday', name: 'aditya', month: '12', day: '31', year: '', note: '', corrections: undefined, confidence: 0.9 })
  assert.deepEqual(d.corrections, [])
  assert.deepEqual(validateValues(d), {})
})

test('AI candidate with scored fields uses the lowest confidence', () => {
  const d = candidateToDraft({ candidateId: 'c2', kind: { value: 'anniversary', confidence: 0.9 }, name: { value: 'Priya & Rahul', confidence: 0.8 }, month: { value: 2, confidence: 0.5 }, day: { value: 14, confidence: 0.95 }, year: 2015, note: 'Wedding' })
  assert.equal(d.kind, 'anniversary')
  assert.equal(d.name, 'Priya & Rahul')
  assert.equal(d.month, '2')
  assert.equal(d.day, '14')
  assert.equal(d.year, '2015')
  assert.equal(d.note, 'Wedding')
  assert.equal(d.confidence, 0.5)
})

test('AI candidate: per-field confidence object (what the server sends) uses the lowest score', () => {
  const d = candidateToDraft({ candidateId: 'c4', kind: 'birthday', name: 'Aditya', month: 12, day: 31, confidence: { kind: 0.96, name: 0.4, date: 0.95 } })
  assert.equal(d.confidence, 0.4)
  assert.equal(candidateToDraft({ candidateId: 'c5', kind: 'birthday', name: 'A', month: 1, day: 1, confidence: {} }).confidence, undefined)
})

test('AI candidate: native-script names are kept; unknown kind -> birthday; bad date leaves the field empty for the user', () => {
  const d = candidateToDraft({ candidateId: 'c3', kind: 'party' as never, name: 'आदित्य', month: 13, day: 0 })
  assert.equal(d.name, 'आदित्य')
  assert.equal(d.kind, 'birthday')
  assert.equal(d.month, '')
  assert.equal(d.day, '')
  assert.equal(validateValues(d).month, 'Pick a month')
  assert.equal(draftMonthDay(d), undefined)
})

test('draftMonthDay', () => {
  assert.deepEqual(draftMonthDay({ month: '12', day: '31' }), { month: 12, day: 31 })
  assert.equal(draftMonthDay({ month: '', day: '3' }), undefined)
})

test('counts and review summaries', () => {
  assert.deepEqual(celebrationCounts([{ kind: 'birthday' }, { kind: 'birthday' }, { kind: 'anniversary' }]), { birthdays: 2, anniversaries: 1 })
  const parts = (tasks: number, expenses: number, dates: number) => [
    { count: tasks, one: 'task', many: 'tasks' },
    { count: expenses, one: 'expense', many: 'expenses' },
    { count: dates, one: 'date', many: 'dates' },
  ]
  assert.equal(joinSummary(parts(1, 0, 0)), '1 task')
  assert.equal(joinSummary(parts(0, 0, 2)), '2 dates')
  assert.equal(joinSummary(parts(2, 1, 0)), '2 tasks & 1 expense')
  assert.equal(joinSummary(parts(2, 1, 1)), '2 tasks, 1 expense & 1 date')
  assert.equal(joinSummary(parts(0, 0, 0)), '')
})
