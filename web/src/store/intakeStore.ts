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
import { format } from 'date-fns'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi, celebrationsApi } from '@/api/services'
import { expenseDraftIssues, parseAmountInput, toExpenseDraft, type ExpenseDraft, type ExpenseField } from '@/components/expenses/expenseDraft'
import type { AudienceInfo } from '@/components/tasks/AudienceControl'
import { applyMode, lacksPeople, modeOf, type AudienceMode } from '@/lib/audience'
import { uid } from '@/lib/id'
import { candidateToDraft, draftIssues, emptyValues, joinSummary, toRequest, type CelebrationDraft, type CelebrationField } from '@/lib/celebrations'
import { defaultOwnership } from '@/lib/accounts'
import { todayYmd } from '@/lib/money'
import { dateFromSeed, moneyFromSeed, moneyKind, nextOccurrenceYmd, NOTHING_FOUND_MESSAGE, routeOfExtraction, switchMoneyType, taskFromSeed, type CaptureKind, type Seed } from '@/lib/smartCapture'
import { extractionLanguage } from '@/lib/voice/plan'
import { connectivity } from '@/offline/connectivity'
import { localDb, type IntakeDraft } from '@/offline/db'
import type { EntryType, Ownership, Priority } from '@/types/models'
import { useAuthStore } from './authStore'
import { expenseCommands } from './expenseStore'
import { taskCommands } from './taskStore'
import { useVoiceStore } from './voiceStore'
import { useUiStore } from './uiStore'
import { resolveTaskKind, type TaskKind } from '@/lib/taskKind'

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
  /** The AI's pick of who the task is for. `mode` is set while it cannot be read from the assignees (others wanted, nobody chosen yet). */
  audience?: AudienceInfo & { mode?: AudienceMode; token?: string }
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
  /** The extraction was read by the built-in rules in this browser (offline / AI outage): the server has no record of it to link saves to. */
  localOnly: boolean
  candidates: CandidateDraft[]
  expenses: ExpenseDraft[]
  /** Birthdays / anniversaries of people mentioned; saved to "My dates" (`/me/celebrations`) after confirmation. */
  celebrations: CelebrationDraft[]
  draftId?: string
  source: 'voice' | 'text'
  error?: string
  /** Everything saved so far, in save order (the "done" screen lists these with a link each). */
  savedItems: SavedItem[]
  /** candidateId -> saved id, so a retry after a partial failure never saves twice. */
  savedMap: Record<string, string>
  /** candidateId -> why that one couldn't be saved. The others were saved anyway. */
  failed: Record<string, string>
  queuedSaves: number

  setLanguage(l: string): void
  setDetectedLanguage(l: string | undefined): void
  setTranscript(t: string): void
  appendFinal(t: string): void
  setInterim(t: string): void
  setStatus(s: IntakeStatus): void
  setAudio(b: Blob | undefined, durationMs: number): void
  extract(source: 'voice' | 'text'): Promise<void>
  /** Puts an extraction that was run elsewhere (the New task page's smart-capture box) straight into the review. */
  applyExtraction(text: string, extraction: C.ExtractResponse, source: 'voice' | 'text', opts?: { local?: boolean }): void
  /** Turns one draft into another kind (task / expense / income / birthday / anniversary). Saved items are locked. */
  convertKind(candidateId: string, to: CaptureKind): void
  loadDraft(d: IntakeDraft): void
  updateCandidate(id: string, patch: Partial<CandidateDraft>, field?: EditableField): void
  updateExpense(id: string, patch: Partial<ExpenseDraft>, field?: ExpenseField): void
  updateCelebration(id: string, patch: Partial<CelebrationDraft>, field?: CelebrationField): void
  /** Only me / only others / me and others. Without anyone to keep, the AI looks for the people. */
  chooseAudience(id: string, mode: AudienceMode): void
  chooseAssignees(id: string, assigneeIds: string[]): void
  /** Asks the AI who these tasks are for (one request for all of them). */
  suggestAudience(ids: string[], mode?: 'others' | 'me_and_others'): Promise<void>
  acceptAll(): void
  confirm(): Promise<void>
  reset(): void
}

