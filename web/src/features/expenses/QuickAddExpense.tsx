// "Rough book" quick add: type or dictate "Spent 450 on a cab", confirm the parsed entries, save.
import { useRef, useState } from 'react'
import { AlertCircle, Info, Mic, PencilLine, Plus, RotateCcw, Square } from 'lucide-react'
import type { ExpenseCandidate } from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi } from '@/api/services'
import { ExpenseDraftCard } from '@/components/expenses/ExpenseDraftCard'
import { expenseDraftIssues, parseAmountInput, toExpenseDraft, type ExpenseDraft } from '@/components/expenses/expenseDraft'
import { ProviderBadge } from '@/components/intake/ProviderBadge'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Badge, Button, Card, Spinner } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { AUTO, DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, isServerCapable, languageLabel, SERVER_LANGUAGE_OPTIONS } from '@/lib/voice/languages'
import { AUTO_NEEDS_SERVER_MESSAGE } from '@/lib/voice/plan'
import { useAuthStore } from '@/store/authStore'
import { expenseCommands } from '@/store/expenseStore'
import { useSyncStore } from '@/store/syncStore'
import { toast } from '@/store/uiStore'
import { useQuickVoice } from './useQuickVoice'

const PICK_CHOICES = ['mr-IN', 'hi-IN', 'en-IN'] as const

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

interface Parsed {
  extractionId?: string
  provider: 'gemini' | 'heuristic'
  drafts: ExpenseDraft[]
  source: 'voice' | 'text'
}

/** Offline (or AI outage) fallback: the same built-in rules the server falls back to, loaded on demand. */
async function parseLocally(text: string, currency: string): Promise<ExpenseCandidate[]> {
  const { parseExpenses } = await import('@/api/mock/nlp')
  return parseExpenses(text, new Date(), currency, { requireCue: false })
}

