import { resolveTaskKind, type TaskKind } from '@/lib/taskKind'
import { useAuthStore } from '@/store/authStore'
import { useUiStore } from '@/store/uiStore'

/** The Individual / Organizational choice in effect: URL, legacy link, remembered choice, default. Undefined for individual accounts. */
export function useTaskKind(params: URLSearchParams): TaskKind | undefined {
  const isBusiness = useAuthStore((s) => s.user?.accountType === 'business')
  const stored = useUiStore((s) => s.taskKind)
  return resolveTaskKind({ kind: params.get('kind'), scope: params.get('scope'), stored, isBusiness })
}
