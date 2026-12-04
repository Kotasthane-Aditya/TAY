// Voice / free-text intake state machine.
//
//   idle ──start──▶ listening ◀─pause/resume─▶ paused
//     │                 │ stop
//     └──typed text─────┴──────▶ extracting ──ok──▶ review ──confirm──▶ saving ──▶ done
//                                    │ offline                │ discard
//                                    ▼                        ▼
//                                 queued (IndexedDB draft)   idle
//
// AI output is held as editable `CandidateDraft`s (tasks) and `ExpenseDraft`s (spending mentioned in the same
// input); nothing is saved until the user confirms.
import { create } from 'zustand'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi } from '@/api/services'
import { expenseDraftIssues, parseAmountInput, toExpenseDraft, type ExpenseDraft, type ExpenseField } from '@/components/expenses/expenseDraft'
import { uid } from '@/lib/id'
import { extractionLanguage } from '@/lib/voice/plan'
import { connectivity } from '@/offline/connectivity'
import { localDb, type IntakeDraft } from '@/offline/db'
import type { Priority } from '@/types/models'
import { useAuthStore } from './authStore'
import { expenseCommands } from './expenseStore'
import { taskCommands } from './taskStore'
import { useVoiceStore } from './voiceStore'
import { useUiStore } from './uiStore'
import type { TaskKind } from '@/lib/taskKind'

export type IntakeStatus = 'idle' | 'listening' | 'paused' | 'extracting' | 'review' | 'saving' | 'done' | 'queued' | 'error'

export type EditableField = 'title' | 'description' | 'dueAt' | 'categoryId' | 'tags' | 'priority' | 'followUp' | 'assigneeIds'

export interface CandidateDraft {
  candidateId: string
  include: boolean
  sourceText: string
  title: string
  description: string
  dueAt?: string
  categoryId?: string
  tags: string[]
  priority: Priority
  assigneeIds: string[]
  /** Individual accounts: file as an individual or an organizational task. Unset on older saved drafts (the store then picks the default). */
  kind?: TaskKind
  followUpEnabled: boolean
  followUpNote: string
  followUpDueAt?: string
  followUpUrgency: Priority
  /** Ambiguous deadline must be explicitly confirmed before saving. */
  deadlineConfirmed: boolean
  /** Fields the user changed from the AI suggestion (sent as correction feedback). */
  corrections: EditableField[]
  original: C.TaskCandidate
}

interface IntakeState {
  status: IntakeStatus
  /** Profile language (fallback for extraction). The speech-language preference lives in voiceStore. */
  language: string
  /** Language the server reliably detected for the current transcript (contract §1); undefined otherwise. */
  detectedLanguage?: string
  transcript: string
  interim: string
  startedAt?: number
  durationMs: number
  audio?: Blob
  extraction?: C.ExtractResponse
  candidates: CandidateDraft[]
  expenses: ExpenseDraft[]
  draftId?: string
  source: 'voice' | 'text'
  error?: string
  savedTaskIds: string[]
  savedExpenses: SavedExpense[]
  /** candidateId -> saved id, so a retry after a partial failure never saves twice. */
  savedMap: Record<string, string>
  queuedSaves: number

  setLanguage(l: string): void
  setDetectedLanguage(l: string | undefined): void
  setTranscript(t: string): void
  appendFinal(t: string): void
  setInterim(t: string): void
  setStatus(s: IntakeStatus): void
  setAudio(b: Blob | undefined, durationMs: number): void
  extract(source: 'voice' | 'text'): Promise<void>
  loadDraft(d: IntakeDraft): void
  updateCandidate(id: string, patch: Partial<CandidateDraft>, field?: EditableField): void
  updateExpense(id: string, patch: Partial<ExpenseDraft>, field?: ExpenseField): void
  acceptAll(): void
  confirm(): Promise<void>
  reset(): void
}

/** "2 tasks & 1 expense" */
export function reviewSummary(tasks: number, expenses: number) {
  const t = `${tasks} task${tasks === 1 ? '' : 's'}`
  const e = `${expenses} expense${expenses === 1 ? '' : 's'}`
  if (tasks && expenses) return `${t} & ${e}`
  return expenses ? e : t
}

export interface SavedExpense {
  id: string
  description: string
  amount: number
  currency: string
  queued: boolean
}

