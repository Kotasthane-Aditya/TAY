import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFill, cleanTitle, explicitPriority, matchAssignees, speakerToName, type CandidateLike, type VPerson, type VPost, type VTeam } from './assignVoice.ts'

const person = (id: string, name: string, extra: Partial<VPerson> = {}): VPerson => ({ id, name, active: true, ...extra })

const karan = person('karan', 'Karan Mehta')
const sneha = person('sneha', 'Sneha Iyer')
const anita = person('anita', 'Anita Desai')
const priya = person('priya', 'Priya Sharma')
const rahulV = person('rahulv', 'Rahul Verma')
const rahulK = person('rahulk', 'Rahul Kumar')
const meera = person('meera', 'Meera Joshi', { active: false })
const people = [karan, sneha, anita, priya, rahulV, rahulK, meera]
const finance: VTeam = { id: 't-fin', name: 'Finance Team', memberIds: ['karan', 'meera', 'sneha'] }

// ---- who
test('first names of several people, in the order said', () => {
  assert.deepEqual(matchAssignees('Assign the checklist to Karan and Sneha by Friday', people, [], 'me').personIds, ['karan', 'sneha'])
  assert.deepEqual(matchAssignees('Sneha and Karan should send the report', people, [], 'me').personIds, ['sneha', 'karan'])
})
test('a full name wins and matching ignores case', () => {
  assert.deepEqual(matchAssignees('ask PRIYA sharma to review it', people, [], 'me').personIds, ['priya'])
})
test('a first name shared by two people is ambiguous, not guessed; the full name settles it', () => {
  const m = matchAssignees('Ask Rahul to call the vendor', people, [], 'me')
  assert.deepEqual(m.personIds, [])
  assert.deepEqual(m.ambiguous, ['Rahul'])
  assert.deepEqual(matchAssignees('Ask Rahul Kumar to call the vendor', people, [], 'me').personIds, ['rahulk'])
})
test('inactive people and part-words are never picked', () => {
  assert.deepEqual(matchAssignees('Assign this to Meera', people, [], 'me').personIds, [])
  assert.deepEqual(matchAssignees('Assign this to Karanveer', people, [], 'me').personIds, [])
})
test('me and myself only count in an assigning phrase', () => {
  assert.deepEqual(matchAssignees('Assign this to me: call the bank', people, [], 'me').personIds, ['me'])
  assert.deepEqual(matchAssignees('I will do it myself', people, [], 'me').personIds, ['me'])
  assert.deepEqual(matchAssignees('Remind me to call the bank', people, [], 'me').personIds, [])
  assert.deepEqual(matchAssignees('Assign this to me', people, [], undefined).personIds, [])
})
test('a team name picks the team and its active members', () => {
  const m = matchAssignees('Give the finance team the invoice reconciliation by Monday', people, [finance], 'me')
  assert.equal(m.teamId, 't-fin')
  assert.deepEqual(m.personIds, ['karan', 'sneha'])
})
test('names in another script do not match a latin directory', () => {
  assert.deepEqual(matchAssignees('कारण को रिपोर्ट भेजने का काम दो', people, [], 'me').personIds, [])
})

// ---- posts: "all the Operations Executive people should meet me"
const posts: VPost[] = [
  { id: 'd-md', name: 'Managing Director' },
  { id: 'd-opsm', name: 'Operations Manager' },
  { id: 'd-opse', name: 'Operations Executive' },
  { id: 'd-exec', name: 'Executive' },
  { id: 'd-proc', name: 'Procurement Executive' },
]
const boss = person('boss', 'Priya Sharma', { designationId: 'd-md' })
const oe1 = person('oe1', 'Karan Mehta', { designationId: 'd-opse' })
const oe2 = person('oe2', 'Vikram Rao', { designationId: 'd-opse' })
const oeInactive = person('oe3', 'Meera Joshi', { active: false, designationId: 'd-opse' })
const mgr = person('mgr', 'Rahul Verma', { designationId: 'd-opsm' })
const staff = [boss, oe1, oe2, oeInactive, mgr]
const matchPosts = (text: string, meId = 'boss', ppl = staff) => matchAssignees(text, ppl, [], meId, posts)

test('a post name picks everyone who holds it', () => {
  const m = matchPosts('All the Operations Executive people should meet me at 1:00 pm tomorrow')
  assert.deepEqual(m.personIds, ['oe1', 'oe2']) // the inactive one is left out
  assert.deepEqual(m.posts, [{ id: 'd-opse', name: 'Operations Executive', count: 2 }])
  assert.deepEqual(m.emptyPosts, [])
})
test('the plural of a post works too', () => {
  assert.deepEqual(matchPosts('Operations Executives please send your reports').personIds, ['oe1', 'oe2'])
  assert.deepEqual(matchPosts('tell the operations managers about the audit').personIds, ['mgr'])
})
test('the longer post wins over a shorter one it contains', () => {
  const m = matchPosts('Operations Executive people should attend', 'boss', [...staff, person('x', 'Other Exec', { designationId: 'd-exec' })])
  assert.deepEqual(m.personIds, ['oe1', 'oe2'])
})
test('the speaker is not one of the people they address; a post nobody holds is reported', () => {
  const m = matchPosts('all Operations Managers should meet me', 'mgr')
  assert.deepEqual(m.personIds, [])
  assert.deepEqual(m.emptyPosts, ['Operations Manager'])
  assert.deepEqual(matchPosts('All Procurement Executive people should send quotes').emptyPosts, ['Procurement Executive'])
})
test('a post can be combined with a named person; without posts nothing is picked for a post name', () => {
  assert.deepEqual(new Set(matchPosts('Rahul and all the Operations Executive people should meet me').personIds), new Set(['mgr', 'oe1', 'oe2']))
  assert.deepEqual(matchAssignees('All the Operations Executive people should meet me', staff, [], 'boss').personIds, [])
})

