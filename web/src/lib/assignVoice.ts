// Assign by words: turns "All the Operations Executive people should meet me at 1pm tomorrow" into the people it is for,
// a clean title and the other fields. The same rules as the Android app (`feature/tasks/voice/TaskVoiceLogic.kt`).
// Pure functions without imports (apart from types) so they can be unit tested with `node --test`.

export interface VPerson {
  id: string
  name: string
  active: boolean
  /** The person's post (job title). */
  designationId?: string
}
export interface VTeam {
  id: string
  name: string
  memberIds: string[]
}
export interface VPost {
  id: string
  name: string
}
export interface VCategory {
  id: string
  name: string
  active: boolean
}
/** A post that was named, and the number of people who hold it. */
export interface PostHit {
  id: string
  name: string
  count: number
}
export interface AssigneeMatch {
  personIds: string[]
  teamId?: string
  /** The words as they appeared (names, "me", post, team): used to clean them out of the title. */
  spoken: string[]
  /** First names several people share and that were not narrowed down: nobody is picked for them. */
  ambiguous: string[]
  posts: PostHit[]
  /** Posts that were named but that nobody (else) holds. */
  emptyPosts: string[]
}

interface Tok {
  text: string
  lower: string
  start: number
  end: number
}

const WORD = /[\p{L}\p{N}]+/gu
const GROUP_WORDS = new Set(['people', 'members', 'staff', 'employees', 'folks', 'team', 'everyone', 'persons'])

const tokens = (s: string): Tok[] => Array.from(s.matchAll(WORD), (m) => ({ text: m[0], lower: m[0].toLowerCase(), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }))
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function indexOfSeq(hay: Tok[], needle: string[], used: boolean[]): number {
  if (!needle.length || needle.length > hay.length) return -1
  for (let i = 0; i <= hay.length - needle.length; i++) if (needle.every((w, j) => !used[i + j] && hay[i + j].lower === w)) return i
  return -1
}

/** "Executive" → "Executives", "Secretary" → "Secretaries": the plural a speaker may use for a post. */
function plurals(word: string): string[] {
  const out = [word + 's', word + 'es']
  if (word.length > 2 && word.endsWith('y') && !'aeiou'.includes(word[word.length - 2])) out.push(word.slice(0, -1) + 'ies')
  return out
}

const SCOPE_WORDS = new Set(['from', 'of', 'in', 'among', 'amongst', 'within'])
const ALL_WORDS = new Set(['all', 'every', 'each', 'everyone', 'everybody', 'whole', 'entire'])

/**
 * Is the post at toks[at] only the place the named people come from ("from the Operations Executive team John and Andrew should
 * ...") rather than everyone who holds it ("all the Operations Executive people ...", "everyone from Operations Executive")?
 */
function isScope(toks: Tok[], at: number): boolean {
  let i = at - 1
  if (i >= 0 && toks[i].lower === 'the') i--
  if (i < 0 || !SCOPE_WORDS.has(toks[i].lower)) return false
  const before = toks[i - 1]?.lower
  if (before && ALL_WORDS.has(before)) return false // "everyone from ...", "all of ..."
  if (before === 'all' || (toks[i - 2] && ALL_WORDS.has(toks[i - 2].lower))) return false
  return true
}

/**
 * Finds the people (and team) a sentence is for. Posts ("all the Operations Executive people") expand to everyone who holds the
 * post, except the speaker. Names match as whole words, case-insensitively, against active people: a full name wins, a first name
 * counts when only one person has it, and a shared first name is reported as ambiguous instead of guessed. A post used as a place
 * to pick from ("from the Operations Executive team John and Andrew ...") is not expanded: only the people named get the task,
 * and a first name shared with someone outside that post means the one in the post.
 */
