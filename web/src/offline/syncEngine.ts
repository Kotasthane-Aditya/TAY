// Offline sync engine.
// - Mutations that fail with a retryable error (offline / network / 5xx) are queued in IndexedDB.
// - On reconnect (or every 30s while online) the queue is flushed FIFO.
// - task.create uses a client-generated idempotency key, so a retry never duplicates a task.
// - Temp ids (local_*) are rewritten to server ids for any later ops on the same task.
// - 409 VERSION_CONFLICT parks the op as `conflict` with the server copy for the user to resolve.
import { ApiError } from '@/api/http'
import { aiApi, expenseApi, extensionApi, incomeApi, taskApi } from '@/api/services'
import { INCOME_UNAVAILABLE_MESSAGE, isIncomeUnavailable } from '@/lib/accounts'
import type { Task } from '@/types/models'
import { uid } from '@/lib/id'
import { connectivity } from './connectivity'
import { getIdMap, localDb, setIdMapping, type OutboxItem, type OutboxOp } from './db'

type Listener = () => void
const listeners = new Set<Listener>()
const emit = () => listeners.forEach((l) => l())

let flushing = false

export const syncEngine = {
  subscribe(l: Listener) {
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  },

  async enqueue(op: OutboxOp, label: string) {
    await localDb.outbox.add({ id: uid('op'), op, label, createdAt: new Date().toISOString(), attempts: 0, status: 'queued' })
    emit()
  },

  async items() {
    return localDb.outbox.orderBy('seq').toArray()
  },

  async flush(): Promise<{ synced: number; failed: number; conflicts: number }> {
    const result = { synced: 0, failed: 0, conflicts: 0 }
    if (flushing || !connectivity.isOnline()) return result
    flushing = true
    emit()
    try {
      const queue = (await localDb.outbox.orderBy('seq').toArray()).filter((i) => i.status === 'queued' || i.status === 'failed')
      for (const item of queue) {
        if (!connectivity.isOnline()) break
        await localDb.outbox.update(item.seq!, { status: 'syncing', attempts: item.attempts + 1 })
        emit()
        try {
          await execute(item)
          await localDb.outbox.delete(item.seq!)
          result.synced++
        } catch (e) {
          const err = e instanceof ApiError ? e : new ApiError(0, 'NETWORK', String(e))
          if (err.code === 'VERSION_CONFLICT') {
            await localDb.outbox.update(item.seq!, { status: 'conflict', lastError: err.message, serverCopy: err.current as Task })
            result.conflicts++
          } else if (err.retryable) {
            await localDb.outbox.update(item.seq!, { status: 'queued', lastError: err.message })
            break // keep FIFO order; try again later
          } else {
            await localDb.outbox.update(item.seq!, { status: 'failed', lastError: err.message })
            result.failed++
          }
        }
        emit()
      }
      await processDrafts()
    } finally {
      flushing = false
      emit()
    }
    return result
  },

  isFlushing: () => flushing,

  /** Conflict resolution: re-apply local changes on top of the server version. */
  async keepMine(seq: number) {
    const item = await localDb.outbox.get(seq)
    if (!item?.serverCopy || !('body' in item.op) || !('version' in item.op.body)) return
    const op = { ...item.op, body: { ...item.op.body, version: item.serverCopy.version } } as OutboxOp
    await localDb.outbox.update(seq, { op, status: 'queued', serverCopy: undefined, lastError: undefined })
    emit()
    return this.flush()
  },

  /** Conflict resolution: drop local changes and accept the server version. */
  async useServer(seq: number) {
    const item = await localDb.outbox.get(seq)
    if (item?.serverCopy) await localDb.tasks.put(item.serverCopy)
    await localDb.outbox.delete(seq)
    emit()
  },

  async discard(seq: number) {
    await localDb.outbox.delete(seq)
    emit()
  },

  start() {
    const unsub = connectivity.subscribe((online) => {
      if (online) void this.flush()
      emit()
    })
    const timer = window.setInterval(() => void this.flush(), 30_000)
    void this.flush()
    return () => {
      unsub()
      window.clearInterval(timer)
    }
  },
}

// Several offline edits to one task are all queued against the same base version.
// After each succeeds we remember base→new so the next queued op is rebased instead of conflicting.
const rebased = new Map<string, { from: number; to: number }>()

