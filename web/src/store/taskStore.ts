// Task commands with offline-first behaviour.
// Online: call the API, cache the result in IndexedDB.
// Offline / transient failure: apply the change optimistically to the cache and queue it in the outbox.
import { create } from 'zustand'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { taskApi } from '@/api/services'
import { t } from '@/i18n'
import { uid } from '@/lib/id'
import { filterByKind } from '@/lib/taskKind'
import { connectivity } from '@/offline/connectivity'
import { localDb, type OutboxOp } from '@/offline/db'
import { syncEngine } from '@/offline/syncEngine'
import type { Priority, Task } from '@/types/models'
import { useAuthStore } from './authStore'
import { useUiStore } from './uiStore'

interface TaskState {
  /** Bumped after every mutation so views refetch. */
  revision: number
  bump(): void
}

export const useTaskStore = create<TaskState>((set, get) => ({
  revision: 0,
  bump: () => set({ revision: get().revision + 1 }),
}))

const bump = () => useTaskStore.getState().bump()

export type CommandResult<T> = { data: T; queued: boolean }

async function runOrQueue<T>(online: () => Promise<T>, offline: { op: OutboxOp; label: string; optimistic: () => Promise<T> }): Promise<CommandResult<T>> {
  if (connectivity.isOnline()) {
    try {
      const data = await online()
      bump()
      return { data, queued: false }
    } catch (e) {
      if (!(e instanceof ApiError) || !e.retryable) throw e
    }
  }
  await syncEngine.enqueue(offline.op, offline.label)
  const data = await offline.optimistic()
  bump()
  return { data, queued: true }
}

async function patchCache(task: Task, patch: Partial<Task>) {
  const next = { ...task, ...patch, updatedAt: new Date().toISOString(), pendingSync: true }
  await localDb.tasks.put(next)
  return next
}

// ---------- Queries ----------