export function matchAssignees(text: string, people: VPerson[], teams: VTeam[], meId?: string, posts: VPost[] = []): AssigneeMatch {
  const toks = tokens(text)
  const empty: AssigneeMatch = { personIds: [], spoken: [], ambiguous: [], posts: [], emptyPosts: [] }
  if (!toks.length) return empty
  const used = toks.map(() => false)
  const found = new Map<string, number>() // person id -> position of the first word
  const spoken: string[] = []
  const active = people.filter((p) => p.active)
  const mark = (i: number, len: number) => {
    for (let j = i; j < i + len; j++) used[j] = true
  }
  const phrase = (i: number, len: number) => text.slice(toks[i].start, toks[i + len - 1].end)

  // Posts first.
  const postHits: PostHit[] = []
  const emptyPosts: string[] = []
  const scopeIds = new Set<string>()
  const scopes: { post: VPost; at: number; members: VPerson[] }[] = []
  for (const d of [...posts].sort((a, b) => tokens(b.name).length - tokens(a.name).length)) {
    const nt = tokens(d.name).map((t) => t.lower)
    if (!nt.length) continue
    const last = nt[nt.length - 1]
    const variants = [nt, ...plurals(last).map((p) => [...nt.slice(0, -1), p])]
    let at = -1
    let len = 0
    for (const v of variants) {
      const i = indexOfSeq(toks, v, used)
      if (i >= 0) {
        at = i
        len = v.length
        break
      }
    }
    if (at < 0) continue
    if (at + len < toks.length && !used[at + len] && GROUP_WORDS.has(toks[at + len].lower)) len++
    mark(at, len)
    spoken.push(phrase(at, len))
    const holders = active.filter((p) => p.designationId === d.id)
    const members = holders.filter((p) => p.id !== meId)
    if (isScope(toks, at)) {
      holders.forEach((h) => scopeIds.add(h.id))
      scopes.push({ post: d, at, members })
      continue
    }
    for (const m of members) if (!found.has(m.id)) found.set(m.id, at)
    if (members.length) postHits.push({ id: d.id, name: d.name, count: members.length })
    else emptyPosts.push(d.name)
  }

  // Teams next, so "finance team" is not read as a person called Finance.
  let teamId: string | undefined
  const teamMembers = new Set<string>()
  const activeIds = new Set(active.map((p) => p.id))
  for (const t of teams) {
    const nt = tokens(t.name).map((x) => x.lower)
    if (!nt.length) continue
    const base = nt.length > 1 && nt[nt.length - 1] === 'team' ? nt.slice(0, -1) : nt
    let at = -1
    let len = 0
    for (const c of [nt, [...base, 'team']]) {
      const i = indexOfSeq(toks, c, used)
      if (i >= 0) {
        at = i
        len = c.length
        break
      }
    }
    if (at < 0) continue
    mark(at, len)
    spoken.push(phrase(at, len))
    teamId ??= t.id
    for (const m of t.memberIds) if (activeIds.has(m)) teamMembers.add(m)
  }

  // Full names (two or more words).
  for (const p of active) {
    const nt = tokens(p.name).map((x) => x.lower)
    if (nt.length < 2) continue
    const i = indexOfSeq(toks, nt, used)
    if (i >= 0) {
      mark(i, nt.length)
      found.set(p.id, i)
      spoken.push(phrase(i, nt.length))
    }
  }

  // First names.
  const ambiguous: string[] = []
  const byFirst = new Map<string, VPerson[]>()
  for (const p of active) {
    const first = tokens(p.name)[0]?.lower ?? ''
    if (first.length >= 2) byFirst.set(first, [...(byFirst.get(first) ?? []), p])
  }
  for (const [first, all] of byFirst) {
    const i = toks.findIndex((t, k) => !used[k] && t.lower === first)
    if (i < 0) continue
    const inScope = all.filter((p) => scopeIds.has(p.id))
    const list = inScope.length ? inScope : all
    if (list.length === 1) {
      if (!found.has(list[0].id)) {
        found.set(list[0].id, i)
        spoken.push(toks[i].text)
      }
    } else if (!list.some((p) => found.has(p.id))) ambiguous.push(toks[i].text)
    used[i] = true
  }

  // "me" / "myself": the signed-in person.
  if (meId) {
    toks.forEach((t, i) => {
      const self = t.lower === 'myself' || (t.lower === 'me' && i > 0 && ['to', 'for', 'assign', 'give', 'allot'].includes(toks[i - 1].lower))
      if (self && !used[i]) {
        if (!found.has(meId)) found.set(meId, i)
        spoken.push(t.text)
        used[i] = true
      }
    })
  }

  // "From the Operations Executive team ..." with nobody named: it is for the whole post after all.
  for (const sc of scopes) {
    if (found.size === 0) {
      for (const m of sc.members) found.set(m.id, sc.at)
      if (sc.members.length) postHits.push({ id: sc.post.id, name: sc.post.name, count: sc.members.length })
      else emptyPosts.push(sc.post.name)
    }
  }

  const ids = new Set<string>([...found.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id))
  teamMembers.forEach((id) => ids.add(id))
  return { personIds: [...ids], teamId, spoken: [...new Set(spoken)], ambiguous: [...new Set(ambiguous)], posts: postHits, emptyPosts }
}