export function QuickAddExpense({ currency, onManual }: { currency: string; onManual: (prefill?: { description: string }) => void }) {
  const user = useAuthStore((s) => s.user)
  const online = useSyncStore((s) => s.online)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<false | 'parse' | 'save'>(false)
  const [parsed, setParsed] = useState<Parsed>()
  const [message, setMessage] = useState<string>()
  const [announce, setAnnounce] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const v = useQuickVoice({ setText, profileLanguage: user?.language })
  const { voiceLanguage } = v
  const interim = v.interim
  const micTitle = v.micBlock === 'checking' ? 'Checking voice input…' : v.micBlock === 'auto' ? AUTO_NEEDS_SERVER_MESSAGE : v.micBlock ? 'Voice input isn’t available here' : undefined
  const micDisabled = !v.active && (!!v.micBlock || v.transcribing)

  const parse = async () => {
    const t = text.trim()
    if (t.length < 2) {
      setMessage('Type or say what you spent, e.g. “Spent 450 on a cab to the client office”.')
      inputRef.current?.focus()
      return
    }
    if (v.active) v.onMicClick()
    setBusy('parse')
    setMessage(undefined)
    const source = v.usedVoice ? 'voice' : 'text'
    try {
      let result: Parsed
      try {
        if (!online) throw new ApiError(0, 'OFFLINE', 'offline')
        const res = await aiApi.parseExpense({
          text: t,
          language: v.parseLanguage,
          timezone: user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
          referenceTime: new Date().toISOString(),
          source,
        })
        result = { extractionId: res.extractionId, provider: res.provider, drafts: res.expenses.map((c) => toExpenseDraft({ ...c, type: 'expense' }, user?.accountType)), source }
      } catch (e) {
        if (!(e instanceof ApiError) || !(e.retryable || e.code === 'AI_UNAVAILABLE')) throw e
        result = { provider: 'heuristic', drafts: (await parseLocally(t, currency)).map((c) => toExpenseDraft({ ...c, type: 'expense' }, user?.accountType)), source }
      }
      if (!result.drafts.length) {
        setParsed(undefined)
        setMessage('Couldn’t find an amount in that. Try “Spent 450 on a cab”, or enter it manually.')
        return
      }
      setParsed(result)
      setShowErrors(false)
      setAnnounce(`${result.drafts.length} expense${result.drafts.length === 1 ? '' : 's'} ready to confirm`)
    } catch (e) {
      setMessage((e as Error).message || 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const update = (id: string, patch: Partial<ExpenseDraft>, field?: ExpenseDraft['corrections'][number]) =>
    setParsed((p) =>
      p && {
        ...p,
        drafts: p.drafts.map((d) => (d.candidateId === id ? { ...d, ...patch, corrections: field && !d.corrections.includes(field) ? [...d.corrections, field] : d.corrections } : d)),
      },
    )

  const save = async () => {
    if (!parsed) return
    const drafts = parsed.drafts.filter((d) => d.include)
    if (drafts.some((d) => Object.keys(expenseDraftIssues(d)).length)) {
      setShowErrors(true)
      setMessage('Fix the highlighted fields before saving.')
      return
    }
    setBusy('save')
    setMessage(undefined)
    let queued = 0
    let saved = 0
    try {
      for (const d of drafts) {
        const res = await expenseCommands.create({
          ownership: d.ownership,
          amount: parseAmountInput(d.amount),
          currency: d.currency,
          category: d.category,
          description: d.description.trim(),
          spentOn: d.spentOn,
          merchant: d.merchant.trim() || undefined,
          paymentMethod: d.paymentMethod,
          source: parsed.source,
          extraction: parsed.extractionId ? { extractionId: parsed.extractionId, candidateId: d.candidateId, corrections: d.corrections } : undefined,
        })
        saved++
        if (res.queued) queued++
        // Drop each saved card so a retry after a failure never saves twice.
        setParsed((p) => p && { ...p, drafts: p.drafts.filter((x) => x.candidateId !== d.candidateId) })
      }
      const total = drafts.reduce((a, d) => a + parseAmountInput(d.amount), 0)
      toast(
        queued
          ? { kind: 'warning', title: `Saved offline`, body: `${saved} expense${saved === 1 ? '' : 's'} will sync when you’re back online.` }
          : { kind: 'success', title: saved === 1 ? 'Expense added' : `${saved} expenses added`, body: fmtMoney(total, drafts[0]?.currency ?? currency) },
      )
      setParsed(undefined)
      setText('')
      v.reset()
      setAnnounce('Saved')
      inputRef.current?.focus()
    } catch (e) {
      setMessage((e as Error).message || 'Couldn’t save')
    } finally {
      setBusy(false)
    }
  }

  const drafts = parsed?.drafts ?? []
  const included = drafts.filter((d) => d.include)

  const deviceOnly = !isServerCapable(voiceLanguage)
  let note: string | undefined
  if (!v.micBlock) {
    if (v.plan.mode === 'consent-needed') note = 'Voice transcription needs your permission. You’ll be asked when you tap the microphone.'
    else if (v.plan.mode === 'server' && voiceLanguage === AUTO) note = 'Auto-detect: your words appear after you stop.'
    else if (v.plan.mode === 'server') note = 'Your recording is transcribed when you stop.'
    else if (deviceOnly) note = 'This language is dictated on this device only, using your browser’s speech recognition.'
    else if (v.plan.mode === 'on-device') note = 'Dictation uses your browser’s speech recognition, not our transcription service.'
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
        <label htmlFor="quick-expense" className="sr-only">
          Describe an expense
        </label>
        <div className="relative flex-1">
          <input
            ref={inputRef}
            id="quick-expense"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Spent 450 on a cab to the client office"
            autoComplete="off"
            maxLength={500}
            aria-describedby="quick-expense-hint"
            className={cn(
              'h-11 w-full rounded-lg border border-border bg-surface pl-3 text-sm text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none',
              v.recording ? 'pr-24' : 'pr-12',
            )}
          />
          {v.recording && (
            <span className="absolute top-1/2 right-11 -translate-y-1/2 font-mono text-xs text-danger tabular-nums" aria-label={`Recording ${mmss(v.elapsedMs)}`}>
              {mmss(v.elapsedMs)}
            </span>
          )}
          <button
            type="button"
            onClick={v.onMicClick}
            disabled={micDisabled}
            aria-pressed={v.active}
            aria-label={v.recording ? 'Stop recording' : v.dictating ? 'Stop dictation' : v.transcribing ? 'Transcribing' : 'Dictate an expense'}
            title={micTitle}
            className={cn(
              'absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50',
              v.active ? 'animate-pulse bg-danger text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {v.transcribing ? <Spinner label="Transcribing your recording" /> : v.active ? <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
          </button>
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Voice language"
            value={voiceLanguage}
            disabled={v.active || v.transcribing}
            onChange={(e) => v.setVoiceLanguage(e.target.value)}
            className="h-11 w-[5.5rem] min-w-0 shrink-0 rounded-lg border border-border bg-surface px-2 text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none disabled:opacity-50"
          >
            {SERVER_LANGUAGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.value === AUTO ? 'Auto' : o.label}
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
            Add
          </Button>
          <Button type="button" variant="secondary" className="h-11 min-w-0 flex-1 px-3 sm:flex-none sm:px-4 max-sm:[&>svg]:hidden" icon={<PencilLine className="h-4 w-4" aria-hidden />} onClick={() => onManual()} disabled={!!busy}>
            Add manually
          </Button>
        </div>
      </form>
      <p id="quick-expense-hint" className="mt-1.5 text-xs text-subtle">
        {v.recording ? (
          <span className="text-fg">{voiceLanguage === AUTO ? 'Recording… tap the square to stop.' : 'Recording… tap the square to stop. Transcribed when you stop.'}</span>
        ) : v.dictating ? (
          <span className="text-fg">{interim || 'Listening…'}</span>
        ) : v.transcribing ? (
          'Transcribing…'
        ) : v.micBlock === 'checking' ? (
          'Checking voice input…'
        ) : online ? (
          (note ?? 'Type or dictate — the assistant fills in amount, category and date for you to confirm.')
        ) : (
          'You’re offline — built-in rules will read it and it will sync later.'
        )}
      </p>

      {v.micBlock === 'auto' && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
          <p className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {AUTO_NEEDS_SERVER_MESSAGE}
          </p>
          <div className="flex flex-wrap gap-2">
            {PICK_CHOICES.map((code) => (
              <Button key={code} type="button" size="sm" variant="secondary" onClick={() => v.setVoiceLanguage(code)}>
                {languageLabel(code)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {v.micBlock === 'unsupported' && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Voice recording isn’t supported in this browser. Type the expense instead.
        </p>
      )}
      {v.micBlock === 'no-dictation' && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Voice transcription isn’t available right now and this browser can’t dictate on its own. Type the expense instead.
        </p>
      )}
      {v.recorderError && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {v.recorderError.message}
        </p>
      )}
      {v.speechError && !v.recorderError && <p className="mt-1 text-xs text-warning">{v.speechError}</p>}
      {v.info && (
        <p className="mt-2 flex items-start gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {v.info}
        </p>
      )}
      {!v.transcribing && v.failure && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-danger/30 bg-danger-soft p-3" role="alert">
          <p className="flex items-start gap-2 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {v.failure.message}
          </p>
          {v.failure.canRetry && v.canRetry && (
            <div>
              <Button type="button" size="sm" variant="secondary" onClick={v.retry} icon={<RotateCcw className="h-4 w-4" aria-hidden />}>
                Retry
              </Button>
            </div>
          )}
        </div>
      )}
      {!v.transcribing && v.notice && (
        <div className="mt-2 flex flex-col gap-2">
          {v.notice.detected && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <Badge tone="info">Detected: {languageLabel(v.notice.detected)}</Badge>
            </p>
          )}
          {v.notice.uncertain && (
            <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">
              <p>We couldn’t tell which language you spoke. Check the text, or transcribe the same recording again:</p>
              <div className="flex flex-wrap gap-2">
                {PICK_CHOICES.map((code) => (
                  <Button key={code} type="button" size="sm" variant="secondary" onClick={() => v.transcribeAs(code)}>
                    Transcribe as {languageLabel(code)}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {v.notice.suggested && !v.notice.uncertain && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
              <p>This sounds like {languageLabel(v.notice.suggested)}.</p>
              <Button type="button" size="sm" variant="secondary" onClick={() => v.transcribeAs(v.notice!.suggested!)}>
                Transcribe as {languageLabel(v.notice.suggested)}
              </Button>
            </div>
          )}
          {v.notice.incomplete && <p className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning">Part of the recording may be missing. Check the text.</p>}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {announce || v.announce}
      </p>

      {message && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{message}</span>
          {!parsed && text.trim() && (
            <Button type="button" size="sm" variant="secondary" onClick={() => onManual({ description: text.trim().slice(0, 200) })}>
              Enter manually
            </Button>
          )}
        </div>
      )}

      {parsed && drafts.length > 0 && (
        <div className="mt-4 flex flex-col gap-3" aria-label="Confirm expenses" role="group">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-medium text-fg">
              Check and save
              <ProviderBadge provider={parsed.provider} />
            </p>
            <p className="text-xs text-subtle">Nothing is saved until you confirm</p>
          </div>
          {drafts.map((d, i) => (
            <ExpenseDraftCard
              key={d.candidateId}
              draft={d}
              index={i}
              total={drafts.length}
              mode="remove"
              showErrors={showErrors}
              disabled={busy === 'save'}
              onRemove={() => setParsed((p) => p && { ...p, drafts: p.drafts.filter((x) => x.candidateId !== d.candidateId) })}
              onChange={(patch, field) => update(d.candidateId, patch, field)}
            />
          ))}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => setParsed(undefined)} disabled={busy === 'save'}>
              Cancel
            </Button>
            <Button type="button" loading={busy === 'save'} disabled={!included.length || !!busy} onClick={() => void save()}>
              {included.length === 1 ? 'Save expense' : `Save ${included.length} expenses`}
            </Button>
          </div>
        </div>
      )}
      {v.speechConfig && <SpeechConsentDialog open={!!v.consentOpen} disclosure={v.speechConfig.consent.disclosure} onAllow={v.allowConsent} onDecline={v.declineConsent} />}
    </Card>
  )
}
