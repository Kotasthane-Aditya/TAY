import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertCircle, AlertTriangle, Cake, CheckCircle2, ChevronDown, CloudOff, ListChecks, Mic, PencilLine, Sparkles, Trash2, Wallet } from 'lucide-react'
import { ExpenseDraftCard } from '@/components/expenses/ExpenseDraftCard'
import { expenseDraftIssues, expenseFieldId } from '@/components/expenses/expenseDraft'
import { ProviderBadge } from '@/components/intake/ProviderBadge'
import { CelebrationDraftCard, celebrationDraftPrefix } from '@/components/intake/CelebrationDraftCard'
import { celebrationFieldId, dayMonthLabel } from '@/features/celebrations/CelebrationFields'
import { draftIssues, type CelebrationField } from '@/lib/celebrations'
import { fmtMoney } from '@/lib/money'
import { CandidateCard, candidateFieldId } from '@/components/intake/CandidateCard'
import { CandidateMarker } from '@/components/intake/highlight'
import { TranscriptPanel } from '@/components/intake/TranscriptPanel'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Button, Card, CardHeader, EmptyState } from '@/components/ui/primitives'
import { localDb } from '@/offline/db'
import { reviewSummary, useIntakeStore } from '@/store/intakeStore'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'

interface Issue {
  key: string
  label: string
  index: number
  targetId: string
  kind: 'title' | 'deadline' | 'expense' | 'celebration'
}

function focusField(issue: Issue) {
  const el =
    issue.kind === 'deadline'
      ? (document.querySelector<HTMLInputElement>(`input[name="${issue.targetId}-alt"]`) ?? document.getElementById(issue.targetId))
      : document.getElementById(issue.targetId)
  if (!el) return
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  ;(el as HTMLElement).focus({ preventScroll: true })
}

