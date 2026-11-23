import test from 'node:test'
import assert from 'node:assert/strict'
import {
  adminCategoryRows,
  categoryBreakdown,
  computeTurnaround,
  fmtHoursShort,
  fmtNum,
  hasOnTimeRate,
  onTimeText,
  onTimeTone,
  periodTick,
  plural,
  reportCategoryRows,
  shortLabel,
  turnaroundHours,
  turnaroundPoints,
  UNCATEGORISED_ID,
  weekLabel,
} from './stats.ts'
import type { Task } from '../types/models.ts'

const task = (o: Partial<Task> & { id: string }): Task =>
  ({ title: 't', priority: 'medium', status: 'pending', createdAt: '2026-11-01T09:00:00', assigneeIds: [], createdBy: 'u1', ...o }) as unknown as Task

test('plural: 0, 1 and many, custom plural form', () => {
  assert.equal(plural(0, 'task'), '0 tasks')
  assert.equal(plural(1, 'task'), '1 task')
  assert.equal(plural(2, 'entry', 'entries'), '2 entries')
  assert.equal(plural(1, 'entry', 'entries'), '1 entry')
})

test('on-time rate is a dash until something was completed', () => {
  assert.equal(hasOnTimeRate(0), false)
  assert.equal(onTimeText(100, 0), '—') // personal stats say 100 % for "nothing completed"
  assert.equal(onTimeText(0, 0), '—') // reports say 0 %
  assert.equal(onTimeText(0, 3), '0%') // a real 0 %: three completed, all late
  assert.equal(onTimeText(88, 8), '88%')
  assert.equal(onTimeTone(100, 0), 'neutral')
  assert.equal(onTimeTone(80, 5), 'success')
  assert.equal(onTimeTone(79, 5), 'warning')
  assert.equal(onTimeTone(60, 5), 'warning')
  assert.equal(onTimeTone(59, 5), 'danger')
  assert.equal(onTimeTone(0, 2), 'danger')
})

test('admin category rows: the uncategorised remainder makes the bars add up to the total', () => {
  const rows = [
    { categoryId: 'a', name: 'Finance', color: '#1', count: 5, overdue: 2 },
    { categoryId: 'b', name: 'HR', color: '#2', count: 6, overdue: 4 },
    { categoryId: 'c', name: 'Empty', color: '#3', count: 0, overdue: 0 },
  ]
  const out = adminCategoryRows(rows, { total: 103, overdue: 22 })
  assert.deepEqual(out.map((r) => [r.name, r.count, r.overdue]), [['HR', 6, 4], ['Finance', 5, 2], ['Uncategorised', 92, 16]])
  assert.equal(out.at(-1)!.categoryId, UNCATEGORISED_ID)
  assert.equal(out.reduce((a, r) => a + r.count, 0), 103)
  assert.equal(out.reduce((a, r) => a + r.overdue, 0), 22)
})

test('admin category rows: nothing uncategorised, nothing at all, only uncategorised', () => {
  const rows = [{ categoryId: 'a', name: 'Finance', color: '#1', count: 5, overdue: 0 }]
  assert.deepEqual(adminCategoryRows(rows, { total: 5, overdue: 0 }).map((r) => r.name), ['Finance'])
  assert.deepEqual(adminCategoryRows([], { total: 0, overdue: 0 }), [])
  const only = adminCategoryRows([], { total: 4, overdue: 1 })
  assert.deepEqual(only.map((r) => [r.name, r.count, r.overdue]), [['Uncategorised', 4, 1]])
  // a category with only overdue tasks is still listed; never a negative remainder
  assert.deepEqual(adminCategoryRows([{ categoryId: 'a', name: 'X', color: '#1', count: 2, overdue: 3 }], { total: 2, overdue: 2 }).map((r) => r.count), [2])
})

test('report category rows: uncategorised row = summary minus categorised rows', () => {
  const rows = [
    { categoryId: 'a', name: 'Finance', assigned: 5, completed: 2, overdue: 2, completionRate: 40 },
    { categoryId: 'b', name: 'Ops', assigned: 6, completed: 2, overdue: 2, completionRate: 33 },
  ]
  const out = reportCategoryRows({ total: 103, completed: 14, overdue: 22 }, rows)
  assert.equal(out.length, 3)
  assert.deepEqual(out[2], { categoryId: UNCATEGORISED_ID, name: 'Uncategorised', assigned: 92, completed: 10, overdue: 18, completionRate: 11 })
  // filtered by category: every task is categorised -> no extra row
  assert.equal(reportCategoryRows({ total: 11, completed: 4, overdue: 4 }, rows).length, 2)
  assert.equal(reportCategoryRows({ total: 0, completed: 0, overdue: 0 }, []).length, 0)
})

test('category breakdown: counts add up, unknown categories join Uncategorised, sorted largest first', () => {
  const cats = [
    { id: 'a', name: 'Alpha', color: '#a' },
    { id: 'b', name: 'Beta', color: '#b' },
  ]
  const tasks = [{ categoryId: 'a' }, { categoryId: 'b' }, { categoryId: 'b' }, {}, { categoryId: 'gone' }]
  const out = categoryBreakdown(tasks, cats)
  assert.deepEqual(out.map((r) => [r.name, r.count]), [['Beta', 2], ['Alpha', 1], ['Uncategorised', 2]])
  assert.equal(out.reduce((a, r) => a + r.count, 0), tasks.length)
  assert.deepEqual(categoryBreakdown([], cats), [])
})

