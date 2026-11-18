// "Rough book" quick add: type or dictate "Spent 450 on a cab", confirm the parsed entries, save.
import { useRef, useState } from 'react'
import { AlertCircle, Mic, MicOff, PencilLine, Plus } from 'lucide-react'
import type { ExpenseCandidate } from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi } from '@/api/services'
import { ExpenseDraftCard } from '@/components/expenses/ExpenseDraftCard'
import { expenseDraftIssues, parseAmountInput, toExpenseDraft, type ExpenseDraft } from '@/components/expenses/expenseDraft'
import { ProviderBadge } from '@/components/intake/ProviderBadge'
import { Button, Card } from '@/components/ui/primitives'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { cn } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { useAuthStore } from '@/store/authStore'
import { expenseCommands } from '@/store/expenseStore'
import { useSyncStore } from '@/store/syncStore'
import { toast } from '@/store/uiStore'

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
  const [interim, setInterim] = useState('')
  const [usedVoice, setUsedVoice] = useState(false)
  const [busy, setBusy] = useState<false | 'parse' | 'save'>(false)
  const [parsed, setParsed] = useState<Parsed>()
  const [message, setMessage] = useState<string>()
  const [announce, setAnnounce] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const speech = useSpeechRecognition({
    lang: user?.language || 'en-IN',
    onFinal: (t) => setText((prev) => `${prev} ${t}`.trim()),
    onInterim: setInterim,
  })

  const toggleMic = () => {
    if (speech.listening) {
      speech.stop()
      setAnnounce('Stopped listening')
      return
    }
    if (speech.start()) {
      setUsedVoice(true)
      setAnnounce('Listening — say what you spent')
    }
  }

  const parse = async () => {
    const t = text.trim()
    if (t.length < 2) {
      setMessage('Type or say what you spent, e.g. “Spent 450 on a cab to the client office”.')
      inputRef.current?.focus()
      return
    }
    if (speech.listening) speech.stop()
    setBusy('parse')
    setMessage(undefined)
    const source = usedVoice ? 'voice' : 'text'
    try {
      let result: Parsed
      try {
        if (!online) throw new ApiError(0, 'OFFLINE', 'offline')
        const res = await aiApi.parseExpense({
          text: t,
          language: user?.language || 'en-IN',
          timezone: user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
          referenceTime: new Date().toISOString(),
          source,
        })
        result = { extractionId: res.extractionId, provider: res.provider, drafts: res.expenses.map(toExpenseDraft), source }
      } catch (e) {
        if (!(e instanceof ApiError) || !(e.retryable || e.code === 'AI_UNAVAILABLE')) throw e
        result = { provider: 'heuristic', drafts: (await parseLocally(t, currency)).map(toExpenseDraft), source }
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
      setUsedVoice(false)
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
            className="h-11 w-full rounded-lg border border-border bg-surface pr-12 pl-3 text-sm text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none"
          />
          {speech.supported && (
            <button
              type="button"
              onClick={toggleMic}
              aria-pressed={speech.listening}
              aria-label={speech.listening ? 'Stop dictation' : 'Dictate an expense'}
              className={cn(
                'absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-brand',
                speech.listening ? 'animate-pulse bg-danger text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
              )}
            >
              {speech.listening ? <MicOff className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="submit" className="h-11 flex-1 sm:flex-none" loading={busy === 'parse'} disabled={!!busy} icon={<Plus className="h-4 w-4" aria-hidden />}>
            Add
          </Button>
          <Button type="button" variant="secondary" className="h-11 flex-1 sm:flex-none" icon={<PencilLine className="h-4 w-4" aria-hidden />} onClick={() => onManual()} disabled={!!busy}>
            Manual entry
          </Button>
        </div>
      </form>
      <p id="quick-expense-hint" className="mt-1.5 text-xs text-subtle">
        {speech.listening ? (
          <span className="text-fg">{interim || 'Listening…'}</span>
        ) : online ? (
          'Type or dictate — the assistant fills in amount, category and date for you to confirm.'
        ) : (
          'You’re offline — built-in rules will read it and it will sync later.'
        )}
      </p>
      {speech.error && <p className="mt-1 text-xs text-warning">{speech.error}</p>}
      <p className="sr-only" aria-live="polite">
        {announce}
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
    </Card>
  )
}
