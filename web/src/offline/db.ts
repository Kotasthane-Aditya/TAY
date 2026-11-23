import Dexie, { type EntityTable } from 'dexie'
import type * as C from '@/api/contracts'
import type { Expense, Task } from '@/types/models'

/** A queued mutation waiting for connectivity. Processed FIFO by the sync engine. */
export type OutboxOp =
  | { kind: 'task.create'; body: C.CreateTaskRequest }
  | { kind: 'task.update'; taskId: string; body: C.UpdateTaskRequest }
  | { kind: 'task.complete'; taskId: string; body: C.CompleteTaskRequest }
  | { kind: 'task.snooze'; taskId: string; body: C.SnoozeTaskRequest }
  | { kind: 'task.delete'; taskId: string }
  | { kind: 'extension.create'; body: C.CreateExtensionRequest }
  | { kind: 'expense.create'; body: C.CreateExpenseRequest }
  /** Income is queued under its own kind so it can only ever be sent to `/income` (never `/expenses`). */
  | { kind: 'income.create'; body: C.CreateExpenseRequest }

export interface OutboxItem {
  seq?: number
  id: string
  op: OutboxOp
  createdAt: string
  attempts: number
  status: 'queued' | 'syncing' | 'failed' | 'conflict'
  lastError?: string
  /** Server copy captured on 409 so the user can choose a side. */
  serverCopy?: Task
  label: string
}

/**
 * A voice/text capture that still needs AI extraction or user confirmation.
 * Offline captures land here as `awaiting_extraction`; once online they become
 * `ready_for_review` — AI output is never saved as a task without confirmation.
 */
export interface IntakeDraft {
  id: string
  source: 'voice' | 'text'
  transcript: string
  language: string
  audio?: Blob
  durationMs?: number
  referenceTime: string
  timezone: string
  createdAt: string
  status: 'awaiting_extraction' | 'ready_for_review' | 'failed'
  extraction?: C.ExtractResponse
  error?: string
}

export interface KV {
  key: string
  value: unknown
}

export const localDb = new Dexie('ai-task-manager') as Dexie & {
  outbox: EntityTable<OutboxItem, 'seq'>
  tasks: EntityTable<Task, 'id'>
  /**
   * The signed-in user's own Accounts entries, expenses and income (cache + optimistic offline entries).
   * Rows without `type` (cached before income existed) are expenses. `type` isn't indexed, so no schema bump is needed.
   */
  expenses: EntityTable<Expense, 'id'>
  drafts: EntityTable<IntakeDraft, 'id'>
  kv: EntityTable<KV, 'key'>
}

localDb.version(1).stores({
  outbox: '++seq, id, status, createdAt',
  tasks: 'id, updatedAt, dueAt, status',
  drafts: 'id, status, createdAt',
  kv: 'key',
})

// v2: expenses rough book cache.
localDb.version(2).stores({
  expenses: 'id, spentOn, userId',
})

/** Remaps of offline temp ids (local_*) to server ids, kept so queued follow-up ops can be rewritten. */
export async function getIdMap(): Promise<Record<string, string>> {
  return ((await localDb.kv.get('idMap'))?.value as Record<string, string>) ?? {}
}
export async function setIdMapping(localId: string, serverId: string) {
  const map = await getIdMap()
  map[localId] = serverId
  await localDb.kv.put({ key: 'idMap', value: map })
}
