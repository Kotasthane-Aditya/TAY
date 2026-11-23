import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Branding } from '@/types/models'
import type { TaskKind } from '@/lib/taskKind'

export type ThemePref = 'light' | 'dark' | 'system'

export interface Toast {
  id: number
  kind: 'success' | 'error' | 'info' | 'warning'
  title: string
  body?: string
}

interface UiState {
  theme: ThemePref
  sidebarCollapsed: boolean
  taskView: 'list' | 'kanban' | 'calendar'
  /** Last Individual / Organizational choice on the Tasks page (business accounts); unset until the first choice. */
  taskKind?: TaskKind
  branding?: Branding
  toasts: Toast[]
  setTheme(t: ThemePref): void
  toggleSidebar(): void
  setTaskView(v: UiState['taskView']): void
  setTaskKind(k: TaskKind): void
  applyBranding(b?: Branding): void
  toast(t: Omit<Toast, 'id'>): void
  dismiss(id: number): void
}

const DEFAULT_BRAND = '#4f46e5'

function resolvedTheme(pref: ThemePref) {
  if (pref !== 'system') return pref
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyThemeToDom(pref: ThemePref) {
  document.documentElement.dataset.theme = resolvedTheme(pref)
}

/** Picks black or white text for a given brand colour (WCAG relative luminance). */
export function contrastText(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  return L > 0.4 ? '#111827' : '#ffffff'
}

let toastSeq = 0

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'system',
      sidebarCollapsed: false,
      taskView: 'list',
      toasts: [],
      setTheme(theme) {
        applyThemeToDom(theme)
        set({ theme })
      },
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setTaskView: (taskView) => set({ taskView }),
      setTaskKind: (taskKind) => set({ taskKind }),
      applyBranding(branding) {
        const color = branding?.primaryColor && /^#[0-9a-f]{6}$/i.test(branding.primaryColor) ? branding.primaryColor : DEFAULT_BRAND
        const root = document.documentElement
        root.style.setProperty('--brand', color)
        root.style.setProperty('--brand-fg', contrastText(color))
        document.title = branding?.appName || 'tay.co.in'
        set({ branding })
      },
      toast(t) {
        const id = ++toastSeq
        set({ toasts: [...get().toasts, { ...t, id }] })
        setTimeout(() => get().dismiss(id), t.kind === 'error' ? 7000 : 4000)
      },
      dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
    }),
    {
      name: 'tm_ui',
      partialize: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed, taskView: s.taskView, taskKind: s.taskKind }),
    },
  ),
)

export const toast = (t: Omit<Toast, 'id'>) => useUiStore.getState().toast(t)

if (typeof window !== 'undefined') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (useUiStore.getState().theme === 'system') applyThemeToDom('system')
  })
}