// ---- "from the Operations Executive team John and Andrew should ...": the post is only where the names come from
const john = person('john', 'John Dsouza', { designationId: 'd-opse' })
const andrew = person('andrew', 'Andrew Lee', { designationId: 'd-opse' })
const johnHr = person('johnhr', 'John Mathew', { designationId: 'd-hr' })
const squad = [boss, oe1, oe2, john, andrew, johnHr, mgr]
const posts2: VPost[] = [...posts, { id: 'd-hr', name: 'HR Executive' }]
const matchScope = (text: string, ppl = squad) => matchAssignees(text, ppl, [], 'boss', posts2)

test('from the POST team NAMES: only the people named get it, not the whole post', () => {
  const m = matchScope('from Operations Executive team john, andrew should meet me at 1:00 pm tomorrow')
  assert.deepEqual(m.personIds, ['john', 'andrew'])
  assert.deepEqual(m.posts, [])
  assert.deepEqual(m.emptyPosts, [])
  assert.deepEqual(m.ambiguous, [])
})
test('a first name shared with someone outside the post means the one in the post', () => {
  assert.deepEqual(matchScope('From the Operations Executive team John should meet me').personIds, ['john'])
  assert.deepEqual(matchScope('John from the HR Executive team should meet me').personIds, ['johnhr'])
  // without the post there is no way to tell the two Johns apart
  assert.deepEqual(matchScope('John should meet me').personIds, [])
  assert.deepEqual(matchScope('John should meet me').ambiguous, ['John'])
})
test('names before the post, and "among"/"of"/"in", work the same', () => {
  assert.deepEqual(matchScope('Andrew and John of Operations Executive should meet me').personIds, ['andrew', 'john'])
  assert.deepEqual(matchScope('among the Operations Executives john and andrew should meet me').personIds, ['john', 'andrew'])
})
test('"everyone from POST" and "all of POST" still mean the whole post', () => {
  assert.deepEqual(matchScope('everyone from Operations Executive should meet me').personIds, ['oe1', 'oe2', 'john', 'andrew'])
  assert.deepEqual(matchScope('all of the Operations Executive team should meet me').personIds, ['oe1', 'oe2', 'john', 'andrew'])
})
test('from the POST team with nobody named is for the whole post', () => {
  const m = matchScope('from the Operations Executive team please meet me')
  assert.deepEqual(m.personIds, ['oe1', 'oe2', 'john', 'andrew'])
  assert.deepEqual(m.posts, [{ id: 'd-opse', name: 'Operations Executive', count: 4 }])
})
test('the scoped sentence becomes a clean title for exactly the two people', () => {
  const said = 'from Operations Executive team john, andrew should meet me at 1:00 pm tomorrow'
  for (const ai of [said, 'From Operations Executive team john, andrew should meet me', 'Meet me']) {
    const f = buildFill({
      text: said,
      candidate: candidate({ actionItem: { value: ai }, priority: { value: 'medium', confidence: 0 } }),
      people: squad,
      teams: [],
      posts: posts2,
      categories: [],
      meId: 'boss',
      meName: 'Priya Sharma',
      mePost: 'Managing Director',
      viaVoice: true,
    })
    assert.ok(f.title?.startsWith('Meet Priya Sharma (Managing Director)'), `${ai} -> ${f.title}`)
    assert.ok(!/john|andrew|operations/i.test(f.title ?? ''), f.title)
    assert.deepEqual(f.assigneeIds, ['john', 'andrew'])
    assert.deepEqual(f.posts, [])
  }
})

