// "Individual tasks" vs "Organizational tasks": the two-way choice at the top of the Tasks page.
// The definition is shared with the backend (docs/04-API-SERVICE-CONTRACTS.md, `GET /tasks` -> `kind`):
//   individual     = created by me and assigned to nobody but me (a personal to-do)
//   organizational = every other task I can see (assigned to me by others, delegated/shared by me and,
//                    with task.view_all, the whole organisation, minus my own personal tasks)
// Kept as pure functions so the URL handling, the mock server, the offline cache and the defensive client-side
// filter (for older servers that ignore `kind`) all agree.
import type { Task } from '@/types/models'

export type TaskKind = 'individual' | 'organizational'
export type LegacyScope = 'mine' | 'assigned' | 'org'

export const TASK_KINDS: readonly TaskKind[] = ['individual', 'organizational']
export const DEFAULT_TASK_KIND: TaskKind = 'organizational'

/** Translation marker (this file is loaded by the plain-Node test runner): render with `t(TASK_KIND_LABEL[kind])`. */
const tx = (s: string) => s

export const TASK_KIND_LABEL: Record<TaskKind, string> = {
  individual: tx('Individual tasks'),
  organizational: tx('Organizational tasks'),
}

export function isTaskKind(v: unknown): v is TaskKind {
  return v === 'individual' || v === 'organizational'
}

type KindFields = Pick<Task, 'createdBy' | 'assigneeIds'>

export function isIndividualTask(task: KindFields, meId: string): boolean {
  return task.createdBy === meId && task.assigneeIds.every((id) => id === meId)
}

export function matchesKind(task: KindFields, kind: TaskKind, meId: string): boolean {
  return isIndividualTask(task, meId) === (kind === 'individual')
}

/** Idempotent: filtering an already filtered list changes nothing. */
export function filterByKind<T extends KindFields>(tasks: T[], kind: TaskKind | undefined, meId: string | undefined): T[] {
  if (!kind || !meId) return tasks
  return tasks.filter((t) => matchesKind(t, kind, meId))
}

/**
 * The legacy `scope` sent alongside `kind`, so a server that predates `kind` still returns a superset the client can narrow.
 * Without task.view_all an organizational list is "every task I can see" = created by OR assigned to me = `mine`.
 * (`assigned` would hide the tasks I created for other people: the assigner could not see what they assigned.)
 */
export function legacyScopeFor(kind: TaskKind, canViewAll: boolean): LegacyScope {
  if (kind === 'individual') return 'mine'
  return canViewAll ? 'org' : 'mine'
}

/**
 * Which kind applies to the task list.
 *  - Only business accounts have the choice; everyone else gets `undefined` (no `kind` is sent, lists are unchanged).
 *  - `?kind=` wins, then a legacy `?scope=` link (old bookmarks and dashboard links meant "the tasks that involve me /
 *    the organisation", which is the organizational list), then the remembered choice, then the default.
 */
export function resolveTaskKind(input: { kind?: string | null; scope?: string | null; stored?: string | null; isBusiness: boolean }): TaskKind | undefined {
  if (!input.isBusiness) return undefined
  if (isTaskKind(input.kind)) return input.kind
  if (input.scope === 'mine' || input.scope === 'assigned' || input.scope === 'org') return 'organizational'
  if (isTaskKind(input.stored)) return input.stored
  return DEFAULT_TASK_KIND
}

/** For links that carry a list of tasks (dashboard tiles): the kind holding most of them, so the link lands on a non-empty list. */
export function dominantKind(tasks: KindFields[], meId: string): TaskKind {
  const individual = tasks.filter((t) => isIndividualTask(t, meId)).length
  return individual > tasks.length - individual ? 'individual' : 'organizational'
}
