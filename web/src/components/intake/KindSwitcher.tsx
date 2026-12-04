// The kind badge on every card of the capture review: it says what the assistant took the item for (Task, Expense, Income,
// Birthday, Anniversary) and doubles as the control to change it. Plain English like the rest of the AI review (see i18n/exclude.json).
import { Cake, ChevronDown, HandCoins, Heart, ListChecks, type LucideIcon, Wallet } from 'lucide-react'
import { cn } from '@/lib/format'
import { CAPTURE_KINDS, KIND_LABEL, type CaptureKind } from '@/lib/smartCapture'

export const KIND_LOOK: Record<CaptureKind, { icon: LucideIcon; tone: string }> = {
  task: { icon: ListChecks, tone: 'border-brand/30 bg-brand-soft text-brand-strong' },
  expense: { icon: Wallet, tone: 'border-warning/30 bg-warning-soft text-warning' },
  income: { icon: HandCoins, tone: 'border-success/30 bg-success-soft text-success' },
  birthday: { icon: Cake, tone: 'border-info/30 bg-info-soft text-info' },
  anniversary: { icon: Heart, tone: 'border-info/30 bg-info-soft text-info' },
}

/** A plain, non-interactive badge (used where the kind can't be changed). */
export function KindBadge({ kind, className }: { kind: CaptureKind; className?: string }) {
  const { icon: Icon, tone } = KIND_LOOK[kind]
  return (
    <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium', tone, className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {KIND_LABEL[kind]}
    </span>
  )
}

/** The badge as a select: pick another kind and the card turns into that kind. */
export function KindSwitcher({ kind, onChange, disabled, id }: { kind: CaptureKind; onChange: (k: CaptureKind) => void; disabled?: boolean; id?: string }) {
  const { icon: Icon, tone } = KIND_LOOK[kind]
  return (
    <span className={cn('relative inline-flex h-7 items-center rounded-full border text-xs font-medium focus-within:outline-2 focus-within:outline-brand', tone, disabled && 'opacity-60')}>
      <Icon className="pointer-events-none absolute left-2.5 h-3.5 w-3.5" aria-hidden />
      <select
        id={id}
        aria-label="What is this?"
        title="Change what this is: task, expense, income, birthday or anniversary"
        value={kind}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as CaptureKind)}
        className="h-full cursor-pointer appearance-none rounded-full bg-transparent py-0 pr-7 pl-8 text-xs font-medium focus:outline-none disabled:cursor-not-allowed"
      >
        {CAPTURE_KINDS.map((k) => (
          <option key={k} value={k} className="bg-surface text-fg">
            {KIND_LABEL[k]}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5" aria-hidden />
    </span>
  )
}