// ---- title
test('assign X to NAMES leaves just the task', () => {
  const said = 'Assign quarterly compliance checklist to Karan and Sneha'
  assert.equal(cleanTitle(said, matchAssignees(said, people, [], 'me').spoken), 'Quarterly compliance checklist')
})
test('ask NAME to do X, give the team X, assign this to me: Y', () => {
  const a = 'Ask Anita to submit the weekly report'
  assert.equal(cleanTitle(a, matchAssignees(a, people, [], 'me').spoken), 'Submit the weekly report')
  const b = 'Give the finance team the invoice reconciliation'
  assert.equal(cleanTitle(b, matchAssignees(b, people, [finance], 'me').spoken), 'Invoice reconciliation')
  const c = 'Assign this to me: call the bank about GST refund'
  assert.equal(cleanTitle(c, matchAssignees(c, people, [], 'me').spoken), 'Call the bank about GST refund')
})
test('all the POST should is taken off the front', () => {
  const said = 'All the Operations Executive people should submit the weekly report'
  assert.equal(cleanTitle(said, matchPosts(said).spoken), 'Submit the weekly report')
})
test('words that are not names are never removed; nothing left keeps the original', () => {
  const said = 'Send the report to the client and ask Karan to review'
  assert.ok(cleanTitle(said, matchAssignees(said, people, [], 'me').spoken).includes('to the client'))
  assert.equal(cleanTitle('Assign to Karan', ['Karan']), 'Assign to Karan')
  assert.equal(cleanTitle('Do it', []), 'Do it')
})
test('me in the title becomes the speaker, with their post', () => {
  assert.equal(speakerToName('Meet me', 'Priya Sharma', 'MD'), 'Meet Priya Sharma (MD)')
  assert.equal(speakerToName('Review my draft', 'Priya Sharma'), "Review Priya Sharma's draft")
  assert.equal(speakerToName('Meet me'), 'Meet me')
})

// ---- priority + the whole fill
test('an explicit priority is read from the words', () => {
  assert.equal(explicitPriority('give it low priority'), 'low')
  assert.equal(explicitPriority('priority high please'), 'high')
  assert.equal(explicitPriority('this is urgent'), 'high')
  assert.equal(explicitPriority('call the bank'), undefined)
})

const fri = '2026-11-27T11:30:00Z'
const candidate = (over: Partial<CandidateLike> = {}): CandidateLike => ({
  actionItem: { value: 'Assign quarterly compliance checklist to Karan and Sneha' },
  deadline: { value: fri },
  category: {},
  tags: { value: [], confidence: 0 },
  priority: { value: 'high', confidence: 0.7 },
  followUp: { required: false },
  ...over,
})
const base = { people, teams: [], posts: [], categories: [{ id: 'cat-fin', name: 'Finance', active: true }], meId: 'me', viaVoice: true }

test('the example sentence becomes a task for the executives to meet the managing director', () => {
  const said = 'All the Operations Executive people should meet me at 1:00 pm tomorrow'
  const f = buildFill({
    text: said,
    candidate: candidate({ actionItem: { value: 'All the Operations Executive people should meet me' }, priority: { value: 'medium', confidence: 0 } }),
    people: staff,
    teams: [],
    posts,
    categories: [],
    meId: 'boss',
    meName: 'Priya Sharma',
    mePost: 'Managing Director',
    viaVoice: true,
  })
  assert.equal(f.title, 'Meet Priya Sharma (Managing Director)')
  assert.deepEqual(f.assigneeIds, ['oe1', 'oe2'])
  assert.equal(f.dueAt, fri)
  assert.deepEqual(f.posts.map((p) => p.name), ['Operations Executive'])
  assert.equal(f.priority, undefined)
})
test('build fills title, people, deadline and priority; spoken priority beats the guess', () => {
  const said = 'Assign quarterly compliance checklist to Karan and Sneha by Friday 5pm high priority'
  const f = buildFill({ ...base, text: said, candidate: candidate() })
  assert.equal(f.title, 'Quarterly compliance checklist')
  assert.deepEqual(f.assigneeIds, ['karan', 'sneha'])
  assert.equal(f.priority, 'high')
  assert.deepEqual(f.filled, ['Title', 'Assignees', 'Deadline', 'Priority'])
  assert.equal(f.basicRules, false)
  assert.equal(buildFill({ ...base, text: 'Give Anita the invoices by Monday, low priority', candidate: candidate() }).priority, 'low')
})
test('category by id or name (active only), description echo dropped, follow-up in days', () => {
  assert.equal(buildFill({ ...base, text: 'x thing', candidate: candidate({ category: { categoryId: 'cat-fin' } }) }).categoryId, 'cat-fin')
  assert.equal(buildFill({ ...base, text: 'x thing', candidate: candidate({ category: { label: 'finance' } }) }).categoryId, 'cat-fin')
  assert.equal(buildFill({ ...base, text: 'x thing', candidate: candidate({ category: { categoryId: 'nope' } }) }).categoryId, undefined)
  assert.equal(buildFill({ ...base, text: 'Do the thing', candidate: candidate({ description: 'Do the thing' }) }).description, undefined)
  const fu = buildFill({ ...base, text: 'x', candidate: candidate({ followUp: { required: true, note: 'Check', dueAt: '2026-11-25T11:30:00Z' } }) })
  assert.equal(fu.followUpDays, 2)
  assert.equal(fu.followUpNote, 'Check')
})
test('without the assistant the sentence still gives a title and the people', () => {
  const f = buildFill({ ...base, text: 'Ask Anita to submit the weekly report' })
  assert.equal(f.title, 'Submit the weekly report')
  assert.deepEqual(f.assigneeIds, ['anita'])
  assert.equal(f.basicRules, true)
  assert.equal(f.dueAt, undefined)
})