/** "2 tasks & 1 expense", "1 birthday" ... (celebrations are counted as "dates": birthdays and anniversaries). */
export function reviewSummary(tasks: number, expenses: number, celebrations = 0) {
  return joinSummary([
    { count: tasks, one: 'task', many: 'tasks' },
    { count: expenses, one: 'expense', many: 'expenses' },
    { count: celebrations, one: 'date', many: 'dates' },
  ]) || '0 tasks'
}

/** One saved item for the "done" screen: what it was, where it went. */
export interface SavedItem {
  id: string
  candidateId: string
  kind: CaptureKind
  title: string
  /** Money items. */
  amount?: number
  currency?: string
  ownership?: Ownership
  /** Birthdays and anniversaries. */
  month?: number
  day?: number
  /** Created offline: it will reach the server when the connection is back. */
  queued: boolean
}

function toDraft(c: C.TaskCandidate, userId: string, accountType?: string): CandidateDraft {
  const defaultKind = resolveTaskKind({
    stored: useUiStore.getState().taskKind,
    isBusiness: accountType === 'business',
  })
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
    kind: defaultKind,
    followUpEnabled: c.followUp.required,
    followUpNote: c.followUp.note ?? '',
    followUpDueAt: c.followUp.dueAt,
    followUpUrgency: c.followUp.urgency ?? 'medium',
    deadlineConfirmed: !c.deadline.ambiguous,
    corrections: [],
    original: c,
  }
}

/** Organizational tasks of business accounts are the ones that can be for other people. */
export const hasAudience = (c: CandidateDraft) => c.kind === 'organizational' && useAuthStore.getState().user?.accountType === 'business'
export const audienceModeOf = (c: CandidateDraft, meId: string): AudienceMode => c.audience?.mode ?? modeOf(c.assigneeIds, meId)
export const audienceIncomplete = (c: CandidateDraft, meId: string) => hasAudience(c) && lacksPeople(c.assigneeIds, audienceModeOf(c, meId), meId)

