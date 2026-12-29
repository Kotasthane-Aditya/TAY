// "Rough book" quick add: type or dictate "Spent 450 on a cab", confirm the parsed entries, save.
import { useRef, useState } from 'react'
import { AlertCircle, Info, Keyboard, Mic, Pause, PencilLine, Play, Plus, RotateCcw, Square } from 'lucide-react'
import type { ExpenseCandidate } from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi } from '@/api/services'
import { ExpenseDraftCard } from '@/components/expenses/ExpenseDraftCard'
import { expenseDraftIssues, parseAmountInput, toExpenseDraft, type ExpenseDraft } from '@/components/expenses/expenseDraft'
import { ProviderBadge } from '@/components/intake/ProviderBadge'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Badge, Button, Card, Segmented, Spinner, Textarea } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { AUTO, DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, languageLabel, SERVER_LANGUAGE_OPTIONS } from '@/lib/voice/languages'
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
  const [mode, setMode] = useState<'voice' | 'type'>('voice')
  const [busy, setBusy] = useState<false | 'parse' | 'save'>(false)
  const [parsed, setParsed] = useState<Parsed>()
  const [message, setMessage] = useState<string>()
  const [announce, setAnnounce] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const v = useQuickVoice({ setText, profileLanguage: user?.language })
  const { voiceLanguage } = v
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


  return (
    <Card className="p-4 sm:p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void parse()
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented<'voice' | 'type'>
            label="Input mode"
            value={mode}
            onChange={(m) => {
              if (v.active) v.onMicClick()
              setMode(m)
            }}
            options={[
              { value: 'voice', label: 'Voice', icon: <Mic className="h-4 w-4" aria-hidden /> },
              { value: 'type', label: 'Type', icon: <Keyboard className="h-4 w-4" aria-hidden /> },
            ]}
          />
          <select
            aria-label="Voice language"
            value={voiceLanguage}
            disabled={v.active || v.transcribing}
            onChange={(e) => v.setVoiceLanguage(e.target.value)}
            className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none disabled:opacity-50"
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
        </div>

        {mode === 'voice' && (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="relative flex h-28 w-28 items-center justify-center">
              {v.active && <span className="animate-pulse-ring absolute inset-2 rounded-full bg-brand" aria-hidden />}
              <button
                type="button"
                onClick={v.onMicClick}
                disabled={micDisabled}
                aria-pressed={v.active}
                aria-label={v.recording ? 'Stop recording' : v.dictating ? 'Stop dictation' : v.transcribing ? 'Transcribing' : 'Dictate an expense'}
                title={micTitle}
                className={cn(
                  'relative flex h-24 w-24 items-center justify-center rounded-full shadow-lg transition-transform focus-visible:ring-4 focus-visible:ring-brand-soft focus-visible:outline-none active:scale-95 disabled:opacity-50',
                  v.active ? 'bg-danger text-white' : 'bg-brand text-brand-fg hover:bg-brand-strong',
                )}
              >
                {v.transcribing ? <Spinner label="Transcribing your recording" /> : v.active ? <Square className="h-8 w-8" fill="currentColor" aria-hidden /> : <Mic className="h-9 w-9" aria-hidden />}
              </button>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className={cn('inline-flex items-center gap-1.5 font-medium', v.recording || v.dictating ? 'text-danger' : 'text-muted')}>
                <span className={cn('h-2 w-2 rounded-full', v.recording || v.dictating ? 'animate-pulse bg-danger' : v.paused ? 'bg-warning' : 'bg-surface-3')} aria-hidden />
                {v.recording ? 'Recording' : v.dictating ? 'Listening' : v.paused ? 'Paused' : v.transcribing ? 'Transcribing' : 'Tap to speak'}
              </span>
              <span className="font-mono text-fg tabular-nums" aria-label={`Recording ${mmss(v.elapsedMs)}`}>
                {mmss(v.elapsedMs)}
              </span>
            </div>
            {v.active && (
              <div className="flex items-center gap-2">
                {v.paused ? (
                  <Button type="button" size="sm" variant="secondary" icon={<Play className="h-4 w-4" aria-hidden />} onClick={v.resume}>
                    Resume
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="secondary" icon={<Pause className="h-4 w-4" aria-hidden />} onClick={v.pause}>
                    Pause
                  </Button>
                )}
                <Button type="button" size="sm" variant="danger" icon={<Square className="h-4 w-4" aria-hidden />} onClick={() => void v.stop()}>
                  Stop
                </Button>
              </div>
            )}
          </div>
        )}

        <div>
          <label htmlFor="quick-expense" className="mb-1.5 block text-sm font-medium text-fg">
            {mode === 'voice' ? 'Transcript' : 'Describe an expense'}
          </label>
          <Textarea
            ref={inputRef}
            id="quick-expense"
            rows={3}
            value={v.dictating && v.interim ? `${text} ${v.interim}`.trim() : text}
            onChange={(e) => setText(e.target.value)}
            placeholder={mode === 'voice' ? 'Your words will appear here…' : 'e.g. Spent 450 on a cab to the client office'}
            maxLength={500}
            disabled={v.active || v.transcribing}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="flex-1 sm:flex-none" loading={busy === 'parse'} disabled={!!busy} icon={<Plus className="h-4 w-4" aria-hidden />}>
            Add
          </Button>
          <Button type="button" variant="secondary" className="flex-1 sm:flex-none" icon={<PencilLine className="h-4 w-4" aria-hidden />} onClick={() => onManual()} disabled={!!busy}>
            Manual entry
          </Button>
        </div>
      </form>
      {!online && (
        <p className="mt-2 text-xs text-subtle">
          You’re offline — built-in rules will read it and it will sync later.
        </p>
      )}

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
