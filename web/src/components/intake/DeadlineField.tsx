import { useId } from 'react'
import { addDays, isFriday, nextFriday, nextMonday, setHours, setMinutes, startOfDay } from 'date-fns'
import { AlertTriangle } from 'lucide-react'
import { cn, fmtDate, fromLocalInput, toLocalInput } from '@/lib/format'

const at = (d: Date, h: number) => setMinutes(setHours(startOfDay(d), h), 0)

/** Common one-tap deadlines. `value` undefined means "no deadline". */
export function quickDeadlines(now = new Date()): { label: string; value?: string }[] {
  const todaySix = at(now, 18)
  const friday = isFriday(now) && now < todaySix ? todaySix : at(nextFriday(now), 18)
  return [
    { label: 'Today 6 PM', value: (todaySix > now ? todaySix : at(addDays(now, 1), 18)).toISOString() },
    { label: 'Tomorrow 9 AM', value: at(addDays(now, 1), 9).toISOString() },
    { label: 'This Friday 6 PM', value: friday.toISOString() },
    { label: 'Next week', value: at(nextMonday(now), 9).toISOString() },
    { label: 'No deadline', value: undefined },
  ]
}

export type DeadlineChangeVia = 'manual' | 'alternative' | 'chip'

export interface DeadlineFieldProps {
  /** id for the datetime-local input (so an external label can point at it). */
  id?: string
  value?: string
  onChange: (iso: string | undefined, via: DeadlineChangeVia) => void
  /** Phrase the AI resolved the deadline from. */
  phrase?: string
  /** True when the AI found a deadline at all. */
  detected: boolean
  ambiguous?: boolean
  confirmed?: boolean
  alternatives?: { label: string; value: string }[]
  invalid?: boolean
  describedBy?: string
}

/** Deadline editor used on extraction review: datetime input, ambiguity resolver, quick chips. */
export function DeadlineField({ id, value, onChange, phrase, detected, ambiguous, confirmed, alternatives, invalid, describedBy }: DeadlineFieldProps) {
  const auto = useId()
  const inputId = id ?? auto
  const captionId = `${inputId}-caption`
  const needsChoice = ambiguous && !confirmed && !!alternatives?.length

  return (
    <div className="flex flex-col gap-2">
      <input
        id={inputId}
        type="datetime-local"
        value={toLocalInput(value)}
        onChange={(e) => onChange(fromLocalInput(e.target.value), 'manual')}
        aria-invalid={invalid || needsChoice || undefined}
        aria-describedby={[captionId, describedBy].filter(Boolean).join(' ')}
        className={cn(
          'h-10 w-full rounded-lg border bg-surface px-3 text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none sm:max-w-xs',
          needsChoice || invalid ? 'border-warning' : 'border-border',
        )}
      />
      <p id={captionId} className="text-xs text-subtle">
        {detected && phrase ? (
          <>Detected from “{phrase}”</>
        ) : detected ? (
          <>Estimated — no explicit deadline was mentioned</>
        ) : value ? (
          <>Set manually · {fmtDate(value, true)}</>
        ) : (
          <>No deadline detected</>
        )}
      </p>

      {needsChoice && (
        <fieldset className="rounded-lg border border-warning/40 bg-warning-soft p-3">
          <legend className="sr-only">Choose what “{phrase}” means</legend>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />‘{phrase}’ could mean:
          </p>
          <div className="flex flex-col gap-1.5">
            {alternatives!.map((alt) => (
              <label key={alt.value} className="flex cursor-pointer items-center gap-2 text-sm text-fg">
                <input type="radio" name={`${inputId}-alt`} value={alt.value} onChange={() => onChange(alt.value, 'alternative')} className="h-4 w-4 accent-[var(--brand)]" />
                {alt.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!detected && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick deadlines">
          {quickDeadlines().map((q) => {
            const selected = q.value ? toLocalInput(q.value) === toLocalInput(value) : !value
            return (
              <button
                key={q.label}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(q.value, 'chip')}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand',
                  selected ? 'border-transparent bg-brand-soft text-brand-strong' : 'border-border text-muted hover:border-border-strong hover:text-fg',
                )}
              >
                {q.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
