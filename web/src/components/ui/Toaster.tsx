import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useUiStore } from '@/store/uiStore'
import { cn } from '@/lib/format'
import { useT } from '@/i18n'

const icons = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle }
const colors = { success: 'text-success', error: 'text-danger', info: 'text-info', warning: 'text-warning' }

export function Toaster() {
  const { t } = useT()
  const toasts = useUiStore((s) => s.toasts)
  const dismiss = useUiStore((s) => s.dismiss)
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-20 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2 lg:bottom-4">
      {toasts.map((toast) => {
        const Icon = icons[toast.kind]
        return (
          <div key={toast.id} role={toast.kind === 'error' ? 'alert' : 'status'} className="animate-slide-in pointer-events-auto flex gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-[var(--shadow-pop)]">
            <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', colors[toast.kind])} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-fg">{toast.title}</p>
              {toast.body && <p className="mt-0.5 text-sm text-muted">{toast.body}</p>}
            </div>
            <button onClick={() => dismiss(toast.id)} className="text-subtle hover:text-fg" aria-label={t('Dismiss notification')}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
