import { AlertTriangle, Loader2, Sparkles } from 'lucide-react'
import { Segmented } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import type { AudienceMode } from '@/lib/audience'
import { useT } from '@/i18n'

export type AudienceStatus = 'idle' | 'thinking' | 'suggested' | 'failed'

export interface AudienceInfo {
  status: AudienceStatus
  group?: string
  needsPeople?: boolean
  confidence?: number
}

/** One line under the choice: what the AI is doing or picked. Renders nothing when there is nothing to say. */
export function AudienceNote({ info, className }: { info?: AudienceInfo; className?: string }) {
  const { t } = useT()
  if (!info || info.status === 'idle') return null
  const base = cn('flex items-center gap-1.5 text-xs', className)
  if (info.status === 'thinking')
    return (
      <p role="status" className={cn(base, 'text-subtle')}>
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
        {t('AI is choosing who this is for…')}
      </p>
    )
  if (info.status === 'failed' || info.needsPeople)
    return (
      <p role="status" className={cn(base, 'font-medium text-warning')}>
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {info.status === 'failed' ? t('Couldn’t suggest people. Choose them yourself.') : info.group ? t('Nobody under you matches “{group}”. Choose people yourself.', { group: info.group }) : t('Choose at least one person')}
      </p>
    )
  if (!info.group) return null
  const unsure = (info.confidence ?? 1) < 0.6
  return (
    <p role="status" className={cn(base, unsure ? 'font-medium text-warning' : 'text-brand-strong')}>
      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">
        {t('AI picked: {group}', { group: info.group })}
        {unsure && ` · ${t('Please check')}`}
      </span>
    </p>
  )
}

/** Only me / Only others / Me & others, with the AI's pick underneath. */
export function AudienceControl({ mode, onMode, info, onSuggest, canSuggest }: { mode: AudienceMode; onMode: (m: AudienceMode) => void; info?: AudienceInfo; onSuggest?: () => void; canSuggest?: boolean }) {
  const { t } = useT()
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-fg">{t('Who is this task for?')}</span>
        {onSuggest && (
          <button
            type="button"
            onClick={onSuggest}
            disabled={!canSuggest || info?.status === 'thinking'}
            className="inline-flex items-center gap-1 rounded text-xs font-medium text-brand-strong hover:underline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {t('Suggest people with AI')}
          </button>
        )}
      </div>
      <div>
        <Segmented<AudienceMode>
          label={t('Who is this task for?')}
          value={mode}
          onChange={onMode}
          fullWidthOnMobile
          options={[
            { value: 'me', label: t('Only me') },
            { value: 'others', label: t('Only others') },
            { value: 'me_and_others', label: t('Me & others') },
          ]}
        />
      </div>
      <AudienceNote info={info} />
    </div>
  )
}
