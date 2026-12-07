// WhatsApp-style grouping for the Tasks list: a centred day heading, then that day's tasks below it.
import type { Task } from '../types/models.ts'

export interface TaskDayGroup {
  /** yyyy-MM-dd in the viewer's time zone (stable React key and test handle). */
  key: string
  date: Date
  /** Set for the group of tasks that have no deadline ("No deadline"); `date` is meaningless there. */
  noDeadline?: boolean
  tasks: Task[]
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Groups tasks by the day they were created, newest day first and newest task first inside a day. Sorting here as well as on the
 * server keeps the order right against a server that predates the `-createdAt` sort. Tasks with an unreadable date go last.
 */
export function groupTasksByCreatedDay(tasks: Task[]): TaskDayGroup[] {
  const stamp = (t: Task) => {
    const ms = Date.parse(t.createdAt)
    return Number.isNaN(ms) ? undefined : ms
  }
  const sorted = [...tasks].sort((a, b) => {
    const x = stamp(a)
    const y = stamp(b)
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1
    return y - x
  })
  const groups: TaskDayGroup[] = []
  for (const task of sorted) {
    const ms = stamp(task)
    const date = new Date(ms ?? 0)
    const key = ms === undefined ? 'unknown' : dayKey(date)
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.tasks.push(task)
    else groups.push({ key, date, tasks: [task] })
  }
  return groups
}

/**
 * Groups tasks by the day they are due: earliest day first, earliest time first inside a day (ties keep the incoming order), and
 * the tasks without a readable deadline last under their own group. Sorting here as well as on the server keeps the order right
 * against a server that ignores the sort.
 */
export function groupTasksByDueDay(tasks: Task[]): TaskDayGroup[] {
  const stamp = (t: Task) => {
    const ms = t.dueAt ? Date.parse(t.dueAt) : NaN
    return Number.isNaN(ms) ? undefined : ms
  }
  const sorted = [...tasks].sort((a, b) => {
    const x = stamp(a)
    const y = stamp(b)
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1
    return x - y
  })
  const groups: TaskDayGroup[] = []
  for (const task of sorted) {
    const ms = stamp(task)
    const date = new Date(ms ?? 0)
    const key = ms === undefined ? 'none' : dayKey(date)
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.tasks.push(task)
    else groups.push({ key, date, noDeadline: ms === undefined, tasks: [task] })
  }
  return groups
}
