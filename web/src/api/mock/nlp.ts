// Heuristic stand-in for the AI/NLP service (STT + LLM extraction).
// It produces the same ExtractResponse contract the real service must return,
// including confidence scores, ambiguity flags and follow-up detection.
import * as chrono from 'chrono-node'
import { addDays, addHours, endOfMonth, format, nextFriday, setHours, setMinutes, startOfDay, subDays } from 'date-fns'
import type { CelebrationCandidate, ExpenseCandidate, ExtractRequest, ExtractResponse, PolishTaskRequest, PolishTaskResponse, TaskCandidate } from '../contracts'
import type { Category, EntryType, ExpenseCategory, IncomeCategory, Ownership, Priority } from '@/types/models'
import { uid } from '@/lib/id'

const FILLERS = [
  /^(um+|uh+|so|okay|ok|well|hey|hi|right|alright|and|also|then|next)[,\s]+/i,
  /^(i think |i guess |basically |actually )/i,
  /^(can you |could you |please |pls |kindly )/i,
  /^(remind me to |remember to |don't forget to |dont forget to |i need to |i have to |i must |i should |we need to |we have to |need to |have to |make sure to |make sure i |add a task to |create a task to |task to |todo:? )/i,
]

const SPLITTERS = /(?:(?<!\brs)\.\s+|;\s+|\n+|\s+(?:and then|also|after that|next task is|another thing is|one more thing)\s+)/i

const FOLLOW_UP_CUES: { re: RegExp; note: (m: string) => string; urgency: Priority; days: number }[] = [
  { re: /waiting (?:on|for) ([\w\s]+?)(?:'s)? approval/i, note: (m) => `Follow up on approval from ${m}`, urgency: 'high', days: 2 },
  { re: /pending (?:from|with) (?:the )?([\w\s]+?)(?:[,.]|$)/i, note: (m) => `Chase ${m.trim()} for pending item`, urgency: 'medium', days: 2 },
  { re: /(?:waiting|awaiting) (?:on|for) (?:the )?([\w\s]+?)(?:[,.]|$)/i, note: (m) => `Follow up: waiting on ${m.trim()}`, urgency: 'medium', days: 2 },
  { re: /follow(?:\s|-)?up with (?:the )?([\w\s]+?)(?:[,.]|$| by| on| next| tomorrow)/i, note: (m) => `Follow up with ${m.trim()}`, urgency: 'medium', days: 1 },
  { re: /(?:check|confirm) with (?:the )?([\w\s]+?)(?:[,.]|$| by| on| if| whether)/i, note: (m) => `Confirm with ${m.trim()}`, urgency: 'medium', days: 1 },
  { re: /(?:get|hear) back (?:from )?(?:the )?([\w\s]+)?/i, note: (m) => `Expect response${m ? ` from ${m.trim()}` : ''}`, urgency: 'low', days: 3 },
  { re: /(?:needs?|requires?|subject to) (?:\w+ )?(approval|sign-?off)/i, note: (m) => `Follow up on ${m}`, urgency: 'high', days: 2 },
]

const PRIORITY_CUES: { re: RegExp; value: Priority; confidence: number }[] = [
  { re: /\b(urgent(?:ly)?|asap|immediately|critical|top priority|high priority|right away|emergency)\b/i, value: 'high', confidence: 0.92 },
  { re: /\b(important|soon|priority)\b/i, value: 'high', confidence: 0.7 },
  { re: /\b(whenever|no rush|low priority|someday|if (?:you|i) get time|eventually)\b/i, value: 'low', confidence: 0.85 },
]

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  HR: ['hiring', 'interview', 'candidate', 'leave', 'payroll', 'onboarding', 'appraisal', 'policy', 'employee', 'recruit', 'offer letter'],
  FIN: ['invoice', 'payment', 'budget', 'expense', 'tax', 'gst', 'reimburse', 'finance', 'audit', 'accounts', 'quotation'],
  OPS: ['delivery', 'vendor', 'inventory', 'shipment', 'logistics', 'procure', 'maintenance', 'operations', 'server', 'deploy'],
  SALES: ['client', 'proposal', 'lead', 'demo', 'pitch', 'customer', 'deal', 'contract', 'meeting with'],
  PERS: ['groceries', 'doctor', 'gym', 'birthday', 'bill', 'rent', 'family', 'mom', 'dad', 'car service'],
}

const TAG_KEYWORDS = ['report', 'meeting', 'call', 'email', 'review', 'presentation', 'invoice', 'approval', 'client', 'deadline', 'design', 'budget', 'hiring', 'proposal', 'follow-up']

function clean(text: string) {
  let t = text.trim().replace(/\s+/g, ' ')
  for (let i = 0; i < 4; i++) for (const re of FILLERS) t = t.replace(re, '')
  return t.trim()
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

interface DeadlineResult {
  value?: string
  phrase?: string
  confidence: number
  ambiguous: boolean
  alternatives?: { label: string; value: string }[]
}

function resolveDeadline(text: string, ref: Date): DeadlineResult {
  // Phrases chrono does not cover well.
  if (/\bend of (?:the )?month\b/i.test(text)) {
    const d = setMinutes(setHours(endOfMonth(ref), 18), 0)
    return { value: d.toISOString(), phrase: 'end of month', confidence: 0.82, ambiguous: false }
  }
  if (/\b(?:end of (?:the )?week|this week)\b/i.test(text)) {
    const d = setMinutes(setHours(nextFriday(ref), 18), 0)
    return { value: d.toISOString(), phrase: 'end of week', confidence: 0.78, ambiguous: false }
  }
  if (/\b(?:eod|end of (?:the )?day)\b/i.test(text)) {
    const d = setMinutes(setHours(ref, 18), 0)
    return { value: d.toISOString(), phrase: 'end of day', confidence: 0.88, ambiguous: false }
  }

  const results = chrono.parse(text, ref, { forwardDate: true })
  if (!results.length) return { confidence: 0, ambiguous: false }
  const r = results[0]
  let d = r.start.date()
  const hasTime = r.start.isCertain('hour')
  // Day-only phrases default to 6 PM; "morning" handled by chrono (9 AM).
  if (!hasTime) d = setMinutes(setHours(startOfDay(d), 18), 0)

  const phrase = r.text.replace(/[\s,.;]+$/, '')
  const weekdayOnly = /^(?:by |on |this |next )?(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/i.test(phrase.trim())
  const isNext = /\bnext (mon|tue|wed|thu|fri|sat|sun)/i.test(phrase)
  if (isNext) {
    // "next Friday" is genuinely ambiguous: this coming Friday or the one after.
    const alt = addDays(d, -7) > ref ? addDays(d, -7) : addDays(d, 7)
    const [a, b] = [d, alt].sort((x, y) => +x - +y)
    return {
      value: d.toISOString(),
      phrase,
      confidence: 0.55,
      ambiguous: true,
      alternatives: [
        { label: `This coming (${a.toDateString()})`, value: a.toISOString() },
        { label: `The week after (${b.toDateString()})`, value: b.toISOString() },
      ],
    }
  }
  const certain = r.start.isCertain('day') && r.start.isCertain('month')
  return {
    value: d.toISOString(),
    phrase,
    confidence: certain ? 0.95 : weekdayOnly ? 0.84 : hasTime ? 0.86 : 0.74,
    ambiguous: false,
  }
}

function detectPriority(text: string, deadline?: string, ref?: Date): { value: Priority; confidence: number } {
  for (const c of PRIORITY_CUES) if (c.re.test(text)) return { value: c.value, confidence: c.confidence }
  if (deadline && ref) {
    const hours = (new Date(deadline).getTime() - ref.getTime()) / 36e5
    if (hours < 30) return { value: 'high', confidence: 0.6 }
    if (hours < 24 * 5) return { value: 'medium', confidence: 0.55 }
  }
  return { value: 'medium', confidence: 0.4 }
}

function detectCategory(text: string, categories: Category[]) {
  const lower = text.toLowerCase()
  // Direct mention of a category name or prefix wins.
  for (const c of categories) {
    if (lower.includes(c.name.toLowerCase()) || new RegExp(`\\b${c.prefix.toLowerCase()}\\b`).test(lower)) {
      return { categoryId: c.id, label: c.name, confidence: 0.9 }
    }
  }
  let best: { key: string; hits: number } | null = null
  for (const [key, words] of Object.entries(CATEGORY_KEYWORDS)) {
    const hits = words.filter((w) => lower.includes(w)).length
    if (hits && (!best || hits > best.hits)) best = { key, hits }
  }
  if (!best) return { confidence: 0 }
  const match = categories.find((c) => c.prefix.toUpperCase() === best.key || c.name.toUpperCase().startsWith(best.key))
  return { categoryId: match?.id, label: match?.name ?? best.key, confidence: Math.min(0.5 + best.hits * 0.15, 0.85) }
}

function detectFollowUp(text: string, ref: Date, deadline?: string): TaskCandidate['followUp'] {
  for (const cue of FOLLOW_UP_CUES) {
    const m = text.match(cue.re)
    if (m) {
      let due = addDays(setMinutes(setHours(ref, 10), 0), cue.days)
      // Never schedule the follow-up after the deadline; aim for halfway.
      if (deadline) {
        const dl = new Date(deadline)
        if (due >= dl) due = new Date(ref.getTime() + (dl.getTime() - ref.getTime()) / 2)
      }
      return {
        required: true,
        cue: m[0],
        note: cue.note((m[1] ?? '').trim()),
        dueAt: due.toISOString(),
        urgency: cue.urgency,
        confidence: 0.8,
      }
    }
  }
  return { required: false, confidence: 0.7 }
}

const FRAGMENT_START = /^(?:for|on|about|with|from|to|of|and|the|that|which)\b/i

/** "waiting on legal approval for X" is itself the task: phrase it as an action instead of dropping it. */
function actionFromWaiting(t: string) {
  return t
    .replace(/^(?:we(?:'re| are)\s+|i(?:'m| am)\s+)?(?:still\s+)?(?:waiting|awaiting)\s+(?:on|for)\s+/i, 'Get ')
    .replace(/^(?:it(?:'s| is)\s+)?pending\s+(?:from|with)\s+/i, 'Chase ')
}

function extractAction(sentence: string, deadlinePhrase?: string, followCue?: string) {
  let t = clean(sentence)
  if (deadlinePhrase) t = t.replace(new RegExp(`\\s*(?:by|on|before|until|due)?\\s*${deadlinePhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '')
  if (followCue) {
    const withoutCue = t.replace(followCue, '').trim()
    // Removing the cue must not leave a fragment like "For the vendor contract".
    t = withoutCue.split(/\s+/).length < 3 || FRAGMENT_START.test(withoutCue) ? actionFromWaiting(t) : withoutCue
  }
  t = t
    .replace(/\b(it'?s )?(urgent|asap|very important|high priority|low priority|no rush)\b/gi, '')
    .replace(/[\s,]+$/, '')
    .replace(/[\s,]+(?:by|on|before|because|since|as|we are|we're|i'm|it's|it is)\s*$/i, '')
    .replace(/[\s,.;-]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  const confidence = t.split(' ').length >= 2 ? Math.min(0.6 + t.split(' ').length * 0.04, 0.94) : 0.45
  return { value: capitalise(t || clean(sentence)), confidence }
}

// ---------- Birthdays & anniversaries (English only; the real multilingual parsing is server-side) ----------

const CELEBRATION_CUE = /\b(birthday|b-?day|anniversary|anniv)\b/i
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const NAME_STOP = new Set(['happy', 'a', 'an', 'the', 'on', 'for', 'his', 'her', 'their', 'in', 'at', 'by', 'and', 'with', 'when', 'to', 'wish', 'birthday', 'bday', 'anniversary', 'is', 'was', 'it', 'my', 'our', 'remind', 'me', 'please', 'tomorrow', 'today', 'next', 'this'])

const monthIndex = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().slice(0, 3)))

/** Month/day from "31 dec", "dec 31", "31st December", "31/12", "31-12"; else a relative phrase ("tomorrow") via chrono. */
function celebrationDate(text: string, ref: Date): { month: number; day: number } | undefined {
  let m = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\b`, 'i'))
  if (m) return { month: monthIndex(m[2]) + 1, day: Number(m[1]) }
  m = text.match(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'))
  if (m) return { month: monthIndex(m[1]) + 1, day: Number(m[2]) }
  m = text.match(/\b(\d{1,2})[/-](\d{1,2})\b/)
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) <= 31) return { month: Number(m[2]), day: Number(m[1]) }
  const at = chrono.parseDate(text, ref, { forwardDate: true })
  return at ? { month: at.getMonth() + 1, day: at.getDate() } : undefined
}

function celebrationName(part: string): string | undefined {
  const word = "[\\p{L}][\\p{L}'’.-]*"
  const patterns = [
    new RegExp(`(${word}(?:\\s+${word}){0,2})['’]s\\s+(?:birthday|b-?day|anniversary)`, 'iu'),
    new RegExp(`(?:wish(?:es)?|greet|congratulate|call|message|text)\\s+(${word}(?:\\s+${word}){0,2})`, 'iu'),
    new RegExp(`(?:birthday|b-?day|anniversary)\\s+(?:wish(?:es)?\\s+)?(?:of|for|to)\\s+(${word}(?:\\s+${word}){0,2})`, 'iu'),
  ]
  for (const re of patterns) {
    const m = part.match(re)
    if (!m) continue
    const words: string[] = []
    for (const w of m[1].split(/\s+/)) {
      if (NAME_STOP.has(w.toLowerCase())) break
      words.push(w)
    }
    if (words.length) return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
  }
  return undefined
}

/** One entry per sentence that mentions a birthday / anniversary with a readable date. */
export function parseCelebrations(text: string, ref: Date): CelebrationCandidate[] {
  const out: CelebrationCandidate[] = []
  for (const part of text.split(SPLITTERS).map((s) => s?.trim()).filter((s): s is string => !!s && s.length > 3)) {
    if (!CELEBRATION_CUE.test(part)) continue
    const name = celebrationName(part)
    const date = celebrationDate(part, ref)
    if (!name || !date) continue
    const year = part.match(/\b(19\d{2}|20\d{2})\b/)
    out.push({
      candidateId: uid('cel'),
      sourceText: part,
      kind: /anniv/i.test(part) ? 'anniversary' : 'birthday',
      name,
      month: date.month,
      day: date.day,
      year: year ? Number(year[1]) : undefined,
      confidence: 0.8,
    })
  }
  return out
}

export function extract(req: ExtractRequest, categories: Category[], currency = 'INR'): ExtractResponse {
  const started = performance.now()
  const ref = new Date(req.referenceTime)
  const parts = expandMoneyClauses((req.multi ? req.text.split(SPLITTERS) : [req.text]).map((s) => s?.trim()).filter((s): s is string => !!s && s.length > 3))

  const candidates: TaskCandidate[] = []
  const expenses: ExpenseCandidate[] = []
  const celebrations: CelebrationCandidate[] = []
  const discarded: string[] = []
  for (const part of parts) {
    // Birthdays and anniversaries of people ("remind me on 31 Dec to wish Aditya") are saved as dates, not tasks.
    if (CELEBRATION_CUE.test(part)) {
      const found = parseCelebrations(part, ref)
      if (found.length) {
        celebrations.push(...found)
        continue
      }
    }
    // Money received ("received 20000 from the client") becomes an income candidate, not a task.
    if (isIncomeStatement(part)) {
      const found = parseExpenses(part, ref, currency, { requireCue: false, income: true })
      if (found.length) {
        expenses.push(...found)
        continue
      }
    }
    // Spending statements ("I paid 450 for a cab") become expense candidates, not tasks.
    if (isExpenseStatement(part)) {
      const found = parseExpenses(part, ref, currency, { requireCue: false })
      if (found.length) {
        expenses.push(...found)
        continue
      }
    }
    // Pure chit-chat ("thanks", "that's it") is discarded instead of becoming a task.
    if (/^(thanks|thank you|that's it|that is all|ok(ay)?|bye|hello|hi there)\b/i.test(part)) {
      discarded.push(part)
      continue
    }
    const deadline = resolveDeadline(part, ref)
    const followUp = detectFollowUp(part, ref, deadline.value)
    const action = extractAction(part, deadline.phrase, followUp.required ? followUp.cue : undefined)
    const priority = detectPriority(part, deadline.value, ref)
    const category = detectCategory(part, categories)
    const lower = part.toLowerCase()
    const tags = TAG_KEYWORDS.filter((k) => lower.includes(k.replace('-', ' ')) || lower.includes(k))
    if (followUp.required && !tags.includes('follow-up')) tags.push('follow-up')

    candidates.push({
      candidateId: uid('cand'),
      sourceText: part,
      actionItem: action,
      description: part !== action.value ? part : undefined,
      deadline,
      category,
      tags: { value: tags, confidence: tags.length ? 0.75 : 0.5 },
      priority,
      followUp,
    })
  }

  // If AI found no deadline but a follow-up exists, nudge a sensible reminder window.
  for (const c of candidates) {
    if (!c.deadline.value && c.followUp.required && c.followUp.dueAt) {
      c.deadline = { value: addHours(new Date(c.followUp.dueAt), 48).toISOString(), phrase: undefined, confidence: 0.35, ambiguous: false }
    }
  }

  return {
    extractionId: uid('ext'),
    modelVersion: 'mock-heuristic-2026.10',
    promptVersion: 'extract-v3',
    latencyMs: Math.round(performance.now() - started),
    provider: 'heuristic',
    candidates,
    expenses,
    celebrations,
    discardedText: discarded.join(' ') || undefined,
  }
}

/** Fallback "transcription" when no browser speech engine is available: echoes typed text. */
export const SAMPLE_UTTERANCES = [
  'Um, so I need to send the quarterly budget report to finance by Friday, it is urgent. Also follow up with the client about the proposal next Tuesday.',
  'Remind me to schedule interviews for the two backend candidates tomorrow morning and then waiting on legal approval for the vendor contract.',
  'Book car service sometime next week, no rush. One more thing call the bank about the GST refund by end of month.',
]

// ---------------------------------------------------------------------------
// Expenses: "I had an expense of 450 for a taxi", "Spent ₹1.5k on lunch with the client yesterday".

/** Past-tense spending cues. Imperatives ("pay the bill by Friday") stay tasks. */
const EXPENSE_CUE = /\b(spent|spend on|paid|expense[sd]?|expenditure|cost me|costed|bought|purchased|had an? (?:expense|bill)|was charged|got charged|shelled out|reimburs\w*)\b/i

const CURRENCY_TOKENS: { re: RegExp; code: string }[] = [
  { re: /^(?:₹|rs\.?|inr|rupees?|bucks)$/i, code: 'INR' },
  { re: /^(?:\$|usd|dollars?)$/i, code: 'USD' },
  { re: /^(?:€|eur|euros?)$/i, code: 'EUR' },
  { re: /^(?:£|gbp|pounds?)$/i, code: 'GBP' },
  { re: /^(?:aed|dirhams?)$/i, code: 'AED' },
  { re: /^(?:sgd)$/i, code: 'SGD' },
]

const AMOUNT_RE = /(₹|rs\.?|inr|\$|usd|€|eur|£|gbp|aed|sgd)?\s?(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(k\b|thousand\b|lakhs?\b|lacs?\b)?\s?(rupees?\b|rs\.?(?=\s|$)|inr\b|bucks\b|dollars?\b|usd\b|euros?\b|pounds?\b|dirhams?\b)?/gi
const NOT_MONEY_AFTER = /^\s*(?:am\b|pm\b|th\b|st\b|nd\b|rd\b|days?\b|weeks?\b|months?\b|years?\b|hours?\b|hrs?\b|mins?\b|minutes?\b|km\b|kms\b|kg\b|people\b|persons?\b|items?\b|pcs\b|%|:|\/)/i

export interface ParsedAmount {
  value: number
  currency?: string
  index: number
  raw: string
  confidence: number
}

function currencyOf(token?: string) {
  if (!token) return undefined
  return CURRENCY_TOKENS.find((c) => c.re.test(token.trim()))?.code
}

/** Finds the most likely money amount in a phrase. Handles 450, ₹450, Rs. 450, 1.5k, 2,500, "450 rupees", "$20". */
export function parseAmount(text: string): ParsedAmount | undefined {
  const found: ParsedAmount[] = []
  for (const m of text.matchAll(AMOUNT_RE)) {
    const [raw, pre, num, mult, post] = m
    if (!num) continue
    const start = (m.index ?? 0) + Math.max(0, raw.search(/\S/))
    const after = text.slice((m.index ?? 0) + raw.length)
    // Part of a word ("covid19", "q3") — not money.
    if (!pre && start > 0 && /[a-z]/i.test(text[start - 1])) continue
    if (!pre && !post && !mult && NOT_MONEY_AFTER.test(after)) continue
    let value = Number(num.replace(/,/g, ''))
    if (!isFinite(value) || value <= 0) continue
    const mul = mult?.toLowerCase()
    if (mul === 'k' || mul === 'thousand') value *= 1000
    else if (mul?.startsWith('lakh') || mul?.startsWith('lac')) value *= 100000
    const currency = currencyOf(pre) ?? currencyOf(post)
    found.push({ value: Math.round(value * 100) / 100, currency, index: start, raw: raw.trim(), confidence: currency ? 0.95 : mult ? 0.85 : 0.8 })
  }
  if (!found.length) return undefined
  return found.find((f) => f.currency) ?? found[0]
}

const EXPENSE_CATEGORY_WORDS: [ExpenseCategory, string[]][] = [
  ['fuel', ['petrol', 'diesel', 'fuel', 'cng', 'gas station', 'filling station']],
  ['travel', ['taxi', 'cab', 'uber', 'ola', 'rapido', 'auto', 'rickshaw', 'train', 'flight', 'airfare', 'bus', 'metro', 'toll', 'parking', 'travel', 'hotel', 'ticket', 'commute']],
  ['food', ['lunch', 'dinner', 'breakfast', 'coffee', 'tea', 'chai', 'snack', 'food', 'meal', 'restaurant', 'swiggy', 'zomato', 'pizza']],
  ['medical', ['medicine', 'doctor', 'pharmacy', 'chemist', 'hospital', 'medical', 'clinic', 'checkup']],
  ['utilities', ['electricity', 'internet', 'wifi', 'wi-fi', 'broadband', 'phone bill', 'recharge', 'mobile bill', 'water bill', 'gas bill', 'utility']],
  ['client', ['client', 'customer', 'gift for', 'entertainment']],
  ['office', ['stationery', 'printer', 'printing', 'paper', 'office', 'supplies', 'courier', 'laptop', 'software', 'subscription', 'xerox', 'cartridge']],
  ['shopping', ['groceries', 'grocery', 'shopping', 'amazon', 'flipkart', 'clothes', 'shoes', 'mall']],
]

export function guessExpenseCategory(text: string): { value: ExpenseCategory; confidence: number } {
  const lower = text.toLowerCase()
  // "lunch with the client" is a client expense; the explicit client cue wins over food.
  if (/\b(client|customer)s?\b/.test(lower) && /\b(lunch|dinner|meal|coffee|gift|entertain)/.test(lower)) return { value: 'client', confidence: 0.8 }
  for (const [cat, words] of EXPENSE_CATEGORY_WORDS) {
    if (words.some((w) => new RegExp(`\\b${w}`, 'i').test(lower))) return { value: cat, confidence: 0.85 }
  }
  return { value: 'other', confidence: 0.4 }
}

const PAYMENT_WORDS: [string, RegExp][] = [
  ['UPI', /\b(upi|gpay|google pay|phonepe|paytm|bhim)\b/i],
  ['Card', /\b(card|credit card|debit card|visa|mastercard|amex)\b/i],
  ['Cash', /\b(cash)\b/i],
  ['Bank transfer', /\b(neft|imps|bank transfer|net banking)\b/i],
]

function expenseDate(text: string, ref: Date): { value: string; confidence: number } {
  const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
  if (/\bday before yesterday\b/i.test(text)) return { value: ymd(subDays(ref, 2)), confidence: 0.9 }
  if (/\b(yesterday|last night)\b/i.test(text)) return { value: ymd(subDays(ref, 1)), confidence: 0.92 }
  if (/\b(today|this morning|this afternoon|this evening|tonight|just now)\b/i.test(text)) return { value: ymd(ref), confidence: 0.92 }
  const r = chrono.parse(text, ref, { forwardDate: false })[0]
  if (r && (r.start.isCertain('day') || r.start.isCertain('weekday'))) {
    let d = r.start.date()
    if (d > ref) d = subDays(d, 7) // "on Monday" means the last one for something already spent
    if (d <= ref) return { value: ymd(d), confidence: 0.8 }
  }
  return { value: ymd(ref), confidence: 0.6 }
}

function expenseDescription(text: string, amount: ParsedAmount | undefined, category: ExpenseCategory, merchant?: string) {
  let t = text.replace(/\s+/g, ' ').trim()
  if (amount) t = t.replace(amount.raw, ' ')
  if (merchant) t = t.replace(new RegExp(`\\s*\\b(?:at|from)\\s+${merchant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), ' ')
  const date = chrono.parse(t, new Date())[0]
  if (date) t = t.replace(new RegExp(`\\s*\\b(?:on|last)?\\s*${date.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), ' ')
  t = t
    .replace(/\s{2,}/g, ' ')
    // "petrol for  on" → prepositions left dangling once the amount and date are removed
    .replace(/\b(?:for|of|on)\s+(?=(?:for|on|at|of)\b|$)/gi, '')
    .replace(/^(?:um+|uh+|so|okay|ok|and|also|then|plus)[,\s]+/i, '')
    .replace(/\b(?:i|we)\s+(?:just\s+)?(?:had|have)\s+(?:an?\s+)?(?:expense|bill)\s*(?:of\s+)?/i, '')
    .replace(/\b(?:i|we)\s+(?:just\s+)?(?:spent|paid|bought|purchased|shelled out|was charged|got charged)\s*/i, '')
    .replace(/^(?:spent|paid|bought|purchased)\s*/i, '')
    .replace(/\b(?:it\s+)?cost\s+me\s*/i, '')
    .replace(/\b(?:expense|expenditure)\s*(?:of\s+)?/i, '')
    .replace(/\b(?:day before yesterday|yesterday|today|this morning|this afternoon|this evening|last night|tonight|just now)\b/gi, '')
    .replace(/\b(?:by|via|using|through|with|in)\s+(?:upi|gpay|google pay|phonepe|paytm|cash|card|credit card|debit card)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  const forMatch = t.match(/\b(?:for|on|towards)\s+(?:a |an |the |my |our )?(.+)$/i)
  let desc = (forMatch?.[1] ?? t).replace(/^(?:on|for|of|at)\s+/i, '').replace(/[\s,.;:-]+$/, '').trim()
  if (desc.split(' ').length > 12) desc = desc.split(' ').slice(0, 12).join(' ')
  if (!desc || /^\d/.test(desc)) desc = category === 'other' ? 'Expense' : capitalise(category)
  return { value: capitalise(desc), confidence: forMatch ? 0.8 : 0.55 }
}

function merchantOf(text: string) {
  const m = text.match(/\b(?:at|from)\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,3})/)
  if (!m) return undefined
  const name = m[1].trim()
  if (/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|I)$/i.test(name)) return undefined
  return name
}

/** Splits "spent 200 on lunch and 450 on a cab" into separate phrases. */
const EXPENSE_SPLIT = /(?:(?:(?<!\b(?:rs|no))\.(?=\s|$)|[;\n])+\s*|\s+(?:and|also|plus|then)\s+(?=(?:also\s+)?(?:₹|rs\.?\s|inr\s|\$|€|£|\d|spent|paid|bought|another)))/i

export function parseExpenses(text: string, ref: Date, defaultCurrency: string, opts: { requireCue: boolean; income?: boolean }): ExpenseCandidate[] {
  const out: ExpenseCandidate[] = []
  const parts = text.split(EXPENSE_SPLIT).map((s) => s?.trim()).filter((s): s is string => !!s && s.length > 1)
  let carryCue = false
  for (const part of parts) {
    const cue = EXPENSE_CUE.test(part)
    const amount = parseAmount(part)
    if (!amount) {
      carryCue = cue
      continue
    }
    // In mixed dictation only clear spending statements become expenses ("pay 2000 rent by Friday" stays a task).
    if (!opts.income && opts.requireCue && !cue && !(carryCue && /^(?:₹|rs|\$|€|£|\d|another)/i.test(part))) continue
    if (!opts.income && opts.requireCue && !isExpenseStatement(part) && cue) continue
    carryCue = cue || carryCue
    const type: EntryType = opts.income ? 'income' : 'expense'
    const category = opts.income ? guessIncomeCategory(part) : guessExpenseCategory(part)
    const merchant = merchantOf(part) ?? (opts.income ? sourceOf(part) : undefined)
    out.push({
      candidateId: uid('exc'),
      sourceText: part,
      amount: { value: amount.value, confidence: amount.confidence },
      currency: amount.currency ?? defaultCurrency,
      category,
      description: opts.income ? incomeDescription(category.value as IncomeCategory, merchant) : expenseDescription(part, amount, category.value as ExpenseCategory, merchant),
      spentOn: expenseDate(part, ref),
      merchant,
      paymentMethod: PAYMENT_WORDS.find(([, re]) => re.test(part))?.[0],
      type,
      ownership: guessOwnership(part),
    })
  }
  return out
}


// Income: "Received 20000 from Sharma client", "Salary credited 50,000", "Got a refund of 800".

/** Money coming in. Checked before spending, so "paid me" / "was paid" read as income. */
const INCOME_CUE = /\b(received|recieved|earned|got paid|was paid|paid me|credited|salary|refund(?:ed)?|income|payment from|collected|got\s+(?:an?\s+)?(?:payment|bonus|gift)|got\s+(?:₹|rs\.?|inr|\$|€|£)?\s?\d)/i

const INCOME_CATEGORY_WORDS: [IncomeCategory, string[]][] = [
  ['salary', ['salary', 'payroll', 'wages', 'stipend']],
  ['refund', ['refund', 'reimburse', 'cashback', 'cash back']],
  ['gift', ['gift', 'present', 'bonus', 'shagun']],
  ['investment', ['dividend', 'interest', 'mutual fund', 'stocks', 'investment', 'returns', 'rent']],
  ['freelance', ['freelance', 'gig', 'consulting', 'consultancy']],
  ['business', ['client', 'customer', 'sale', 'sales', 'invoice', 'business', 'order']],
]

export function guessIncomeCategory(text: string): { value: IncomeCategory; confidence: number } {
  const lower = text.toLowerCase()
  for (const [cat, words] of INCOME_CATEGORY_WORDS) if (words.some((w) => new RegExp(`\\b${w}`, 'i').test(lower))) return { value: cat, confidence: 0.8 }
  return { value: 'other', confidence: 0.4 }
}

/** "received 20000 from Sharma client" → "Sharma"; the first capitalised name after "from". */
function sourceOf(text: string) {
  return text.match(/\bfrom\s+(?:the\s+)?([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,2})/)?.[1]
}

function incomeDescription(category: IncomeCategory, source?: string) {
  const base = category === 'other' ? 'Payment' : category === 'refund' || category === 'gift' ? capitalise(category) : `${capitalise(category)} income`
  return { value: source ? `${base} from ${source}` : category === 'other' ? 'Payment received' : base, confidence: 0.6 }
}

/** Personal or organizational, only when the words say so ("for the office", "my personal"); otherwise the client decides from the account type. */
export function guessOwnership(text: string): Ownership | undefined {
  if (/\b(personal|personally|my own|myself|family|home|private)\b/i.test(text)) return 'personal'
  if (/\b(organi[sz]ation(?:al)?|company|office|business|firm|official|team)\b/i.test(text)) return 'organizational'
  return undefined
}

/** True when a dictated phrase says money came in rather than a to-do. */
export function isIncomeStatement(text: string) {
  return INCOME_CUE.test(text) && !!parseAmount(text) && !/\b(remind me|need to|have to|must|should|don'?t forget|by (?:mon|tue|wed|thu|fri|sat|sun|tomorrow|next|end))/i.test(text)
}

const CLAUSE_SPLIT = /,\s+(?:and\s+)?|\s+and\s+(?=(?:also\s+)?(?:i\s+)?(?:paid|spent|received|recieved|earned|bought|got|submit|send|call|email|pay|book|remind|wish|schedule|finish|prepare|review|follow|buy|meet|renew|update|complete|file|check|order|write|share)\b)/i

/** "paid 450 for the cab, received 20000 from Sharma and submit the GST report by Friday" → three phrases. Only phrases with money in them are split further. */
function expandMoneyClauses(parts: string[]): string[] {
  return parts.flatMap((p) => (/\d/.test(p) && (INCOME_CUE.test(p) || EXPENSE_CUE.test(p)) ? p.split(CLAUSE_SPLIT).map((x) => x?.trim()).filter((x): x is string => !!x && x.length > 3) : [p]))
}

/** True when a dictated phrase is a spending statement rather than a to-do. */
export function isExpenseStatement(text: string) {
  return EXPENSE_CUE.test(text) && !!parseAmount(text) && !/\b(remind me|need to|have to|must|should|don'?t forget|by (?:mon|tue|wed|thu|fri|sat|sun|tomorrow|next|end))/i.test(text)
}

// ---------------------------------------------------------------------------
// "Improve with AI" on the task form.

export function polishTask(req: PolishTaskRequest, categories: Category[]): PolishTaskResponse {
  const ref = new Date(req.referenceTime)
  const raw = [req.title, req.description].filter(Boolean).join('. ')
  const deadline = resolveDeadline(raw, ref)
  const followUp = detectFollowUp(raw, ref, deadline.value)
  const action = extractAction(req.title, deadline.phrase, followUp.required ? followUp.cue : undefined)
  let title = action.value.replace(/\s+/g, ' ').trim()
  let description = req.description?.trim() || undefined
  // Long rambling titles: keep a crisp title and move the full text into the description.
  const words = title.split(' ')
  if (words.length > 12) {
    title = words.slice(0, 10).join(' ').replace(/[\s,;:-]+$/, '')
    description = description ? `${req.title.trim()}\n\n${description}` : req.title.trim()
  }
  title = capitalise(title.replace(/[.!]+$/, ''))
  const priority = detectPriority(raw, deadline.value, ref)
  const category = detectCategory(raw, categories)
  const lower = raw.toLowerCase()
  const tags = TAG_KEYWORDS.filter((k) => lower.includes(k.replace('-', ' ')) || lower.includes(k))
  if (followUp.required && !tags.includes('follow-up')) tags.push('follow-up')
  return {
    extractionId: uid('pol'),
    provider: 'heuristic',
    title,
    description,
    categoryId: category.categoryId,
    priority: priority.value,
    tags,
    dueAt: deadline.ambiguous ? undefined : deadline.value,
    dueAtPhrase: deadline.ambiguous ? undefined : deadline.phrase,
    followUp: followUp.required && followUp.dueAt ? { note: followUp.note ?? 'Follow up', dueAt: followUp.dueAt, urgency: followUp.urgency ?? 'medium' } : undefined,
  }
}