function rebaseVersion<B extends { version: number }>(taskId: string, body: B): B {
  const r = rebased.get(taskId)
  return r && body.version === r.from ? { ...body, version: r.to } : body
}

function recordVersion(taskId: string, sent: number, task: Task) {
  rebased.set(taskId, { from: sent, to: task.version })
}

/** Ops on a task created offline carry version 0; read the real one first. */
async function bodyFor<B extends { version: number }>(opTaskId: string, id: string, body: B): Promise<B> {
  if (opTaskId.startsWith('local_') && !rebased.has(opTaskId)) return { ...body, version: (await taskApi.get(id)).task.version }
  return rebaseVersion(opTaskId, body)
}

async function resolveId(id: string) {
  if (!id.startsWith('local_')) return id
  const map = await getIdMap()
  if (!map[id]) throw new ApiError(0, 'NETWORK', 'Waiting for task to be created')
  return map[id]
}

async function execute(item: OutboxItem) {
  const op = item.op
  switch (op.kind) {
    case 'task.create': {
      const task = await taskApi.create(op.body)
      const localId = `local_${op.body.clientId}`
      await setIdMapping(localId, task.id)
      await localDb.tasks.delete(localId)
      await localDb.tasks.put(task)
      return
    }
    case 'task.update': {
      const id = await resolveId(op.taskId)
      const body = await bodyFor(op.taskId, id, op.body)
      const task = await taskApi.update(id, body)
      recordVersion(op.taskId, body.version, task)
      await localDb.tasks.put(task)
      return
    }
    case 'task.complete': {
      const id = await resolveId(op.taskId)
      const body = await bodyFor(op.taskId, id, op.body)
      const task = await taskApi.complete(id, body)
      recordVersion(op.taskId, body.version, task)
      await localDb.tasks.put(task)
      return
    }
    case 'task.snooze': {
      const id = await resolveId(op.taskId)
      const body = await bodyFor(op.taskId, id, op.body)
      const task = await taskApi.snooze(id, body)
      recordVersion(op.taskId, body.version, task)
      await localDb.tasks.put(task)
      return
    }
    case 'task.delete': {
      if (op.taskId.startsWith('local_')) {
        const map = await getIdMap()
        if (!map[op.taskId]) return
      }
      await taskApi.remove(await resolveId(op.taskId))
      await localDb.tasks.delete(op.taskId)
      return
    }
    case 'expense.create': {
      const expense = await expenseApi.create({ ...op.body, taskId: op.body.taskId ? await resolveId(op.body.taskId) : undefined })
      await localDb.expenses.delete(`local_${op.body.clientId}`)
      await localDb.expenses.put(expense)
      return
    }
    case 'income.create': {
      let income
      try {
        income = await incomeApi.create(op.body)
      } catch (e) {
        // Older server / unmigrated database: park the entry as failed (retried on later syncs) instead of
        // blocking the whole queue behind a retryable 503. Never falls back to /expenses.
        if (isIncomeUnavailable(e)) throw new ApiError(404, 'NOT_FOUND', INCOME_UNAVAILABLE_MESSAGE)
        throw e
      }
      await localDb.expenses.delete(`local_${op.body.clientId}`)
      await localDb.expenses.put(income)
      return
    }
    case 'extension.create': {
      await extensionApi.create({ ...op.body, taskId: await resolveId(op.body.taskId) })
      return
    }
  }
}

/** Runs AI extraction for voice/text captured while offline. Results wait for user review. */
async function processDrafts() {
  const pending = await localDb.drafts.where('status').equals('awaiting_extraction').toArray()
  for (const d of pending) {
    if (!connectivity.isOnline()) return
    try {
      // Audio-only captures (no on-device transcript) go through server STT first.
      if (!d.transcript.trim() && d.audio) {
        const stt = await aiApi.transcribe(d.audio, d.language, d.durationMs ?? 0)
        d.transcript = stt.transcript
        await localDb.drafts.update(d.id, { transcript: stt.transcript })
      }
      const extraction = await aiApi.extract({ text: d.transcript, language: d.language, timezone: d.timezone, referenceTime: d.referenceTime, source: d.source, multi: true })
      await localDb.drafts.update(d.id, { status: 'ready_for_review', extraction, error: undefined })
    } catch (e) {
      const err = e as ApiError
      if (err.retryable) return
      await localDb.drafts.update(d.id, { status: 'failed', error: err.message })
    }
    emit()
  }
}