export function filterLocally(tasks: Task[], q: C.TaskQuery, userId?: string): Task[] {
  const prio: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
  let list = tasks
  if (q.kind) list = filterByKind(list, q.kind, userId)
  else if (q.scope === 'assigned' && userId) list = list.filter((t) => t.assigneeIds.includes(userId))
  else if (q.scope !== 'org' && userId) list = list.filter((t) => t.assigneeIds.includes(userId) || t.createdBy === userId)
  if (q.status?.length) list = list.filter((t) => q.status!.includes(t.status))
  if (q.priority?.length) list = list.filter((t) => q.priority!.includes(t.priority))
  if (q.categoryId?.length) list = list.filter((t) => t.categoryId && q.categoryId!.includes(t.categoryId))
  if (q.assigneeId?.length) list = list.filter((t) => t.assigneeIds.some((a) => q.assigneeId!.includes(a)))
  if (q.dueFrom) list = list.filter((t) => t.dueAt && t.dueAt >= q.dueFrom!)
  if (q.dueTo) list = list.filter((t) => t.dueAt && t.dueAt <= q.dueTo!)
  if (q.q) {
    const s = q.q.toLowerCase()
    list = list.filter((t) => t.title.toLowerCase().includes(s) || t.number?.toLowerCase().includes(s))
  }
  return [...list].sort((a, b) =>
    q.sort === 'priority' ? prio[a.priority] - prio[b.priority] : q.sort === '-updatedAt' ? b.updatedAt.localeCompare(a.updatedAt) : q.sort === '-createdAt' ? b.createdAt.localeCompare(a.createdAt) : (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'),
  )
}

/** Fetch tasks; falls back to the IndexedDB cache when offline. `fromCache` tells the UI. */
export async function fetchTasks(q: C.TaskQuery): Promise<{ items: Task[]; total: number; fromCache: boolean }> {
  const userId = useAuthStore.getState().user?.id
  const pendingLocal = await localDb.tasks.filter((t) => !!t.pendingSync).toArray()
  try {
    const raw = await taskApi.list({ pageSize: 500, ...q })
    await localDb.tasks.bulkPut(raw.items)
    // Defensive and idempotent: a server that predates `kind` ignores it, so apply the same rule here.
    const kindItems = filterByKind(raw.items, q.kind, userId)
    const page = kindItems.length === raw.items.length ? raw : { ...raw, items: kindItems, total: Math.max(0, raw.total - (raw.items.length - kindItems.length)) }
    // Keep unsynced local changes visible on top of server data.
    const overlay = new Map(filterLocally(pendingLocal, q, userId).map((t) => [t.id, t]))
    const items = page.items.map((t) => overlay.get(t.id) ?? t)
    const extra = [...overlay.values()].filter((t) => !page.items.some((p) => p.id === t.id))
    return { items: [...extra, ...items], total: page.total + extra.length, fromCache: false }
  } catch (e) {
    if (!(e instanceof ApiError) || !e.retryable) throw e
    const all = await localDb.tasks.toArray()
    const items = filterLocally(all, q, userId)
    return { items, total: items.length, fromCache: true }
  }
}

export async function fetchTaskDetail(id: string): Promise<C.TaskDetailResponse & { fromCache: boolean }> {
  try {
    const res = await taskApi.get(id)
    const local = await localDb.tasks.get(id)
    await localDb.tasks.put(local?.pendingSync ? local : res.task)
    return { ...res, task: local?.pendingSync ? local : res.task, fromCache: false }
  } catch (e) {
    if (!(e instanceof ApiError) || !e.retryable) throw e
    const task = await localDb.tasks.get(id)
    if (!task) throw e
    return { task, activity: [], extensions: [], fromCache: true }
  }
}

// ---------- Commands ----------

export const taskCommands = {
  async create(input: Omit<C.CreateTaskRequest, 'clientId'>): Promise<CommandResult<Task>> {
    const user = useAuthStore.getState().user!
    // Individual accounts file every task as individual or organizational (default: the list they are looking at, else
    // individual); business accounts derive the kind from the assignees, so none is sent.
    const kind = user.accountType === 'business' ? undefined : input.kind ?? useUiStore.getState().taskKind ?? 'individual'
    const body: C.CreateTaskRequest = { ...input, kind, clientId: uid('c') }
    return runOrQueue(() => taskApi.create(body), {
      op: { kind: 'task.create', body },
      label: t('Create “{title}”', { title: input.title }),
      optimistic: async () => {
        const ts = new Date().toISOString()
        const local: Task = {
          id: `local_${body.clientId}`,
          title: body.title,
          description: body.description,
          categoryId: body.categoryId,
          tags: body.tags ?? [],
          priority: body.priority,
          status: 'pending',
          dueAt: body.dueAt,
          reminderAt: body.reminderAt,
          createdAt: ts,
          updatedAt: ts,
          createdBy: user.id,
          assigneeIds: body.assigneeIds?.length ? body.assigneeIds : [user.id],
          source: body.source,
          kind: body.kind,
          carryForwardCount: 0,
          attachments: [],
          followUp: body.followUp ? { id: uid('fu'), taskId: '', status: 'pending', history: [], ...body.followUp } : undefined,
          version: 0,
          pendingSync: true,
        }
        await localDb.tasks.put(local)
        return local
      },
    })
  },

  async update(task: Task, patch: Omit<C.UpdateTaskRequest, 'version'>) {
    const body = { ...patch, version: task.version }
    return runOrQueue(() => taskApi.update(task.id, body), {
      op: { kind: 'task.update', taskId: task.id, body },
      label: t('Update “{title}”', { title: task.title }),
      optimistic: () => patchCache(task, { ...patch, categoryId: patch.categoryId ?? undefined, dueAt: patch.dueAt ?? undefined, reminderAt: patch.reminderAt ?? undefined } as Partial<Task>),
    })
  },

  async setStatus(task: Task, status: Task['status']) {
    return this.update(task, { status })
  },

  async complete(task: Task, body: Omit<C.CompleteTaskRequest, 'version'>) {
    const b = { ...body, version: task.version }
    return runOrQueue(() => taskApi.complete(task.id, b), {
      op: { kind: 'task.complete', taskId: task.id, body: b },
      label: t('Complete “{title}”', { title: task.title }),
      optimistic: () => patchCache(task, { status: 'completed', completedAt: new Date().toISOString(), completionNote: body.note }),
    })
  },

  async snooze(task: Task, body: Omit<C.SnoozeTaskRequest, 'version'>) {
    const b = { ...body, version: task.version }
    return runOrQueue(() => taskApi.snooze(task.id, b), {
      op: { kind: 'task.snooze', taskId: task.id, body: b },
      label: t('Snooze “{title}”', { title: task.title }),
      optimistic: () => patchCache(task, body.target === 'deadline' ? { dueAt: body.until, status: task.status === 'overdue' ? 'pending' : task.status } : { snoozedUntil: body.until, reminderAt: body.until }),
    })
  },

  async remove(task: Task) {
    return runOrQueue(
      async () => {
        await taskApi.remove(task.id)
        await localDb.tasks.delete(task.id)
        return true
      },
      {
        op: { kind: 'task.delete', taskId: task.id },
        label: t('Delete “{title}”', { title: task.title }),
        optimistic: async () => {
          await localDb.tasks.delete(task.id)
          return true
        },
      },
    )
  },

  async requestExtension(task: Task, body: Omit<C.CreateExtensionRequest, 'taskId'>) {
    const { extensionApi } = await import('@/api/services')
    return runOrQueue(() => extensionApi.create({ ...body, taskId: task.id }), {
      op: { kind: 'extension.create', body: { ...body, taskId: task.id } },
      label: t('Extension request for “{title}”', { title: task.title }),
      optimistic: async () => ({ id: 'queued', taskId: task.id, requestedBy: '', requestedDueAt: body.requestedDueAt, reason: body.reason, status: 'pending' as const, createdAt: new Date().toISOString() }),
    })
  },
}
