import { create } from 'zustand'
import { connectivity } from '@/offline/connectivity'
import { localDb, type IntakeDraft, type OutboxItem } from '@/offline/db'
import { syncEngine } from '@/offline/syncEngine'

interface SyncState {
  online: boolean
  simulatedOffline: boolean
  flushing: boolean
  items: OutboxItem[]
  drafts: IntakeDraft[]
  lastSyncAt?: string
  init(): () => void
  refresh(): Promise<void>
  setSimulatedOffline(v: boolean): void
  syncNow(): Promise<void>
}

export const useSyncStore = create<SyncState>((set, get) => ({
  online: connectivity.isOnline(),
  simulatedOffline: connectivity.isSimulatedOffline(),
  flushing: false,
  items: [],
  drafts: [],

  init() {
    const unsubConn = connectivity.subscribe((online) => set({ online, simulatedOffline: connectivity.isSimulatedOffline() }))
    const unsubSync = syncEngine.subscribe(() => void get().refresh())
    const stop = syncEngine.start()
    void get().refresh()
    return () => {
      unsubConn()
      unsubSync()
      stop()
    }
  },

  async refresh() {
    const [items, drafts] = await Promise.all([syncEngine.items(), localDb.drafts.orderBy('createdAt').reverse().toArray()])
    const wasFlushing = get().flushing
    const flushing = syncEngine.isFlushing()
    set({ items, drafts, flushing, ...(wasFlushing && !flushing ? { lastSyncAt: new Date().toISOString() } : {}) })
  },

  setSimulatedOffline(v) {
    connectivity.setSimulatedOffline(v)
    set({ simulatedOffline: v, online: connectivity.isOnline() })
  },

  async syncNow() {
    await syncEngine.flush()
    await get().refresh()
  },
}))

export const selectPendingCount = (s: SyncState) => s.items.filter((i) => i.status !== 'conflict').length
export const selectConflicts = (s: SyncState) => s.items.filter((i) => i.status === 'conflict')
export const selectReviewDrafts = (s: SyncState) => s.drafts.filter((d) => d.status === 'ready_for_review')