function toDraft(c: C.TaskCandidate, userId: string): CandidateDraft {
  return {
    candidateId: c.candidateId,
    include: true,
    sourceText: c.sourceText,
    title: c.actionItem.value,
    description: c.description ?? '',
    dueAt: c.deadline.value,
    categoryId: c.category.categoryId,
    tags: c.tags.value,
    priority: c.priority.value,
    assigneeIds: [userId],
    kind: useUiStore.getState().taskKind ?? 'individual',
    followUpEnabled: c.followUp.required,
    followUpNote: c.followUp.note ?? '',
    followUpDueAt: c.followUp.dueAt,
    followUpUrgency: c.followUp.urgency ?? 'medium',
    deadlineConfirmed: !c.deadline.ambiguous,
    corrections: [],
    original: c,
  }
}

const initial = {
  status: 'idle' as IntakeStatus,
  transcript: '',
  interim: '',
  detectedLanguage: undefined,
  durationMs: 0,
  audio: undefined,
  extraction: undefined,
  candidates: [],
  expenses: [],
  draftId: undefined,
  source: 'voice' as 'voice' | 'text',
  error: undefined,
  savedTaskIds: [],
  savedExpenses: [],
  savedMap: {},
  queuedSaves: 0,
}

export const useIntakeStore = create<IntakeState>((set, get) => ({
  ...initial,
  language: useAuthStore.getState().user?.language ?? 'en-IN',

  setLanguage: (language) => set({ language }),
  setDetectedLanguage: (detectedLanguage) => set({ detectedLanguage }),
  setTranscript: (transcript) => set({ transcript }),
  appendFinal: (t) => set({ transcript: `${get().transcript} ${t}`.trim(), interim: '' }),
  setInterim: (interim) => set({ interim }),
  setStatus: (status) => set({ status }),
  setAudio: (audio, durationMs) => set({ audio, durationMs }),

  async extract(source) {
    const text = get().transcript.trim()
    if (text.length < 3) return set({ status: 'error', error: 'Say or type a little more so the assistant can understand the task.' })
    const user = useAuthStore.getState().user!
    const req: C.ExtractRequest = {
      text,
      language: extractionLanguage({ detectedLanguage: get().detectedLanguage, selected: useVoiceStore.getState().voiceLanguage, profile: user.language || get().language }),
      timezone: user.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      referenceTime: new Date().toISOString(),
      source,
      multi: true,
    }
    const queueOffline = async () => {
      const id = uid('draft')
      await localDb.drafts.put({ id, source, transcript: text, language: req.language, audio: get().audio, durationMs: get().durationMs, referenceTime: req.referenceTime, timezone: req.timezone, createdAt: req.referenceTime, status: 'awaiting_extraction' })
      set({ status: 'queued', draftId: id, source })
    }
    if (!connectivity.isOnline()) return queueOffline()
    set({ status: 'extracting', error: undefined, source })
    try {
      const extraction = await aiApi.extract(req)
      const expenses = extraction.expenses ?? []
      if (!extraction.candidates.length && !expenses.length) return set({ status: 'error', error: 'No task or expense found in that. Try describing the action, e.g. “Send the report to Priya by Friday” or “Spent 450 on a cab”.' })
      set({ extraction, candidates: extraction.candidates.map((c) => toDraft(c, user.id)), expenses: expenses.map(toExpenseDraft), savedMap: {}, status: 'review' })
    } catch (e) {
      const err = e as ApiError
      if (err.retryable) return queueOffline()
      set({ status: 'error', error: err.code === 'AI_UNAVAILABLE' ? 'The AI service is unavailable. Use the form instead — your text has been kept.' : err.message })
    }
  },

  loadDraft(d) {
    const user = useAuthStore.getState().user!
    if (!d.extraction) return
    set({
      ...initial,
      language: d.language,
      transcript: d.transcript,
      extraction: d.extraction,
      candidates: d.extraction.candidates.map((c) => toDraft(c, user.id)),
      expenses: (d.extraction.expenses ?? []).map(toExpenseDraft),
      draftId: d.id,
      source: d.source,
      status: 'review',
    })
  },

  updateCandidate(id, patch, field) {
    set({
      candidates: get().candidates.map((c) => {
        if (c.candidateId !== id) return c
        const corrections = field && !c.corrections.includes(field) ? [...c.corrections, field] : c.corrections
        return { ...c, ...patch, corrections }
      }),
    })
  },

  updateExpense(id, patch, field) {
    set({
      expenses: get().expenses.map((x) => {
        if (x.candidateId !== id) return x
        const corrections = field && !x.corrections.includes(field) ? [...x.corrections, field] : x.corrections
        return { ...x, ...patch, corrections }
      }),
    })
  },

  acceptAll() {
    set({ candidates: get().candidates.map((c) => ({ ...c, include: true })), expenses: get().expenses.map((x) => ({ ...x, include: true })) })
  },

  async confirm() {
    const { candidates, expenses, extraction, draftId, source } = get()
    const toSave = candidates.filter((c) => c.include)
    const expensesToSave = expenses.filter((x) => x.include)
    if (toSave.some((c) => !c.title.trim())) return set({ error: 'Every included task needs a title.' })
    if (toSave.some((c) => !c.deadlineConfirmed)) return set({ error: 'Confirm the highlighted deadlines before saving.' })
    if (expensesToSave.some((x) => Object.keys(expenseDraftIssues(x)).length)) return set({ error: 'Fix the highlighted expense fields before saving.' })
    set({ status: 'saving', error: undefined })
    // Survives a partial failure: anything already saved is skipped on retry.
    const savedMap = { ...get().savedMap }
    const savedExpenses: SavedExpense[] = [...get().savedExpenses]
    try {
      for (const c of toSave) {
        if (savedMap[c.candidateId]) continue
        const res = await taskCommands.create({
          title: c.title.trim(),
          description: c.description || undefined,
          categoryId: c.categoryId,
          tags: c.tags,
          priority: c.priority,
          dueAt: c.dueAt,
          assigneeIds: c.assigneeIds,
          kind: c.kind,
          source: source === 'voice' ? 'voice' : 'form',
          followUp: c.followUpEnabled && c.followUpDueAt ? { note: c.followUpNote || 'Follow up', dueAt: c.followUpDueAt, urgency: c.followUpUrgency, aiGenerated: !c.corrections.includes('followUp') } : undefined,
          extraction: extraction ? { extractionId: extraction.extractionId, candidateId: c.candidateId, corrections: c.corrections } : undefined,
        })
        savedMap[c.candidateId] = res.data.id
        set({ savedMap: { ...savedMap } })
      }
      for (const x of expensesToSave) {
        if (savedMap[x.candidateId]) continue
        const amount = parseAmountInput(x.amount)
        const res = await expenseCommands.create({
          amount,
          currency: x.currency,
          category: x.category,
          description: x.description.trim(),
          spentOn: x.spentOn,
          merchant: x.merchant.trim() || undefined,
          paymentMethod: x.paymentMethod,
          source: source === 'voice' ? 'voice' : 'text',
          extraction: extraction ? { extractionId: extraction.extractionId, candidateId: x.candidateId, corrections: x.corrections } : undefined,
        })
        savedMap[x.candidateId] = res.data.id
        savedExpenses.push({ id: res.data.id, description: res.data.description, amount: res.data.amount, currency: res.data.currency, queued: res.queued })
        set({ savedMap: { ...savedMap }, savedExpenses: [...savedExpenses] })
      }
      // Correction feedback powers the accuracy KPI; best effort only.
      if (extraction && connectivity.isOnline()) {
        for (const c of candidates) void aiApi.feedback({ extractionId: extraction.extractionId, candidateId: c.candidateId, corrections: c.corrections, accepted: c.include }).catch(() => {})
        for (const x of expenses) void aiApi.feedback({ extractionId: extraction.extractionId, candidateId: x.candidateId, corrections: x.corrections, accepted: x.include }).catch(() => {})
      }
      if (draftId) await localDb.drafts.delete(draftId)
      const ids = toSave.map((c) => savedMap[c.candidateId])
      const queued = ids.filter((id) => id.startsWith('local_')).length + savedExpenses.filter((x) => x.queued).length
      set({ status: 'done', savedTaskIds: ids, savedExpenses, queuedSaves: queued })
    } catch (e) {
      set({ status: 'review', error: (e as Error).message })
    }
  },

  reset: () => set({ ...initial, language: get().language }),
}))
