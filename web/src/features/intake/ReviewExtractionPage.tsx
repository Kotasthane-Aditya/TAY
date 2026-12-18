import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertCircle, AlertTriangle, Cake, CheckCircle2, ChevronDown, CloudOff, HandCoins, ListChecks, Mic, PencilLine, Sparkles, Trash2, Wallet } from 'lucide-react'
import { ExpenseDraftCard } from '@/components/expenses/ExpenseDraftCard'
import { expenseDraftIssues, expenseFieldId } from '@/components/expenses/expenseDraft'
import { ProviderBadge } from '@/components/intake/ProviderBadge'
import { CelebrationDraftCard, celebrationDraftPrefix } from '@/components/intake/CelebrationDraftCard'
import { celebrationFieldId, dayMonthLabel } from '@/features/celebrations/CelebrationFields'
import { draftIssues, type CelebrationField } from '@/lib/celebrations'
import { cn } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { OWNERSHIP_LABEL } from '@/lib/accounts'
import { captureCounts, countsSummary, DESTINATION_LABEL, destinationOf, destinationPath, moneyKind, sharedOwnership, singleDestination, type CaptureCounts, type CaptureKind, type Destination } from '@/lib/smartCapture'
import { CaptureChips } from '@/components/intake/CaptureChips'
import { KindBadge } from '@/components/intake/KindSwitcher'
import { CandidateCard, candidateFieldId } from '@/components/intake/CandidateCard'
import { CandidateMarker } from '@/components/intake/highlight'
import { TranscriptPanel } from '@/components/intake/TranscriptPanel'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Button, Card, CardHeader, EmptyState } from '@/components/ui/primitives'
import { localDb } from '@/offline/db'
import { useIntakeStore, type SavedItem } from '@/store/intakeStore'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'
import { toast } from '@/store/uiStore'

interface Issue {
  key: string
  label: string
  index: number
  targetId: string
  kind: 'title' | 'deadline' | 'money' | 'celebration'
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

const moneyNoun = (type: 'expense' | 'income') => (type === 'income' ? 'Income' : 'Expense')

const countsOfSaved = (items: readonly SavedItem[]): CaptureCounts =>
  captureCounts({
    tasks: items.filter((i) => i.kind === 'task').length,
    money: items.filter((i) => i.kind === 'expense' || i.kind === 'income').map((i) => ({ type: i.kind as 'expense' | 'income', ownership: i.ownership })),
    dates: items.filter((i) => i.kind === 'birthday' || i.kind === 'anniversary').map((i) => ({ kind: i.kind })),
  })

const GO_LABEL: Record<Destination, string> = { tasks: 'Go to tasks', expenses: 'Go to expenses', income: 'Go to income', dates: 'Go to birthdays' }
const DEST_ICON = { tasks: ListChecks, expenses: Wallet, income: HandCoins, dates: Cake } as const

/** After a kind switch the card is a different component: scroll to it and focus its first field. */
function landOn(candidateId: string, kind: CaptureKind) {
  window.setTimeout(() => {
    const id = kind === 'task' ? candidateFieldId(candidateId, 'title') : kind === 'birthday' || kind === 'anniversary' ? celebrationFieldId(celebrationDraftPrefix(candidateId), 'name') : expenseFieldId(candidateId, 'amount')
    const el = document.getElementById(id)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    ;(el as HTMLElement | null)?.focus({ preventScroll: true })
  }, 50)
}

/** One card plus what happened to it: saved (locked, never saved twice) or why it couldn't be saved. */
function ItemShell({ saved, error, children }: { saved: boolean; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {saved && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-success" role="status">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Saved — it won’t be saved again
        </p>
      )}
      {error && !saved && (
        <p className="flex items-start gap-1.5 text-xs font-medium text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> Couldn’t save this one: {error}
        </p>
      )}
      <fieldset disabled={saved} className={saved ? 'm-0 min-w-0 border-0 p-0 opacity-60' : 'm-0 min-w-0 border-0 p-0'}>
        {children}
      </fieldset>
    </div>
  )
}