export default function ReviewExtractionPage() {
  const navigate = useNavigate()
  const status = useIntakeStore((s) => s.status)
  const transcript = useIntakeStore((s) => s.transcript)
  const candidates = useIntakeStore((s) => s.candidates)
  const expenses = useIntakeStore((s) => s.expenses)
  const savedExpenses = useIntakeStore((s) => s.savedExpenses)
  const celebrations = useIntakeStore((s) => s.celebrations)
  const savedCelebrations = useIntakeStore((s) => s.savedCelebrations)
  const extraction = useIntakeStore((s) => s.extraction)
  const error = useIntakeStore((s) => s.error)
  const savedTaskIds = useIntakeStore((s) => s.savedTaskIds)
  const queuedSaves = useIntakeStore((s) => s.queuedSaves)
  const draftId = useIntakeStore((s) => s.draftId)
  const store = useIntakeStore.getState

  const [activeId, setActiveId] = useState<string>()
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const doneRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void useLookupStore.getState().load()
  }, [])

  useEffect(() => {
    if (status === 'done') doneRef.current?.focus()
  }, [status])

  const n = candidates.length
  const selected = candidates.filter((c) => c.include)
  const k = selected.length
  const m = expenses.length
  const ke = expenses.filter((x) => x.include).length
  const c = celebrations.length
  const kc = celebrations.filter((x) => x.include).length
  const issues: Issue[] = useMemo(() => {
    const list: Issue[] = []
    candidates.forEach((c, i) => {
      if (!c.include) return
      if (!c.title.trim()) list.push({ key: `${c.candidateId}-t`, label: `Task ${i + 1}: add a title`, index: i, targetId: candidateFieldId(c.candidateId, 'title'), kind: 'title' })
      if (!c.deadlineConfirmed) list.push({ key: `${c.candidateId}-d`, label: `Task ${i + 1}: confirm what “${c.original.deadline.phrase ?? 'the deadline'}” means`, index: i, targetId: candidateFieldId(c.candidateId, 'deadline'), kind: 'deadline' })
    })
    expenses.forEach((x, i) => {
      if (!x.include) return
      const errs = expenseDraftIssues(x)
      const first = (['amount', 'description', 'spentOn'] as const).find((f) => errs[f])
      if (first) list.push({ key: `${x.candidateId}-x`, label: `Expense ${i + 1}: ${errs[first]!.toLowerCase()}`, index: -1, targetId: expenseFieldId(x.candidateId, first), kind: 'expense' })
    })
    celebrations.forEach((x, i) => {
      if (!x.include) return
      const errs = draftIssues(x)
      const first = (['name', 'month', 'day', 'year', 'note'] as CelebrationField[]).find((f) => errs[f])
      if (first) list.push({ key: `${x.candidateId}-c`, label: `Date ${i + 1}: ${errs[first]!.toLowerCase()}`, index: -1, targetId: celebrationFieldId(celebrationDraftPrefix(x.candidateId), first), kind: 'celebration' })
    })
    return list
  }, [candidates, expenses, celebrations])

  const saving = status === 'saving'
  const blocked = issues.length > 0 || k + ke + kc === 0

  const save = async () => {
    await store().confirm()
  }

  const discard = async () => {
    setConfirmDiscard(false)
    if (draftId) {
      await localDb.drafts.delete(draftId).catch(() => {})
      void useSyncStore.getState().refresh()
    }
    store().reset()
    navigate('/app/capture')
  }

  const editTranscript = () => {
    store().setStatus('idle')
    navigate('/app/capture')
  }

  // ---------- Done ----------
  if (status === 'done') {
    const count = savedTaskIds.length
    const xCount = savedExpenses.length
    const cCount = savedCelebrations.length
    return (
      <div className="mx-auto max-w-2xl">
        <div ref={doneRef} tabIndex={-1} className="outline-none"><Card className="p-6">
          <div role="status" aria-live="polite" className="text-center">
            {queuedSaves > 0 ? <CloudOff className="mx-auto mb-3 h-10 w-10 text-warning" aria-hidden /> : <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden />}
            <h1 className="text-xl font-semibold text-fg">
              {reviewSummary(count, xCount, cCount)} {queuedSaves > 0 ? 'saved offline — will sync' : 'saved'}
            </h1>
            {queuedSaves > 0 && <p className="mt-1 text-sm text-muted">{queuedSaves} will be sent to the server when you’re back online.</p>}
          </div>
          {count > 0 && <ul className="mt-5 divide-y divide-border rounded-lg border border-border" aria-label="Saved tasks">
            {savedTaskIds.map((id, i) => {
              const title = selected[i]?.title.trim() || `Task ${i + 1}`
              const local = id.startsWith('local_')
              return (
                <li key={id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 truncate text-fg">{title}</span>
                  {local ? (
                    <Link to="/app/sync" className="shrink-0 text-xs font-medium text-warning hover:underline">
                      Waiting to sync
                    </Link>
                  ) : (
                    <Link to={`/app/tasks/${id}`} className="shrink-0 text-xs font-medium text-brand-strong hover:underline">
                      Open
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>}
          {xCount > 0 && (
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border" aria-label="Saved expenses">
              {savedExpenses.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2 text-fg">
                    <Wallet className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
                    <span className="truncate">{x.description}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="font-medium text-fg tabular-nums">{fmtMoney(x.amount, x.currency)}</span>
                    {x.queued ? (
                      <Link to="/app/sync" className="text-xs font-medium text-warning hover:underline">
                        Waiting to sync
                      </Link>
                    ) : (
                      <Link to="/app/accounts" className="text-xs font-medium text-brand-strong hover:underline">
                        View
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {cCount > 0 && (
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border" aria-label="Saved birthdays and anniversaries">
              {savedCelebrations.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2 text-fg">
                    <Cake className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
                    <span className="truncate">
                      {x.kind === 'birthday' ? 'Birthday' : 'Anniversary'} · {x.name} · {dayMonthLabel(x.month, x.day)}
                    </span>
                  </span>
                  <Link to="/app/celebrations" className="shrink-0 text-xs font-medium text-brand-strong hover:underline">
                    View
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              variant="secondary"
              icon={<Mic className="h-4 w-4" aria-hidden />}
              onClick={() => {
                store().reset()
                navigate('/app/capture')
              }}
            >
              Capture more
            </Button>
            {xCount > 0 && (
              <Button
                variant={count > 0 ? 'secondary' : 'primary'}
                icon={<Wallet className="h-4 w-4" aria-hidden />}
                onClick={() => {
                  store().reset()
                  navigate('/app/accounts')
                }}
              >
                Go to accounts
              </Button>
            )}
            {cCount > 0 && (
              <Button
                variant={count > 0 || xCount > 0 ? 'secondary' : 'primary'}
                icon={<Cake className="h-4 w-4" aria-hidden />}
                onClick={() => {
                  store().reset()
                  navigate('/app/celebrations')
                }}
              >
                Go to birthdays
              </Button>
            )}
            {count > 0 && (
              <Button
                icon={<ListChecks className="h-4 w-4" aria-hidden />}
                onClick={() => {
                  store().reset()
                  navigate('/app/tasks')
                }}
              >
                Go to tasks
              </Button>
            )}
          </div>
        </Card></div>
      </div>
    )
  }

  // ---------- Nothing to review ----------
  if (!n && !m && !c) {
    return (
      <Card>
        <EmptyState
          icon={<Sparkles className="h-6 w-6" aria-hidden />}
          title="Nothing to review yet"
          body="Speak or type your tasks first — the assistant will show what it understood here before anything is saved."
          action={
            <Link to="/app/capture" className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-brand-fg hover:bg-brand-strong">
              <Mic className="h-4 w-4" aria-hidden />
              Go to voice assistant
            </Link>
          }
        />
      </Card>
    )
  }

  const transcriptPanel = (
    <TranscriptPanel transcript={transcript} candidates={candidates} discardedText={extraction?.discardedText} activeId={activeId} onActivate={setActiveId} />
  )

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">Review what the assistant understood</h1>
          <p className="mt-1 text-sm text-muted">
            {reviewSummary(n, m, c)} found · nothing is saved until you confirm
          </p>
          {extraction && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-subtle">
              <ProviderBadge provider={extraction.provider ?? 'heuristic'} />
              Model {extraction.modelVersion} · Prompt {extraction.promptVersion} · {extraction.latencyMs} ms
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" icon={<Sparkles className="h-4 w-4" aria-hidden />} onClick={() => store().acceptAll()} disabled={saving}>
            Accept all suggestions
          </Button>
          <Button variant="ghost" size="sm" icon={<PencilLine className="h-4 w-4" aria-hidden />} onClick={editTranscript} disabled={saving}>
            Edit transcript
          </Button>
          <Button variant="ghost" size="sm" className="text-danger hover:text-danger" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirmDiscard(true)} disabled={saving}>
            Discard
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Transcript: collapsible on mobile, sticky column on desktop */}
        <details className="group rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)] lg:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            Transcript
            <ChevronDown className="h-4 w-4 text-subtle transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t border-border px-4 py-3">{transcriptPanel}</div>
        </details>
        <aside className="hidden lg:col-span-1 lg:block" aria-label="Transcript">
          <Card className="sticky top-4">
            <CardHeader title="Transcript" subtitle="Highlights show where each task came from" />
            <div className="scroll-thin max-h-[calc(100vh-10rem)] overflow-y-auto px-5 py-4">{transcriptPanel}</div>
          </Card>
        </aside>

        <div className="flex flex-col gap-6 lg:col-span-2">
          {n > 0 && (
            <section className="flex flex-col gap-4" aria-label="Extracted tasks">
              {candidates.map((c, i) => (
                <CandidateCard key={c.candidateId} draft={c} index={i} total={n} active={activeId === c.candidateId} onActivate={setActiveId} />
              ))}
            </section>
          )}
          {c > 0 && (
            <section className="flex flex-col gap-3" aria-labelledby="dates-detected">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="dates-detected" className="flex items-center gap-2 text-base font-semibold text-fg">
                  <Cake className="h-5 w-5 text-brand" aria-hidden />
                  Birthdays &amp; anniversaries detected
                </h2>
                <p className="text-xs text-subtle">Saved to My dates (not as tasks)</p>
              </div>
              {celebrations.map((x, i) => (
                <CelebrationDraftCard key={x.candidateId} draft={x} index={i} total={c} disabled={saving} showErrors onChange={(patch, field) => store().updateCelebration(x.candidateId, patch, field)} />
              ))}
            </section>
          )}
          {m > 0 && (
            <section className="flex flex-col gap-3" aria-labelledby="expenses-detected">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="expenses-detected" className="flex items-center gap-2 text-base font-semibold text-fg">
                  <Wallet className="h-5 w-5 text-brand" aria-hidden />
                  Expenses detected
                </h2>
                <p className="text-xs text-subtle">Saved to your accounts (expenses)</p>
              </div>
              {expenses.map((x, i) => (
                <ExpenseDraftCard key={x.candidateId} draft={x} index={i} total={m} disabled={saving} showErrors onChange={(patch, field) => store().updateExpense(x.candidateId, patch, field)} />
              ))}
            </section>
          )}
        </div>
      </div>

      {/* Sticky footer */}
      <div className="sticky bottom-16 z-20 -mx-4 border-t border-border bg-surface/95 px-4 py-3 shadow-[var(--shadow-pop)] backdrop-blur sm:-mx-6 sm:px-6 lg:bottom-0 lg:mx-0 lg:rounded-t-xl lg:border-x">
        {error && (
          <p role="alert" className="mb-2 flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0" aria-live="polite">
            <p className="text-sm font-medium text-fg">
              {[n > 0 && `${k} of ${n} task${n === 1 ? '' : 's'}`, m > 0 && `${ke} of ${m} expense${m === 1 ? '' : 's'}`, c > 0 && `${kc} of ${c} date${c === 1 ? '' : 's'}`].filter(Boolean).join(' · ')} selected
            </p>
            {issues.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Needs attention before saving">
                {issues.map((iss) => (
                  <li key={iss.key}>
                    <button
                      type="button"
                      onClick={() => focusField(iss)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft py-0.5 pr-2.5 pl-0.5 text-xs font-medium text-warning hover:underline focus-visible:outline-2 focus-visible:outline-brand"
                    >
                      {iss.index >= 0 ? <CandidateMarker index={iss.index} /> : iss.kind === 'celebration' ? <Cake className="ml-1.5 h-3 w-3" aria-hidden /> : <Wallet className="ml-1.5 h-3 w-3" aria-hidden />}
                      <AlertTriangle className="h-3 w-3" aria-hidden />
                      {iss.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {k + ke + kc === 0 && <p className="mt-1 text-xs text-subtle">Select at least one item to save.</p>}
          </div>
          <Button size="lg" onClick={() => void save()} loading={saving} disabled={blocked || saving} className="w-full sm:w-auto">
            {saving ? 'Saving…' : `Save ${reviewSummary(k, ke, kc)}`}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => void discard()}
        title={c > 0 && !n && !m ? 'Discard these dates?' : m > 0 && !n ? 'Discard these expenses?' : 'Discard these tasks?'}
        body="Everything extracted and the transcript will be thrown away. Nothing has been saved yet."
        confirmLabel="Discard"
        danger
      />
    </div>
  )
}