/**
 * Takes the assignment wording out of a title the AI left it in: "Assign checklist to Karan and Sneha" → "Checklist",
 * "Ask Anita to submit the report" → "Submit the report", "All the Operations Executive people should meet me" → "Meet me".
 * Only phrases made of the [spoken] names are removed; the original is kept if nothing sensible is left.
 */
export function cleanTitle(title: string, spoken: string[]): string {
  const original = title.trim()
  if (!original || !spoken.length) return original
  const alt = [...spoken].sort((a, b) => b.length - a.length).map(escapeRe).join('|')
  const name = `(?:the\\s+)?(?:${alt})(?:\\s+team)?`
  const names = `${name}(?:\\s*(?:,|&|and)\\s*${name})*`
  const rules = [
    new RegExp(`^\\s*(?:please\\s+)?(?:assign|give|allot|delegate|send)\\s+(?:this|that|a task|the task|task)\\s+to\\s+${names}\\s*[:,\\-–]?\\s*`, 'i'),
    new RegExp(`^\\s*(?:please\\s+)?(?:ask|tell|request|get|have|let)\\s+${names}\\s+to\\s+`, 'i'),
    new RegExp(`^\\s*(?:please\\s+)?(?:give|assign|allot|delegate)\\s+${names}\\s+(?:the\\s+|a\\s+|an\\s+)?`, 'i'),
    new RegExp(`^\\s*(?:please\\s+)?(?:all|every|each|everyone in|everybody in)?\\s*(?:of\\s+)?${names}\\s+(?:should|must|need to|needs to|have to|has to|will|shall|can|could)\\s+`, 'i'),
    new RegExp(`^\\s*(?:please\\s+)?(?:from|of|in|among|amongst|within)\\s+${names}\\s*[:,\\-–]?\\s*${names}\\s+(?:should|must|need to|needs to|have to|has to|will|shall|can|could)\\s+`, 'i'),
    new RegExp(`\\s+(?:to|for)\\s+${names}\\b`, 'i'),
  ]
  let t = original
  for (const r of rules) t = t.replace(r, '')
  t = t.replace(/^\s*(?:please\s+)?(?:assign|allot|delegate)\s+/i, '')
  t = t.replace(/\s{2,}/g, ' ').trim().replace(/^[:,\-– ]+|[:,\-– ]+$/g, '')
  // Only the assigning verb is left ("Assign to Karan" → "Assign"): that is not a task, keep what was said.
  if (t.length < 2 || ['assign', 'allot', 'delegate', 'give', 'ask', 'tell', 'send', 'please'].includes(t.toLowerCase())) return original
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/**
 * For a task that goes to other people, "me" in the title means the person who made it, which the assignees would read as
 * themselves: "Meet me" → "Meet Priya Sharma (Managing Director)".
 */
export function speakerToName(title: string, name?: string, post?: string): string {
  if (!name?.trim()) return title
  const who = post?.trim() ? `${name} (${post})` : name
  return title.replace(/\bme\b/gi, who).replace(/\bmy\b/gi, `${name}'s`)
}

export type VPriority = 'high' | 'medium' | 'low'

/** A priority the speaker said outright ("low priority", "urgent"). It beats the assistant's guess. */
export function explicitPriority(text: string): VPriority | undefined {
  const m = /\b(high|medium|low)\s+priority\b|\bpriority\s+(?:is\s+|of\s+)?(high|medium|low)\b/i.exec(text)
  if (m) return (m[1] ?? m[2]).toLowerCase() as VPriority
  return /\b(urgent|urgently|asap|immediately)\b/i.test(text) ? 'high' : undefined
}

/** The parts of an extraction candidate that are used (a subset of `TaskCandidate` in the API contract). */
export interface CandidateLike {
  actionItem: { value: string }
  description?: string
  deadline: { value?: string }
  category: { categoryId?: string; label?: string }
  tags: { value: string[]; confidence: number }
  priority: { value: VPriority; confidence: number }
  followUp: { required: boolean; note?: string; dueAt?: string }
}

/** What the words said, ready to be put into the form (undefined / empty = not mentioned, leave the field alone). */
export interface AssignFill {
  title?: string
  description?: string
  categoryId?: string
  priority?: VPriority
  /** ISO instant. */
  dueAt?: string
  tags: string[]
  followUpDays?: number
  followUpNote?: string
  assigneeIds: string[]
  teamId?: string
  viaVoice: boolean
  /** Names of the fields that were filled, for the "Filled from what you said" line. */
  filled: string[]
  ambiguous: string[]
  basicRules: boolean
  posts: PostHit[]
  emptyPosts: string[]
}

export interface BuildArgs {
  text: string
  candidate?: CandidateLike
  people: VPerson[]
  teams: VTeam[]
  posts: VPost[]
  categories: VCategory[]
  meId?: string
  meName?: string
  mePost?: string
  viaVoice: boolean
}

export function buildFill(a: BuildArgs): AssignFill {
  const said = a.text.trim()
  const c = a.candidate
  const who = matchAssignees(said, a.people, a.teams, a.meId, a.posts)
  let title = cleanTitle(c?.actionItem.value?.trim() || said, who.spoken)
  if (who.personIds.some((id) => id !== a.meId)) title = speakerToName(title, a.meName, a.mePost)
  title = title.slice(0, 200)

  const dueAt = c?.deadline.value || undefined
  const priority = explicitPriority(said) ?? (c && c.priority.confidence > 0 ? c.priority.value : undefined)
  const cats = a.categories.filter((x) => x.active)
  const categoryId = c ? (cats.find((x) => x.id === c.category.categoryId)?.id ?? (c.category.label ? cats.find((x) => x.name.toLowerCase() === c.category.label!.toLowerCase())?.id : undefined)) : undefined
  const tags = c && c.tags.confidence > 0 ? [...new Set(c.tags.value.map((x) => x.trim()).filter(Boolean))].slice(0, 8) : []
  // The assistant echoes the whole sentence as the description when it has nothing better: that is noise here.
  const description = c?.description?.trim() && c.description.trim().toLowerCase() !== said.toLowerCase() ? c.description.trim() : undefined
  const fuDue = c?.followUp.required ? c.followUp.dueAt : undefined
  let followUpDays: number | undefined
  if (fuDue && dueAt && new Date(fuDue) < new Date(dueAt)) followUpDays = Math.min(60, Math.max(0, Math.floor((new Date(dueAt).getTime() - new Date(fuDue).getTime()) / 86_400_000)))

  const filled = ['Title']
  if (who.personIds.length) filled.push('Assignees')
  if (dueAt) filled.push('Deadline')
  if (priority) filled.push('Priority')
  if (categoryId) filled.push('Category')
  if (tags.length) filled.push('Tags')
  if (followUpDays !== undefined) filled.push('Follow-up')
  return {
    title: title || undefined,
    description,
    categoryId,
    priority,
    dueAt,
    tags,
    followUpDays,
    followUpNote: followUpDays !== undefined ? c?.followUp.note?.trim() || undefined : undefined,
    assigneeIds: who.personIds,
    teamId: who.teamId,
    viaVoice: a.viaVoice,
    filled,
    ambiguous: who.ambiguous,
    basicRules: !c,
    posts: who.posts,
    emptyPosts: who.emptyPosts,
  }
}
