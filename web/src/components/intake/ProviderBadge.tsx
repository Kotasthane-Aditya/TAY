import { Cpu, Sparkles } from 'lucide-react'
import { cn } from '@/lib/format'

const FALLBACK_HINT = 'Gemini is not configured or unavailable — using built-in rules'

/** Shows which engine produced an AI result: Gemini, or the built-in rules fallback. */
export function ProviderBadge({ provider, className }: { provider?: 'gemini' | 'heuristic'; className?: string }) {
  if (!provider) return null
  const gemini = provider === 'gemini'
  const hint = gemini ? 'Understood by Google Gemini' : FALLBACK_HINT
  return (
    <span
      tabIndex={0}
      title={hint}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-brand',
        gemini ? 'border-transparent bg-brand-soft text-brand-strong' : 'border-border bg-surface-2 text-muted',
        className,
      )}
    >
      {gemini ? <Sparkles className="h-3.5 w-3.5" aria-hidden /> : <Cpu className="h-3.5 w-3.5" aria-hidden />}
      {gemini ? 'Gemini' : 'Basic extraction'}
      <span className="sr-only">{'. '}
        {hint}
      </span>
    </span>
  )
}
