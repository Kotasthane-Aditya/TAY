// Quick add: type or say "remind me on 31 Dec to wish Aditya happy birthday" (any language), check what the assistant
// understood, save. Typed and spoken text both go through POST /ai/parse-celebration.
import { useRef, useState } from 'react'
import { AlertCircle, Mic, PencilLine, Plus, Sparkles, Square, Trash2 } from 'lucide-react'
import type { CelebrationCandidate } from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi, celebrationsApi } from '@/api/services'
import { ProviderBadge } from '@/components/intake/ProviderBadge'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Badge, Button, Card, Spinner } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { candidateToDraft, draftIssues, toRequest, type CelebrationDraft, type CelebrationField } from '@/lib/celebrations'
import { AUTO, DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, SERVER_LANGUAGE_OPTIONS } from '@/lib/voice/languages'
import { AUTO_NEEDS_SERVER_MESSAGE } from '@/lib/voice/plan'
import { useAuthStore } from '@/store/authStore'
import { useSyncStore } from '@/store/syncStore'
import { toast } from '@/store/uiStore'
import { useQuickVoice } from '@/features/expenses/useQuickVoice'
import { useT } from '@/i18n'
import { KindIcon } from '@/features/admin/components/celebrations'
import { CelebrationFields, dayMonthLabel } from './CelebrationFields'
import { CelebrationVoiceNotices } from './CelebrationVoiceNotices'
import { draftMonthDay } from '@/lib/celebrations'

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

interface Parsed {
  extractionId?: string
  provider: 'gemini' | 'heuristic'
  drafts: CelebrationDraft[]
}