test('category breakdown: more than `limit` categories roll the smallest into one bar (no silent drop)', () => {
  const cats = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `Cat ${String(i).padStart(2, '0')}`, color: '#000' }))
  const tasks = cats.flatMap((c, i) => Array.from({ length: 12 - i }, () => ({ categoryId: c.id }))).concat([{}, {}] as never[])
  const out = categoryBreakdown(tasks, cats, 8)
  assert.equal(out.length, 8)
  assert.equal(out.reduce((a, r) => a + r.count, 0), tasks.length)
  assert.equal(out.at(-1)!.name, 'Uncategorised')
  assert.match(out.at(-2)!.name, /^Other categories \(\d+\)$/)
  assert.equal(out[0].name, 'Cat 00')
  // exactly `limit` categories: nothing rolled up
  const exact = categoryBreakdown(cats.slice(0, 8).map((c) => ({ categoryId: c.id })), cats, 8)
  assert.equal(exact.length, 8)
  assert.ok(exact.every((r) => !r.name.startsWith('Other')))
})

test('turnaround hours: whole hours, at least 1, same rule as the server', () => {
  assert.equal(turnaroundHours({ createdAt: '2026-11-01T09:00:00', completedAt: '2026-11-01T09:20:00' }), 1)
  assert.equal(turnaroundHours({ createdAt: '2026-11-01T09:00:00', completedAt: '2026-11-01T11:59:00' }), 2)
  assert.equal(turnaroundHours({ createdAt: '2026-11-01T09:00:00', completedAt: '2026-11-03T09:00:00' }), 48)
})

test('week label uses Monday as the first day of the week', () => {
  // 2026-11-23 is a Monday, 2026-11-22 a Sunday
  assert.equal(weekLabel(new Date(2026, 10, 23, 12)), 'Wk 23 Nov')
  assert.equal(weekLabel(new Date(2026, 10, 29, 23, 59)), 'Wk 23 Nov')
  assert.equal(weekLabel(new Date(2026, 10, 22, 12)), 'Wk 16 Nov')
  assert.equal(weekLabel(new Date(2026, 8, 2)), 'Wk 31 Aug') // "Sept" never appears
})

test('turnaround: only own completed tasks of the last 30 days, weekly average, gaps are null', () => {
  const now = new Date(2026, 10, 23, 15, 0) // Mon 23 Nov
  const done = (id: string, created: Date, completed: Date, o: Partial<Task> = {}) => task({ id, status: 'completed', createdAt: created.toISOString(), completedAt: completed.toISOString(), ...o })
  const tasks = [
    done('a', new Date(2026, 10, 9, 9), new Date(2026, 10, 10, 9)), // 24 h, week of 9 Nov
    done('b', new Date(2026, 10, 9, 9), new Date(2026, 10, 12, 9)), // 72 h, same week
    done('c', new Date(2026, 10, 23, 9), new Date(2026, 10, 23, 9, 10)), // 10 min -> 1 h, week of 23 Nov
    done('old', new Date(2026, 8, 1), new Date(2026, 9, 1)), // completed > 30 days ago: ignored
    task({ id: 'open', status: 'pending' }), // not completed: ignored
  ]
  const t = computeTurnaround(tasks, now)
  assert.deepEqual(t.series.map((p) => p.period), ['Wk 19 Oct', 'Wk 26 Oct', 'Wk 02 Nov', 'Wk 09 Nov', 'Wk 16 Nov', 'Wk 23 Nov'])
  assert.deepEqual(t.series.map((p) => p.avgHours), [null, null, null, 48, null, 1])
  assert.equal(t.avgHours, Math.round((24 + 72 + 1) / 3))
  assert.deepEqual(computeTurnaround([], now).series.map((p) => p.avgHours), [null, null, null, null, null, null])
  assert.equal(computeTurnaround([], now).avgHours, 0)
})

test('server turnaround rows: 0 means no data and becomes a gap', () => {
  assert.deepEqual(turnaroundPoints([{ period: 'a', avgHours: 0 }, { period: 'b', avgHours: 5 }]), [{ period: 'a', avgHours: null }, { period: 'b', avgHours: 5 }])
})

test('labels', () => {
  assert.equal(fmtHoursShort(5), '5h')
  assert.equal(fmtHoursShort(47), '47h')
  assert.equal(fmtHoursShort(48), '2d')
  assert.equal(fmtHoursShort(151), '6d')
  assert.equal(shortLabel('Finance', 12), 'Finance')
  assert.equal(shortLabel('Human Resources Dept', 12), 'Human Resou…')
  assert.equal(shortLabel('abcdef', 1), 'a…')
  assert.equal(periodTick('Wk 23 Nov'), '23 Nov')
  assert.equal(periodTick('Nov 2026'), 'Nov 2026')
})

test('fmtNum groups digits the Indian way', () => {
  assert.equal(fmtNum(0), '0')
  assert.equal(fmtNum(999), '999')
  assert.equal(fmtNum(12345), '12,345')
  assert.equal(fmtNum(1234567), '12,34,567')
})
