// Reference data used across screens (categories, people, teams). Loaded once per session
// and cached in IndexedDB so offline forms still have their dropdowns.
import { create } from 'zustand'
import { authApi, hierarchyApi, orgApi, type DirectoryEntry } from '@/api/services'
import { localDb } from '@/offline/db'
import type { Category, Designation, Team } from '@/types/models'
import { useAuthStore } from './authStore'

interface LookupState {
  categories: Category[]
  people: DirectoryEntry[]
  teams: Team[]
  /** The organisation's posts, so "all the Operations Executives" can be turned into the people who hold that post. */
  designations: Designation[]
  loaded: boolean
  load(force?: boolean): Promise<void>
  category(id?: string): Category | undefined
  person(id?: string): DirectoryEntry | undefined
}

export const useLookupStore = create<LookupState>((set, get) => ({
  categories: [],
  people: [],
  teams: [],
  designations: [],
  loaded: false,

  async load(force = false) {
    if (get().loaded && !force) return
    const user = useAuthStore.getState().user
    try {
      const [categories, people, teams, designations] = await Promise.all([
        orgApi.categories(),
        authApi.directory(),
        user?.orgId ? orgApi.teams() : Promise.resolve([]),
        // Posts are a nice-to-have for the pickers: an older server or a hiccup here must not lose the rest.
        user?.orgId ? hierarchyApi.list().catch(() => [] as Designation[]) : Promise.resolve([] as Designation[]),
      ])
      set({ categories, people, teams, designations, loaded: true })
      await localDb.kv.put({ key: 'lookups', value: { categories, people, teams, designations } })
    } catch {
      const cached = (await localDb.kv.get('lookups'))?.value as Pick<LookupState, 'categories' | 'people' | 'teams' | 'designations'> | undefined
      if (cached) set({ ...cached, designations: cached.designations ?? [], loaded: true })
    }
  },

  category: (id) => (id ? get().categories.find((c) => c.id === id) : undefined),
  person: (id) => (id ? get().people.find((p) => p.id === id) : undefined),
}))