export default function ReviewExtractionPage() {
  const navigate = useNavigate()
  const status = useIntakeStore((s) => s.status)
  const transcript = useIntakeStore((s) => s.transcript)
  const candidates = useIntakeStore((s) => s.candidates)
  const expenses = useIntakeStore((s) => s.expenses)
  const celebrations = useIntakeStore((s) => s.celebrations)
  const savedItems = useIntakeStore((s) => s.savedItems)
  const savedMap = useIntakeStore((s) => s.savedMap)
  const failed = useIntakeStore((s) => s.failed)
  const extraction = useIntakeStore((s) => s.extraction)
  const error = useIntakeStore((s) => s.error)
  const queuedSaves = useIntakeStore((s) => s.queuedSaves)
  const draftId = useIntakeStore((s) => s.draftId)
  const store = useIntakeStore.getState

  const [activeId, setActiveId] = useState<string>()
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const doneRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void useLookupStore.getState().load()
  }, [])

  // Everything saved went to ONE place: go straight there. Mixed destinations (or anything queued offline) stay here with a link each.
  useEffect(() => {
    if (status !== 'done') return
    const { savedItems: items, queuedSaves: queued } = useIntakeStore.getState()
    const dest = singleDestination(items.map((i) => destinationOf(i.kind)))
    if (!dest || queued > 0) {
      doneRef.current?.focus()
      return
    }
    const money = items.filter((i) => i.kind === 'expense' || i.kind === 'income')
    const ownership = money.length ? sharedOwnership(money.map((i) => ({ ownership: i.ownership! }))) : undefined
    toast({ kind: 'success', title: `${countsSummary(countsOfSaved(items))} saved`, body: DESTINATION_LABEL[dest] })
    useIntakeStore.getState().reset()
    navigate(destinationPath(dest, ownership))
  }, [status, navigate])

  const n = candidates.length
  const isSaved = (id: string) => !!savedMap[id]
  const selected = candidates.filter((c) => c.include && !isSaved(c.candidateId))
  const k = selected.length
  const m = expenses.length
  const ke = expenses.filter((x) => x.include && !isSaved(x.candidateId)).length
  const c = celebrations.length
  const kc = celebrations.filter((x) => x.include && !isSaved(x.candidateId)).length
  const foundCounts = captureCounts({ tasks: n, money: expenses, dates: celebrations })
  const selectedCounts = captureCounts({ tasks: k, money: expenses.filter((x) => x.include && !isSaved(x.candidateId)), dates: celebrations.filter((x) => x.include && !isSaved(x.candidateId)) })
  const issues: Issue[] = useMemo(() => {
    const list: Issue[] = []
    candidates.forEach((c, i) => {
      if (!c.include || savedMap[c.candidateId]) return
      if (!c.title.trim()) list.push({ key: `${c.candidateId}-t`, label: `Task ${i + 1}: add a title`, index: i, targetId: candidateFieldId(c.candidateId, 'title'), kind: 'title' })
      if (!c.deadlineConfirmed) list.push({ key: `${c.candidateId}-d`, label: `Task ${i + 1}: confirm what “${c.original.deadline.phrase ?? 'the deadline'}” means`, index: i, targetId: candidateFieldId(c.candidateId, 'deadline'), kind: 'deadline' })
    })
    expenses.forEach((x, i) => {
      if (!x.include || savedMap[x.candidateId]) return
      const errs = expenseDraftIssues(x)
      const first = (['amount', 'description', 'spentOn'] as const).find((f) => errs[f])
      if (first) list.push({ key: `${x.candidateId}-x`, label: `${moneyNoun(moneyKind(x.type))} ${i + 1}: ${errs[first]!.toLowerCase()}`, index: -1, targetId: expenseFieldId(x.candidateId, first), kind: 'money' })
    })
    celebrations.forEach((x, i) => {
      if (!x.include || savedMap[x.candidateId]) return
      const errs = draftIssues(x)
      const first = (['name', 'month', 'day', 'year', 'note'] as CelebrationField[]).find((f) => errs[f])
      if (first) list.push({ key: `${x.candidateId}-c`, label: `Date ${i + 1}: ${errs[first]!.toLowerCase()}`, index: -1, targetId: celebrationFieldId(celebrationDraftPrefix(x.candidateId), first), kind: 'celebration' })
    })
    return list
  }, [candidates, expenses, celebrations, savedMap])

  const saving = status === 'saving'
  const blocked = issues.length > 0 || k + ke + kc === 0

  const save = async () => {
    await store().confirm()
  }

  const convert = (candidateId: string, to: CaptureKind) => {
    store().convertKind(candidateId, to)
    landOn(candidateId, to)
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
    const dests = [...new Set(savedItems.map((x) => destinationOf(x.kind)))]
    const moneySaved = savedItems.filter((x) => x.kind === 'expense' || x.kind === 'income')
    const sharedOwn = moneySaved.length ? sharedOwnership(moneySaved.map((x) => ({ ownership: x.ownership! }))) : undefined
    const hrefOf = (x: SavedItem) => {
      const dest = destinationOf(x.kind)
      return dest === 'tasks' ? `/app/tasks/${x.id}` : destinationPath(dest, x.ownership)
    }
    return (
      <div className="mx-auto max-w-2xl">
        <div ref={doneRef} tabIndex={-1} className="outline-none"><Card className="p-6">
          <div role="status" aria-live="polite" className="text-center">
            {queuedSaves > 0 ? <CloudOff className="mx-auto mb-3 h-10 w-10 text-warning" aria-hidden /> : <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden />}
            <h1 className="text-xl font-semibold text-fg">
              {countsSummary(countsOfSaved(savedItems))} {queuedSaves > 0 ? 'saved offline — will sync' : 'saved'}
            </h1>
            {queuedSaves > 0 && <p className="mt-1 text-sm text-muted">{queuedSaves} will be sent to the server when you’re back online.</p>}
          </div>
          <ul className="mt-5 divide-y divide-border rounded-lg border border-border" aria-label="Saved items" data-testid="saved-items">
            {savedItems.map((x) => {
              const dest = destinationOf(x.kind)
              return (
                <li key={x.candidateId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm" data-dest={dest}>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-fg">
                    <KindBadge kind={x.kind} className="h-6" />
                    <span className="truncate">
                      {x.title}
                      {x.month && x.day ? ` · ${dayMonthLabel(x.month, x.day)}` : ''}
                    </span>
                    {x.ownership && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">{OWNERSHIP_LABEL[x.ownership]}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    {x.amount !== undefined && <span className={x.kind === 'income' ? 'font-medium text-success tabular-nums' : 'font-medium text-fg tabular-nums'}>{x.kind === 'income' ? '+' : ''}{fmtMoney(x.amount, x.currency ?? 'INR')}</span>}
                    {x.queued ? (
                      <Link to="/app/sync" className="text-xs font-medium text-warning hover:underline">
                        Waiting to sync
                      </Link>
                    ) : (
                      <Link to={hrefOf(x)} className="text-xs font-medium text-brand-strong hover:underline" title={DESTINATION_LABEL[dest]}>
                        {dest === 'tasks' ? 'Open' : 'View'} · {DESTINATION_LABEL[dest]}
                      </Link>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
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
            {dests.map((d, i) => {
              const Icon = DEST_ICON[d]
              return (
                <Button
                  key={d}
                  variant={i === dests.length - 1 ? 'primary' : 'secondary'}
                  icon={<Icon className="h-4 w-4" aria-hidden />}
                  onClick={() => {
                    store().reset()
                    navigate(destinationPath(d, d === 'expenses' || d === 'income' ? sharedOwn : undefined))
                  }}
                >
                  {GO_LABEL[d]}
                </Button>
              )
            })}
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
  const taskOverview = (
    <ol className="space-y-1">
      {candidates.map((candidate, i) => (
        <li key={candidate.candidateId}>
          <button
            type="button"
            aria-current={activeId === candidate.candidateId ? 'true' : undefined}
            title={candidate.title}
            onClick={() => {
              setActiveId(candidate.candidateId)
              document.getElementById(candidateFieldId(candidate.candidateId, 'card'))?.scrollIntoView({ block: 'start', behavior: 'smooth' })
            }}
            className={cn(
              'flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand',
              activeId === candidate.candidateId && 'bg-brand-soft',
            )}
          >
            <CandidateMarker index={i} />
            <span className="min-w-0 flex-1">
              <span className="block line-clamp-2 text-sm font-medium text-fg">{candidate.title || 'Untitled task'}</span>
              <span className="block truncate text-xs text-subtle">
                {candidate.dueAt ? `Deadline: ${candidate.original.deadline.phrase || 'detected'}` : 'No deadline detected'}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  )

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">Review what the assistant understood</h1>
          <p className="mt-1 text-sm text-muted">
            {countsSummary(foundCounts)} found · nothing is saved until you confirm
          </p>
          <CaptureChips counts={foundCounts} className="mt-2" />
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
        {n > 0 && (
          <details className="group rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)] lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
              All {n} extracted tasks
              <ChevronDown className="h-4 w-4 text-subtle transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="border-t border-border px-3 py-2">{taskOverview}</div>
          </details>
        )}
        {/* Transcript: collapsible on mobile, sticky column on desktop */}
        <details className="group rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)] lg:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            Transcript
            <ChevronDown className="h-4 w-4 text-subtle transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t border-border px-4 py-3">{transcriptPanel}</div>
        </details>
        <aside className="hidden lg:col-span-1 lg:block" aria-label="Transcript">
          <Card className="sticky top-4 flex max-h-[calc(100vh-6rem)] flex-col overflow-hidden">
            {n > 0 && (
              <section className="shrink-0 border-b border-border px-4 pt-4 pb-2" aria-label="All extracted tasks">
                <h2 className="mb-2 text-sm font-semibold text-fg">All {n} tasks</h2>
                <div className="scroll-thin max-h-60 overflow-y-auto">{taskOverview}</div>
              </section>
            )}
            <CardHeader title="Transcript" subtitle="Highlights show where each task came from" />
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{transcriptPanel}</div>
          </Card>
        </aside>

        <div className="flex flex-col gap-6 lg:col-span-2">
          {n > 0 && (
            <section className="flex flex-col gap-4" aria-label="Extracted tasks">
              {candidates.map((c, i) => (
                <ItemShell key={c.candidateId} saved={isSaved(c.candidateId)} error={failed[c.candidateId]}>
                  <CandidateCard draft={c} index={i} total={n} active={activeId === c.candidateId} onActivate={setActiveId} onKindChange={(to) => convert(c.candidateId, to)} />
                </ItemShell>
              ))}
            </section>
          )}
          {m > 0 && (
            <section className="flex flex-col gap-3" aria-labelledby="expenses-detected">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="expenses-detected" className="flex items-center gap-2 text-base font-semibold text-fg">
                  <Wallet className="h-5 w-5 text-brand" aria-hidden />
                  {foundCounts.income > 0 && foundCounts.expenses > 0 ? 'Expenses & income detected' : foundCounts.income > 0 ? 'Income detected' : 'Expenses detected'}
                </h2>
                <p className="text-xs text-subtle">Saved to Accounts, as personal or organizational</p>
              </div>
              {expenses.map((x, i) => (
                <ItemShell key={x.candidateId} saved={isSaved(x.candidateId)} error={failed[x.candidateId]}>
                  <ExpenseDraftCard draft={x} index={i} total={m} disabled={saving} showErrors onChange={(patch, field) => store().updateExpense(x.candidateId, patch, field)} onKindChange={(to) => convert(x.candidateId, to)} />
                </ItemShell>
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
                <p className="text-xs text-subtle">Saved to Birthdays &amp; anniversaries (not as tasks)</p>
              </div>
              {celebrations.map((x, i) => (
                <ItemShell key={x.candidateId} saved={isSaved(x.candidateId)} error={failed[x.candidateId]}>
                  <CelebrationDraftCard draft={x} index={i} total={c} disabled={saving} showErrors onChange={(patch, field) => store().updateCelebration(x.candidateId, patch, field)} onKindChange={(to) => convert(x.candidateId, to)} />
                </ItemShell>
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
              {[n > 0 && `${k} of ${n} task${n === 1 ? '' : 's'}`, m > 0 && `${ke} of ${m} ${foundCounts.income > 0 && foundCounts.expenses === 0 ? 'income' : foundCounts.income > 0 ? 'expense & income entries' : m === 1 ? 'expense' : 'expenses'}`, c > 0 && `${kc} of ${c} date${c === 1 ? '' : 's'}`].filter(Boolean).join(' · ')} selected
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
            {saving ? 'Saving…' : `Save ${countsSummary(selectedCounts) || 'selected'}`}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => void discard()}
        title={c > 0 && !n && !m ? 'Discard these dates?' : m > 0 && !n ? 'Discard these entries?' : 'Discard these items?'}
        body="Everything extracted and the transcript will be thrown away. Nothing has been saved yet."
        confirmLabel="Discard"
        danger
      />
    </div>
  )
}
