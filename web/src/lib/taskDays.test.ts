import test from 'node:test'
import assert from 'node:assert/strict'
import type { Task } from '../types/models.ts'
import { groupTasksByCreatedDay, groupTasksByDueDay } from './taskDays.ts'

const task = (id: string, createdAt: string) => ({ id, createdAt }) as unknown as Task
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString()
const ids = (list: Task[]) => list.map((t) => t.id)

test('newest day first, newest task first inside each day', () => {
  const groups = groupTasksByCreatedDay([
    task('old', local(2026, 12, 1, 9)),
    task('today-early', local(2026, 12, 5, 8)),
    task('today-late', local(2026, 12, 5, 18)),
    task('mid', local(2026, 12, 3, 10)),
  ])
  assert.deepEqual(groups.map((g) => g.key), ['2026-12-05', '2026-12-03', '2026-12-01'])
  assert.deepEqual(ids(groups[0].tasks), ['today-late', 'today-early'])
})

test('one heading per day, even when the server page arrives unsorted', () => {
  const groups = groupTasksByCreatedDay([task('a', local(2026, 12, 2)), task('b', local(2026, 12, 4)), task('c', local(2026, 12, 2, 20))])
  assert.deepEqual(groups.map((g) => ids(g.tasks)), [['b'], ['c', 'a']])
})

test('a task with an unreadable date goes last, in its own group', () => {
  const groups = groupTasksByCreatedDay([task('bad', 'not-a-date'), task('ok', local(2026, 12, 2))])
  assert.deepEqual(groups.map((g) => g.key), ['2026-12-02', 'unknown'])
})

test('no tasks, no groups', () => {
  assert.deepEqual(groupTasksByCreatedDay([]), [])
})

const due = (id: string, dueAt?: string) => ({ id, dueAt }) as unknown as Task

test('by due date: earliest day first, earliest time first inside a day, no deadline last', () => {
  const groups = groupTasksByDueDay([
    due('none'),
    due('fri-late', local(2026, 12, 4, 18)),
    due('mon', local(2026, 12, 7, 9)),
    due('fri-early', local(2026, 12, 4, 8)),
    due('bad', 'not-a-date'),
  ])
  assert.deepEqual(groups.map((g) => g.key), ['2026-12-04', '2026-12-07', 'none'])
  assert.deepEqual(ids(groups[0].tasks), ['fri-early', 'fri-late'])
  assert.deepEqual(ids(groups[2].tasks), ['none', 'bad'])
  assert.equal(groups[2].noDeadline, true)
  assert.equal(groups[0].noDeadline, false)
})
