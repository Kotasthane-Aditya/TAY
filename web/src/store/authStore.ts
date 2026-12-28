import { create } from 'zustand'
import type * as C from '@/api/contracts'
import { authApi } from '@/api/services'
import { setUnauthenticatedHandler } from '@/api/http'
import { tokenStorage } from '@/lib/tokenStorage'
import { localDb } from '@/offline/db'
import type { Organization, Permission, User } from '@/types/models'
import { useUiStore } from './uiStore'
import { flushPendingLanguage, resetLanguageForSignOut } from '@/i18n'

type Status = 'booting' | 'anonymous' | 'authenticated'

interface AuthState {
  status: Status
  user?: User
  organization?: Organization
  /**
   * Where to land once onboarding completes. Onboarding flips `user.onboarded`, which makes the
   * onboarding route's guard redirect immediately — this tells the guard where to send the user.
   */
  afterOnboardingPath?: string
  bootstrap(): Promise<void>
  login(b: C.LoginRequest): Promise<User>
  acceptSession(s: C.AuthSession): void
  refresh(): Promise<void>
  setUser(u: User, org?: Organization): void
  setOrganization(org: Organization): void
  logout(): Promise<void>
}

const CACHED_PROFILE = 'tm_profile'

function cacheProfile(user?: User, org?: Organization) {
  try {
    if (user) localStorage.setItem(CACHED_PROFILE, JSON.stringify({ user, org }))
    else localStorage.removeItem(CACHED_PROFILE)
  } catch {
    /* ignore */
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'booting',

  async bootstrap() {
    if (!tokenStorage.getAccess()) return set({ status: 'anonymous' })
    try {
      const { user, organization } = await authApi.me()
      get().setUser(user, organization)
    } catch (e) {
      // Offline boot: fall back to the cached profile so offline capture still works.
      const cached = (() => {
        try {
          return JSON.parse(localStorage.getItem(CACHED_PROFILE) ?? 'null') as { user: User; org?: Organization } | null
        } catch {
          return null
        }
      })()
      if ((e as { retryable?: boolean }).retryable && cached) get().setUser(cached.user, cached.org)
      else {
        tokenStorage.clear()
        set({ status: 'anonymous', user: undefined, organization: undefined })
      }
    }
  },

  async login(b) {
    const s = await authApi.login(b)
    get().acceptSession(s)
    return s.user
  },

  acceptSession(s) {
    tokenStorage.set(s.accessToken, s.refreshToken)
    get().setUser(s.user, s.organization)
  },

  async refresh() {
    const { user, organization } = await authApi.me()
    get().setUser(user, organization)
  },

  setUser(user, organization) {
    cacheProfile(user, organization)
    useUiStore.getState().applyBranding(organization?.branding)
    set({ status: 'authenticated', user, organization })
  },

  setOrganization(org) {
    cacheProfile(get().user, org)
    useUiStore.getState().applyBranding(org.branding)
    set({ organization: org })
  },

  async logout() {
    await flushPendingLanguage().catch(() => undefined) // while the token is still valid
    try {
      await authApi.logout(tokenStorage.getRefresh())
    } catch {
      /* best effort */
    }
    tokenStorage.clear()
    cacheProfile(undefined)
    // Clear everything device-local so the next user never syncs this user's queue.
    await Promise.all([localDb.tasks.clear(), localDb.expenses.clear(), localDb.outbox.clear(), localDb.drafts.clear(), localDb.kv.clear()])
    useUiStore.getState().applyBranding(undefined)
    resetLanguageForSignOut() // the sign-in page starts in English; signing in restores the account's language
    set({ status: 'anonymous', user: undefined, organization: undefined, afterOnboardingPath: undefined })
  },
}))

setUnauthenticatedHandler(() => {
  tokenStorage.clear()
  useAuthStore.setState({ status: 'anonymous', user: undefined, organization: undefined })
})

// ---------- Selectors / helpers ----------

export function hasPermission(user: User | undefined, p: Permission | Permission[]) {
  if (!user) return false
  const list = Array.isArray(p) ? p : [p]
  return list.some((x) => user.permissions.includes(x))
}

export function usePermission(p: Permission | Permission[]) {
  return useAuthStore((s) => hasPermission(s.user, p))
}

/** Admin portal is available to business users holding any admin-ish permission. */
export const ADMIN_PORTAL_PERMS: Permission[] = ['task.view_all', 'task.assign', 'task.bulk', 'employee.manage', 'category.manage', 'extension.approve', 'report.view', 'org.manage', 'branding.manage', 'role.manage', 'notification_rules.manage']

export function canUseAdminPortal(user?: User) {
  return !!user && user.accountType === 'business' && hasPermission(user, ADMIN_PORTAL_PERMS)
}

export function homePathFor(user?: User) {
  if (!user) return '/login'
  if (!user.onboarded) return '/onboarding'
  return '/app/tasks'
}

export function isDirectReport(user: User | undefined, person: { id: string; reportsTo?: string }) {
  if (!user || person.id === user.id || !person.reportsTo) return false
  const targets = [user.jobRole, user.designationName, user.name]
    .filter((s): s is string => !!s?.trim())
    .map((s) => s.trim().toLowerCase())
  const reportTargets = person.reportsTo
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return reportTargets.some((t) => targets.includes(t))
}

export function hasDirectReports(user: User | undefined, people: { id: string; reportsTo?: string }[]) {
  return people.some((p) => isDirectReport(user, p))
}
