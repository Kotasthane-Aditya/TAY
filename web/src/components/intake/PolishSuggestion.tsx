// "Improve with AI" suggestion panel for the task form: per-field diff with Apply / Apply all / Dismiss.
import type { ReactNode } from 'react'
import { ArrowRight, Check, Sparkles, X } from 'lucide-react'
import type { PolishTaskResponse } from '@/api/contracts'
import { Badge, Button } from '@/components/ui/primitives'
import { fmtDate, PRIORITY_LABEL } from '@/lib/format'
import { ProviderBadge } from './ProviderBadge'

export type PolishField = 'title' | 'description' | 'categoryId' | 'priority' | 'tags' | 'dueAt' | 'followUp'

export interface PolishRow {
  field: PolishField
  label: string
  current: ReactNode
  suggested: ReactNode
}

interface Props {
  suggestion: PolishTaskResponse
  rows: PolishRow[]
  applied: PolishField[]
  onApply: (field: PolishField) => void
  onApplyAll: () => void
  onDismiss: () => void
  onUndo?: () => void
}

export function PolishSuggestion({ suggestion, rows, applied, onApply, onApplyAll, onDismiss, onUndo }: Props) {
  const pending = rows.filter((r) => !applied.includes(r.field))
  return (
    <section aria-labelledby="ai-suggestion-title" className="rounded-xl border border-brand/30 bg-brand-soft/40 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ai-suggestion-title" className="flex items-center gap-2 text-sm font-semibold text-fg">
          <Sparkles className="h-4 w-4 text-brand" aria-hidden />
          AI suggestion
          <ProviderBadge provider={suggestion.provider} />
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {onUndo && (
            <Button type="button" size="sm" variant="secondary" onClick={onUndo}>
              Undo
            </Button>
          )}
          {pending.length > 0 && (
            <Button type="button" size="sm" icon={<Check className="h-4 w-4" aria-hidden />} onClick={onApplyAll}>
              Apply all
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" icon={<X className="h-4 w-4" aria-hidden />} onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-muted" aria-live="polite">
        {rows.length === 0
          ? 'Looks good already — the assistant has no changes to suggest.'
          : pending.length === 0
            ? 'All suggestions applied. Review the form, then save when ready.'
            : `${pending.length} suggested change${pending.length === 1 ? '' : 's'}. Nothing is saved until you press Save.`}
      </p>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {rows.map((r) => {
            const done = applied.includes(r.field)
            return (
              <li key={r.field} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="text-xs font-medium text-subtle">{r.label}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {!done && (
                      <>
                        <span className="text-muted line-through decoration-subtle">{r.current}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-subtle" aria-label="becomes" />
                      </>
                    )}
                    <span className="font-medium break-words text-fg">{r.suggested}</span>
                  </div>
                </div>
                {done ? (
                  <Badge tone="success" className="self-start sm:self-center">
                    <Check className="h-3 w-3" aria-hidden /> Applied
                  </Badge>
                ) : (
                  <Button type="button" size="sm" variant="secondary" className="self-start sm:self-center" onClick={() => onApply(r.field)} aria-label={`Apply suggested ${r.label.toLowerCase()}`}>
                    Apply
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export const fmtPolishDue = (s: PolishTaskResponse) => (s.dueAt ? `${fmtDate(s.dueAt, true)}${s.dueAtPhrase ? ` (“${s.dueAtPhrase}”)` : ''}` : '')
export const fmtPriority = (p: keyof typeof PRIORITY_LABEL) => PRIORITY_LABEL[p]
