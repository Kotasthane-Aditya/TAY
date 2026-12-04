// "What I understood" chip row: one chip per kind that was found (Task · Expense · Income · Birthday · Anniversary) with its
// count, and a line for how the money splits between personal and organizational. Plain English (see i18n/exclude.json).
import { cn } from '@/lib/format'
import { countChips, ownershipSummary, type CaptureCounts } from '@/lib/smartCapture'
import { KIND_LOOK } from './KindSwitcher'

export function CaptureChips({ counts, className }: { counts: CaptureCounts; className?: string }) {
  const chips = countChips(counts)
  if (!chips.length) return null
  const split = ownershipSummary(counts)
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)} data-testid="capture-chips">
      <span className="text-xs font-medium text-subtle">Understood:</span>
      {chips.map((c) => {
        const { icon: Icon, tone } = KIND_LOOK[c.kind]
        return (
          <span key={c.kind} data-kind={c.kind} className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium', tone)}>
            <Icon className="h-3 w-3" aria-hidden />
            {c.label}
          </span>
        )
      })}
      {split && <span className="text-xs text-subtle">({split})</span>}
    </div>
  )
}