export function QuickAddCelebration({ onSaved, onManual }: { onSaved: () => void; onManual: (prefill?: { name: string }) => void }) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const online = useSyncStore((s) => s.online)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<false | 'parse' | 'save'>(false)
  const [parsed, setParsed] = useState<Parsed>()
  const [message, setMessage] = useState<string>()
  const [showErrors, setShowErrors] = useState(false)
  const [announce, setAnnounce] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const v = useQuickVoice({ setText, profileLanguage: user?.language })
  const { voiceLanguage } = v
  const micTitle = v.micBlock === 'checking' ? 'Checking voice input…' : v.micBlock === 'auto' ? AUTO_NEEDS_SERVER_MESSAGE : v.micBlock ? t('Voice input isn’t available here') : undefined
  const micDisabled = !v.active && (!!v.micBlock || v.transcribing)

  const parse = async () => {
    const input = text.trim()
    if (input.length < 2) {
      setMessage(t('Type or say it first, e.g. “Remind me on 31 Dec to wish Aditya happy birthday”.'))
      inputRef.current?.focus()
      return
    }
    if (v.active) v.onMicClick()
    if (!online) return setMessage(t('You’re offline. Reconnect to add a date by typing or speaking, or use Add manually.'))
    setBusy('parse')
    setMessage(undefined)
    try {
      const res = await aiApi.parseCelebration({
        text: input,
        language: v.parseLanguage,
        timezone: user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
        referenceTime: new Date().toISOString(),
        source: v.usedVoice ? 'voice' : 'text',
      })
      const drafts = (res.celebrations ?? []).map((c: CelebrationCandidate) => candidateToDraft(c))
      if (!drafts.length) {
        setParsed(undefined)
        setMessage(t('I couldn’t find a birthday or anniversary in that. Try “Priya’s birthday is on 14 March”, or add it manually.'))
        return
      }
      setParsed({ extractionId: res.extractionId, provider: res.provider, drafts })
      setShowErrors(false)
      setAnnounce(t('{count, plural, one {# date ready to confirm} other {# dates ready to confirm}}', { count: drafts.length }))
    } catch (e) {
      const err = e as ApiError
      setMessage(err.code === 'AI_UNAVAILABLE' || err.retryable ? t('The assistant is unavailable right now. Use Add manually — your text has been kept.') : err.message || t('Something went wrong'))
    } finally {
      setBusy(false)
    }
  }

  const update = (id: string, patch: Partial<CelebrationDraft>, field?: CelebrationField) =>
    setParsed((p) => p && { ...p, drafts: p.drafts.map((d) => (d.candidateId === id ? { ...d, ...patch, corrections: field && !d.corrections.includes(field) ? [...d.corrections, field] : d.corrections } : d)) })

  const save = async () => {
    if (!parsed) return
    const drafts = parsed.drafts
    if (drafts.some((d) => Object.keys(draftIssues(d)).length)) {
      setShowErrors(true)
      return setMessage(t('Fix the highlighted fields before saving.'))
    }
    setBusy('save')
    setMessage(undefined)
    let saved = 0
    try {
      for (const d of drafts) {
        await celebrationsApi.create(toRequest(d, 'ai'))
        saved++
        if (parsed.extractionId) void aiApi.feedback({ extractionId: parsed.extractionId, candidateId: d.candidateId, corrections: [], accepted: true }).catch(() => {})
        // Drop each saved card so a retry after a failure never saves twice.
        setParsed((p) => p && { ...p, drafts: p.drafts.filter((x) => x.candidateId !== d.candidateId) })
      }
      toast({ kind: 'success', title: saved === 1 ? t('Date saved') : t('{count} dates saved', { count: saved }), body: t('You’ll get a reminder on the day.') })
      setParsed(undefined)
      setText('')
      v.reset()
      setAnnounce(t('Saved'))
      onSaved()
      inputRef.current?.focus()
    } catch (e) {
      if (saved) onSaved()
      setMessage(e instanceof ApiError && e.code === 'OFFLINE' ? t('You’re offline. Try again when you’re connected.') : (e as Error).message || t('Couldn’t save'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-3 sm:p-4">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault()
          void parse()
        }}
      >
        <label htmlFor="quick-celebration" className="sr-only">
          {t('Add a birthday or anniversary by typing or speaking')}
        </label>
        <div className="relative flex-1">
          <input
            ref={inputRef}
            id="quick-celebration"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('Type or speak: remind me on 31 Dec to wish Aditya happy birthday')}
            autoComplete="off"
            maxLength={500}
            className={cn(
              'h-11 w-full rounded-lg border border-border bg-surface pl-3 text-sm text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none',
              v.recording ? 'pr-24' : 'pr-12',
            )}
          />
          {v.recording && (
            <span className="absolute top-1/2 right-11 -translate-y-1/2 font-mono text-xs text-danger tabular-nums" aria-label={t('Recording {time}', { time: mmss(v.elapsedMs) })}>
              {mmss(v.elapsedMs)}
            </span>
          )}
          <button
            type="button"
            onClick={v.onMicClick}
            disabled={micDisabled}
            aria-pressed={v.active}
            aria-label={v.recording ? t('Stop recording') : v.dictating ? t('Stop dictation') : v.transcribing ? t('Transcribing') : t('Speak a birthday or anniversary')}
            title={micTitle}
            className={cn(
              'absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50',
              v.active ? 'animate-pulse bg-danger text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {v.transcribing ? <Spinner label={t('Transcribing your recording')} /> : v.active ? <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
          </button>
        </div>
        <div className="flex gap-2">
          <select
            aria-label={t('Voice language')}
            value={voiceLanguage}
            disabled={v.active || v.transcribing}
            onChange={(e) => v.setVoiceLanguage(e.target.value)}
            className="h-11 w-[5.5rem] min-w-0 shrink-0 rounded-lg border border-border bg-surface px-2 text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none disabled:opacity-50"
          >
            {SERVER_LANGUAGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.value === AUTO ? t('Auto') : o.label}
              </option>
            ))}
            <optgroup label={DEVICE_ONLY_GROUP_LABEL}>
              {DEVICE_ONLY_LANGUAGE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          </select>
          <Button type="submit" className="h-11 min-w-0 flex-1 px-3 sm:flex-none sm:px-4" loading={busy === 'parse'} disabled={!!busy} icon={<Plus className="h-4 w-4" aria-hidden />}>
            {t('Add')}
          </Button>
          <Button type="button" variant="secondary" className="h-11 min-w-0 flex-1 px-3 sm:flex-none sm:px-4 max-sm:[&>svg]:hidden" icon={<PencilLine className="h-4 w-4" aria-hidden />} onClick={() => onManual()} disabled={!!busy}>
            {t('Add manually')}
          </Button>
        </div>
      </form>
      <p className="mt-1.5 text-xs text-subtle">
        {v.recording ? <span className="text-fg">{t('Recording… tap the square to stop.')}</span> : v.dictating ? <span className="text-fg">{v.interim || t('Listening…')}</span> : v.transcribing ? t('Transcribing…') : t('Works in any language. The assistant finds the name and the date for you to confirm.')}
      </p>

      <CelebrationVoiceNotices v={v} setVoiceLanguage={v.setVoiceLanguage} />
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      {message && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{message}</span>
          {!parsed && (
            <Button type="button" size="sm" variant="secondary" onClick={() => onManual()}>
              {t('Add manually')}
            </Button>
          )}
        </div>
      )}

      {parsed && parsed.drafts.length > 0 && (
        <div className="mt-4 flex flex-col gap-3" aria-label={t('Confirm dates')} role="group">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-medium text-fg">
              {t('Check and save')}
              <ProviderBadge provider={parsed.provider} />
            </p>
            <p className="text-xs text-subtle">{t('Nothing is saved until you confirm')}</p>
          </div>
          {parsed.drafts.map((d, i) => {
            const md = draftMonthDay(d)
            const errors = showErrors ? draftIssues(d) : undefined
            return (
              <article key={d.candidateId} aria-label={d.name ? `${d.kind === 'birthday' ? t('Birthday') : t('Anniversary')} · ${d.name}` : t('Date {n}', { n: i + 1 })} className="rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
                    <KindIcon kind={d.kind} />
                    <span className="truncate">
                      {d.kind === 'birthday' ? t('Birthday') : t('Anniversary')}
                      {d.name ? ` · ${d.name}` : ''}
                      {md ? ` · ${dayMonthLabel(md.month, md.day)}` : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-normal text-brand-strong">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden />
                      <span className="sr-only sm:not-sr-only">{t('AI suggested')}</span>
                    </span>
                    {d.confidence !== undefined && d.confidence < 0.6 && <Badge tone="warning">{t('Please check')}</Badge>}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setParsed((p) => p && { ...p, drafts: p.drafts.filter((x) => x.candidateId !== d.candidateId) })}
                    disabled={busy === 'save'}
                    className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand"
                    aria-label={t('Remove this date')}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </header>
                <div className="p-4">
                  {d.sourceText && (
                    <p className="mb-3 text-xs text-subtle">
                      {t('Heard:')} <q className="text-muted">{d.sourceText}</q>
                    </p>
                  )}
                  <CelebrationFields idPrefix={`cel-${d.candidateId}`} values={d} errors={errors} disabled={busy === 'save'} onChange={(patch, field) => update(d.candidateId, patch, field)} />
                </div>
              </article>
            )
          })}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => setParsed(undefined)} disabled={busy === 'save'}>
              {t('Cancel')}
            </Button>
            <Button type="button" loading={busy === 'save'} disabled={!!busy} onClick={() => void save()}>
              {parsed.drafts.length === 1 ? t('Save date') : t('Save {count} dates', { count: parsed.drafts.length })}
            </Button>
          </div>
        </div>
      )}
      {v.speechConfig && <SpeechConsentDialog open={!!v.consentOpen} disclosure={v.speechConfig.consent.disclosure} onAllow={v.allowConsent} onDecline={v.declineConsent} />}
    </Card>
  )
}
