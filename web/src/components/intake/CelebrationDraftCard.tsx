// Editable birthday / anniversary suggestion in the capture review. Nothing is saved until the user confirms.
// Saved under "My dates" (Birthdays & anniversaries), not as a task. Part of the AI review screen (plain English, see i18n/exclude.json).
import { useId } from 'react'
import { Sparkles } from 'lucide-react'
import { KindSwitcher } from '@/components/intake/KindSwitcher'
import { Badge } from '@/components/ui/primitives'
import type { CaptureKind } from '@/lib/smartCapture'
import { cn } from '@/lib/format'
import { draftIssues, draftMonthDay, type CelebrationDraft, type CelebrationField } from '@/lib/celebrations'
import { KindIcon } from '@/features/admin/components/celebrations'
import { CelebrationFields, dayMonthLabel } from '@/features/celebrations/CelebrationFields'

interface Props {
  draft: CelebrationDraft
  index: number
  total: number
  onChange: (patch: Partial<CelebrationDraft>, field?: CelebrationField) => void
  disabled?: boolean
  showErrors?: boolean
  /** The kind badge becomes a switch (task / expense / income / birthday / anniversary). */
  onKindChange?: (kind: CaptureKind) => void
}

export const celebrationDraftPrefix = (candidateId: string) => `cel-${candidateId}`

export function CelebrationDraftCard({ draft: d, index, total, onChange, disabled, showErrors, onKindChange }: Props) {
  const uid = useId()
  const md = draftMonthDay(d)
  const errors = d.include && showErrors ? draftIssues(d) : undefined
  return (
    <article aria-labelledby={`${uid}-h`} className="rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 id={`${uid}-h`} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
          <KindIcon kind={d.kind} />
          <span className="truncate">
            {d.kind === 'birthday' ? 'Birthday' : 'Anniversary'}
            {d.name ? ` · ${d.name}` : ''}
            {md ? ` · ${dayMonthLabel(md.month, md.day)}` : ''}
            {total > 1 ? ` (${index + 1} of ${total})` : ''}
          </span>
          {onKindChange && <KindSwitcher kind={d.kind} onChange={onKindChange} disabled={disabled} />}
          <span className="inline-flex items-center gap-1 text-xs font-normal text-brand-strong">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only sm:not-sr-only">AI suggested</span>
          </span>
          {d.confidence !== undefined && d.confidence < 0.6 && <Badge tone="warning">Please check</Badge>}
        </h3>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-fg">
          <input type="checkbox" checked={d.include} disabled={disabled} onChange={(e) => onChange({ include: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" aria-describedby={`${uid}-h`} />
          Include
        </label>
      </header>
      <div className={cn('p-4', !d.include && 'opacity-50')} aria-disabled={!d.include || undefined}>
        {!d.include && <p className="mb-3 text-xs text-subtle">Excluded — this date won’t be saved.</p>}
        {d.sourceText && (
          <p className="mb-3 text-xs text-subtle">
            Heard: <q className="text-muted">{d.sourceText}</q>
          </p>
        )}
        <CelebrationFields idPrefix={celebrationDraftPrefix(d.candidateId)} values={d} errors={errors} disabled={disabled || !d.include} onChange={(patch, field) => onChange(patch, field)} />
        <p className="mt-3 text-xs text-subtle">Saved to My dates under Birthdays & anniversaries, with a reminder on the day.</p>
      </div>
    </article>
  )
}