/** The editable drafts of an extraction. Money defaults to the account type's ownership unless the candidate says one. */
function draftsOf(extraction: C.ExtractResponse, user: { id: string; accountType?: string }) {
  return {
    extraction,
    candidates: extraction.candidates.map((c) => toDraft(c, user.id, user.accountType)),
    expenses: (extraction.expenses ?? []).map((c) => toExpenseDraft(c, user.accountType)),
    celebrations: (extraction.celebrations ?? []).map(candidateToDraft),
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
  localOnly: false,
  candidates: [],
  expenses: [],
  celebrations: [],
  draftId: undefined,
  source: 'voice' as 'voice' | 'text',
  error: undefined,
  savedItems: [] as SavedItem[],
  savedMap: {},
  failed: {},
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
      if (routeOfExtraction(extraction) === 'none') return set({ status: 'error', error: NOTHING_FOUND_MESSAGE })
      set({ ...draftsOf(extraction, user), savedMap: {}, savedItems: [], failed: {}, status: 'review' })
      void get().suggestAudience(get().candidates.map((c) => c.candidateId))
    } catch (e) {
      const err = e as ApiError
      if (err.retryable) return queueOffline()
      set({ status: 'error', error: err.code === 'AI_UNAVAILABLE' ? 'The AI service is unavailable. Use the form instead — your text has been kept.' : err.message })
    }
  },

  applyExtraction(text, extraction, source, opts) {
    const user = useAuthStore.getState().user!
    set({ ...initial, language: get().language, transcript: text, source, localOnly: !!opts?.local, ...draftsOf(extraction, user), status: 'review' })
    void get().suggestAudience(get().candidates.map((c) => c.candidateId))
  },

  convertKind(id, to) {
    const s = get()
    // Saved items are locked: converting one would make a retry save it twice.
    if (s.savedMap[id]) return
    const user = useAuthStore.getState().user!
    const accountType = user.accountType
    const today = todayYmd()
    const org = useAuthStore.getState().organization
    const task = s.candidates.find((c) => c.candidateId === id)
    const money = s.expenses.find((x) => x.candidateId === id)
    const date = s.celebrations.find((x) => x.candidateId === id)
    const from = task ? 'task' : money ? moneyKind(money.type) : date ? date.kind : undefined
    if (!from || from === to) return

    const without = { candidates: s.candidates.filter((c) => c.candidateId !== id), expenses: s.expenses.filter((x) => x.candidateId !== id), celebrations: s.celebrations.filter((x) => x.candidateId !== id) }

    // Expense <-> income and birthday <-> anniversary stay in place (same card, one field changes).
    if (money && (to === 'expense' || to === 'income')) {
      const next = switchMoneyType(money, to as EntryType, money.original.category.value)
      const corrections = money.corrections.includes('type') ? money.corrections : [...money.corrections, 'type' as const]
      return set({ expenses: s.expenses.map((x) => (x.candidateId === id ? { ...next, corrections } : x)) })
    }
    if (date && (to === 'birthday' || to === 'anniversary')) return set({ celebrations: s.celebrations.map((x) => (x.candidateId === id ? { ...x, kind: to } : x)) })

    const include = (task ?? money ?? date)!.include
    const dueYmd = (iso?: string) => (iso ? format(new Date(iso), 'yyyy-MM-dd') : undefined)
    const seed: Seed = task
      ? { sourceText: task.sourceText, text: task.title, ymd: dueYmd(task.dueAt) }
      : money
        ? { sourceText: money.sourceText, text: money.description, amount: money.amount, currency: money.currency, ymd: money.spentOn }
        : { sourceText: date!.sourceText, text: date!.name, name: date!.name, ymd: nextOccurrenceYmd(Number(date!.month), Number(date!.day), today), month: Number(date!.month), day: Number(date!.day) }

    if (to === 'task') {
      const f = taskFromSeed(seed, money ? 'money' : date!.kind)
      const cand: C.TaskCandidate = {
        candidateId: id,
        sourceText: seed.sourceText,
        actionItem: { value: f.title, confidence: 0.5 },
        description: f.description || undefined,
        deadline: { value: f.dueYmd ? new Date(`${f.dueYmd}T09:00:00`).toISOString() : undefined, confidence: f.dueYmd ? 0.9 : 0, ambiguous: false },
        category: { confidence: 0 },
        tags: { value: [], confidence: 0.5 },
        priority: { value: 'medium', confidence: 0.5 },
        followUp: { required: false, confidence: 0 },
      }
      return set({ ...without, candidates: [...without.candidates, { ...toDraft(cand, user.id), include }] })
    }
    if (to === 'expense' || to === 'income') {
      const f = moneyFromSeed(seed, today)
      const cand: C.ExpenseCandidate = {
        candidateId: id,
        sourceText: seed.sourceText,
        amount: { value: Number(f.amount) || 0, confidence: 0 },
        currency: f.currency ?? org?.currency ?? 'INR',
        category: { value: 'other', confidence: 0.5 },
        description: { value: f.description, confidence: 0.5 },
        spentOn: { value: f.spentOn, confidence: 0.5 },
        type: to,
        ownership: defaultOwnership(accountType),
      }
      return set({ ...without, expenses: [...without.expenses, { ...toExpenseDraft(cand, accountType), amount: f.amount, include }] })
    }
    const f = dateFromSeed(seed)
    const draft: CelebrationDraft = { ...emptyValues(to), name: f.name, month: f.month, day: f.day, note: f.note, candidateId: id, include, sourceText: seed.sourceText, corrections: [] }
    return set({ ...without, celebrations: [...without.celebrations, draft] })
  },

  loadDraft(d) {
    const user = useAuthStore.getState().user!
    if (!d.extraction) return
    set({
      ...initial,
      language: d.language,
      transcript: d.transcript,
      ...draftsOf(d.extraction, user),
      draftId: d.id,
      source: d.source,
      status: 'review',
    })
    void get().suggestAudience(get().candidates.map((c) => c.candidateId))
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

  chooseAudience(id, mode) {
    const meId = useAuthStore.getState().user!.id
    const c = get().candidates.find((x) => x.candidateId === id)
    if (!c) return
    const assigneeIds = applyMode(c.assigneeIds, mode, meId)
    get().updateCandidate(id, { assigneeIds, audience: { status: 'idle', mode } }, 'assigneeIds')
    if (mode !== 'me' && lacksPeople(assigneeIds, mode, meId)) void get().suggestAudience([id], mode)
  },

  chooseAssignees(id, assigneeIds) {
    get().updateCandidate(id, { assigneeIds, audience: { status: 'idle' } }, 'assigneeIds')
  },

  async suggestAudience(ids, mode) {
    const user = useAuthStore.getState().user
    const asked = get().candidates.filter((c) => ids.includes(c.candidateId) && hasAudience(c) && c.title.trim().length >= 2).slice(0, 20)
    if (!user || !asked.length || !connectivity.isOnline()) return
    // A newer choice replaces the token, so a late answer never overwrites what the person decided.
    const token = uid('aud')
    const isAsked = (c: CandidateDraft) => asked.some((a) => a.candidateId === c.candidateId)
    set({ candidates: get().candidates.map((c) => (isAsked(c) ? { ...c, audience: { status: 'thinking' as const, mode, token } } : c)) })
    const patchMine = (fn: (c: CandidateDraft) => CandidateDraft) => set({ candidates: get().candidates.map((c) => (c.audience?.token === token ? fn(c) : c)) })
    try {
      const r = await aiApi.suggestAssignees({
        tasks: asked.map((c) => ({ key: c.candidateId, title: c.title.trim(), description: c.description.slice(0, 5000) || undefined, sourceText: c.sourceText.slice(0, 2000) || undefined })),
        mode,
        language: user.language,
      })
      patchMine((c) => {
        const s = r.suggestions.find((x) => x.key === c.candidateId)
        if (!s) return { ...c, audience: { status: 'failed', mode } }
        return { ...c, assigneeIds: s.assigneeIds, audience: { status: 'suggested', group: s.group, needsPeople: s.needsPeople, confidence: s.confidence, mode: s.needsPeople ? s.mode : undefined } }
      })
    } catch {
      patchMine((c) => ({ ...c, audience: { status: 'failed', mode } }))
    }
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

  updateCelebration(id, patch, field) {
    set({
      celebrations: get().celebrations.map((x) => {
        if (x.candidateId !== id) return x
        const corrections = field && !x.corrections.includes(field) ? [...x.corrections, field] : x.corrections
        return { ...x, ...patch, corrections }
      }),
    })
  },

  acceptAll() {
    set({
      candidates: get().candidates.map((c) => ({ ...c, include: true })),
      expenses: get().expenses.map((x) => ({ ...x, include: true })),
      celebrations: get().celebrations.map((x) => ({ ...x, include: true })),
    })
  },

  async confirm() {
    const { candidates, expenses, celebrations, draftId, source } = get()
    // Saves link back to the extraction for accuracy tracking, unless this browser read it itself.
    const extraction = get().localOnly ? undefined : get().extraction
    const done = get().savedMap
    // Anything saved by an earlier attempt is skipped: a retry never saves twice.
    const toSave = candidates.filter((c) => c.include && !done[c.candidateId])
    const expensesToSave = expenses.filter((x) => x.include && !done[x.candidateId])
    const celebrationsToSave = celebrations.filter((x) => x.include && !done[x.candidateId])
    if (toSave.some((c) => !c.title.trim())) return set({ error: 'Every included task needs a title.' })
    if (toSave.some((c) => !c.deadlineConfirmed)) return set({ error: 'Confirm the highlighted deadlines before saving.' })
    const meId = useAuthStore.getState().user!.id
    if (toSave.some((c) => c.audience?.status === 'thinking')) return set({ error: 'The AI is still choosing who a task is for. Wait a moment, or choose it yourself.' })
    if (toSave.some((c) => audienceIncomplete(c, meId))) return set({ error: 'Choose at least one person for the highlighted tasks before saving.' })
    if (expensesToSave.some((x) => Object.keys(expenseDraftIssues(x)).length)) return set({ error: 'Fix the highlighted expense and income fields before saving.' })
    if (celebrationsToSave.some((x) => Object.keys(draftIssues(x)).length)) return set({ error: 'Fix the highlighted birthday or anniversary fields before saving.' })
    // Dates are saved straight to the server (no offline outbox): say so instead of failing halfway through.
    if (celebrationsToSave.length && !connectivity.isOnline()) return set({ error: 'You’re offline, so birthdays and anniversaries can’t be saved yet. Untick them to save the rest, or try again when you’re back online.' })
    set({ status: 'saving', error: undefined, failed: {} })
    const savedMap = { ...get().savedMap }
    const savedItems: SavedItem[] = [...get().savedItems]
    const failed: Record<string, string> = {}
    // One item failing never loses the others: each is saved on its own and the failures are reported per item.
    const attempt = async (candidateId: string, run: () => Promise<SavedItem>) => {
      try {
        const item = await run()
        savedMap[candidateId] = item.id
        savedItems.push(item)
        set({ savedMap: { ...savedMap }, savedItems: [...savedItems] })
      } catch (e) {
        failed[candidateId] = (e as Error).message || 'Couldn’t save this one'
      }
    }
    for (const c of toSave) {
      await attempt(c.candidateId, async () => {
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
        return { id: res.data.id, candidateId: c.candidateId, kind: 'task', title: res.data.title ?? c.title.trim(), queued: res.data.id.startsWith('local_') }
      })
    }
    for (const x of expensesToSave) {
      await attempt(x.candidateId, async () => {
        const res = await expenseCommands.create({
          type: x.type,
          ownership: x.ownership,
          // Stable per candidate: even if a reply is lost, the server hands back the same entry instead of a second one.
          clientId: x.candidateId.slice(0, 80),
          amount: parseAmountInput(x.amount),
          currency: x.currency,
          category: x.category,
          description: x.description.trim(),
          spentOn: x.spentOn,
          merchant: x.merchant.trim() || undefined,
          paymentMethod: x.paymentMethod,
          source: source === 'voice' ? 'voice' : 'text',
          extraction: extraction ? { extractionId: extraction.extractionId, candidateId: x.candidateId, corrections: x.corrections } : undefined,
        })
        return { id: res.data.id, candidateId: x.candidateId, kind: moneyKind(x.type), title: res.data.description, amount: res.data.amount, currency: res.data.currency, ownership: x.ownership, queued: res.queued }
      })
    }
    for (const x of celebrationsToSave) {
      await attempt(x.candidateId, async () => {
        const res = await celebrationsApi.create(toRequest(x, 'ai'))
        return { id: res.id, candidateId: x.candidateId, kind: res.kind, title: res.name, month: res.month, day: res.day, queued: false }
      })
    }
    const failedCount = Object.keys(failed).length
    if (failedCount) {
      const savedNow = savedItems.length
      return set({
        status: 'review',
        failed,
        error: `${failedCount} of ${failedCount + savedNow} couldn’t be saved${savedNow ? `; the other ${savedNow} ${savedNow === 1 ? 'was' : 'were'} saved and won’t be saved again` : ''}. Fix the highlighted items (or untick them) and press Save again.`,
      })
    }
    // Correction feedback powers the accuracy KPI; best effort only.
    if (extraction && connectivity.isOnline()) {
      for (const c of candidates) void aiApi.feedback({ extractionId: extraction.extractionId, candidateId: c.candidateId, corrections: c.corrections, accepted: c.include }).catch(() => {})
      for (const x of expenses) void aiApi.feedback({ extractionId: extraction.extractionId, candidateId: x.candidateId, corrections: [], accepted: x.include }).catch(() => {})
      // The feedback API only knows task field names, so money and dates report acceptance without field corrections.
      for (const x of celebrations) void aiApi.feedback({ extractionId: extraction.extractionId, candidateId: x.candidateId, corrections: [], accepted: x.include }).catch(() => {})
    }
    if (draftId) await localDb.drafts.delete(draftId)
    set({ status: 'done', failed: {}, queuedSaves: savedItems.filter((x) => x.queued).length })
  },

  reset: () => set({ ...initial, language: get().language }),
}))
