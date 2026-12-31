import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizeSuggestion, suggestAudience } from '../src/ai/audience.js';
import { GeminiAiProvider } from '../src/ai/gemini.js';
import { HeuristicAiProvider } from '../src/ai/heuristic.js';
import { AiIntakeService } from '../src/ai/service.js';
import { poolFor } from '../src/domain/audience.js';
import { allReportsOf, reportsDirectlyTo } from '../src/domain/reporting.js';

const PEOPLE = [
  { ref: 'p1', name: 'Ravi Kumar', post: 'Backend Developer', department: 'Engineering', teams: [] },
  { ref: 'p2', name: 'Neha Joshi', jobRole: 'Node.js Engineer', department: 'Engineering', teams: [] },
  { ref: 'p3', name: 'Amit Shah', post: 'Frontend Developer', department: 'Engineering', teams: [] },
  { ref: 'p4', name: 'Sara Khan', post: 'UI/UX Designer', department: 'Design Studio', teams: [] },
  { ref: 'p5', name: 'Kiran Patil', post: 'QA Engineer', department: 'Engineering', teams: ['Release Squad'] },
  { ref: 'p6', name: 'Meera Rao', post: 'HR Executive', department: 'Human Resources', teams: [] },
  { ref: 'p7', name: 'Amit Verma', post: 'Sales Executive', department: 'Sales', teams: [] },
];
const ask = (title, mode, extra = {}) => suggestAudience({ key: 't', title, ...extra }, PEOPLE, mode);

for (const [text, audience, refs] of [
  ["Tomorrow we'll connect internally to discuss backend things with backend team", 'me_and_others', ['p1', 'p2']],
  ['Ask the backend team to fix the login API', 'others', ['p1', 'p2']],
  ['Tell the frontend team that the backend API is ready', 'others', ['p3']],
  ['Frontend and backend developers should review the release plan', 'others', ['p1', 'p2', 'p3']],
  ['Meeting with HR team on Friday', 'me_and_others', ['p6']],
  ['UI/UX designers must share the new wireframes', 'others', ['p4']],
  ['Ask Ravi from the backend team to restart the server', 'others', ['p1']],
  ['Neha should send the test results', 'others', ['p2']],
  ['Let us plan the release with the Release Squad', 'me_and_others', ['p5']],
  ['Everyone must fill the timesheet', 'others', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']],
  ['उद्या बॅकएंड टीमसोबत मीटिंग आहे', 'me_and_others', ['p1', 'p2']],
  ['कल बैकएंड टीम के साथ चर्चा करनी है', 'me_and_others', ['p1', 'p2']],
]) {
  test(`rules: ${text}`, () => {
    const r = ask(text);
    assert.equal(r.audience, audience);
    assert.deepEqual(r.refs, refs);
  });
}

test('rules: own work stays with the writer, even when a specialty is the topic', () => {
  for (const text of ['Prepare my monthly report', 'Fix the API docs', 'Buy a new laptop', 'Pay the electricity bill']) assert.deepEqual([ask(text).audience, ask(text).refs], ['me', []], text);
});

test('rules: a first name two people share is never guessed', () => {
  assert.deepEqual(ask('Ask Amit to call the client').refs, []);
  assert.deepEqual(ask('Ask Amit Verma to call the client').refs, ['p7']);
});

test('rules: a chosen mode is kept and the original words count, not only the cleaned title', () => {
  assert.equal(ask('Ask the backend team to fix the API', 'me_and_others').audience, 'me_and_others');
  const r = ask('Discuss backend things', undefined, { sourceText: "tomorrow we'll connect to discuss backend things with the backend team" });
  assert.deepEqual([r.audience, r.refs], ['me_and_others', ['p1', 'p2']]);
});

test('finalize: only pool members, writer in or out by mode, needsPeople when nobody fits', () => {
  const idByRef = new Map([['p1', 'u1'], ['p2', 'u2']]);
  const f = (raw, mode) => finalizeSuggestion(raw, { key: 't', meId: 'me', idByRef, mode });
  assert.deepEqual(f({ audience: 'others', refs: ['p1', 'p1', 'p99'], confidence: 1 }).assigneeIds, ['u1']);
  assert.deepEqual(f({ audience: 'me_and_others', refs: ['p2'], confidence: 1 }).assigneeIds, ['me', 'u2']);
  assert.deepEqual(f({ audience: 'me', refs: ['p1'], confidence: 1 }), { key: 't', mode: 'me', assigneeIds: ['me'], needsPeople: false, confidence: 1 });
  const none = f({ audience: 'others', refs: ['p99'], group: 'Legal', confidence: 0.9 });
  assert.deepEqual([none.assigneeIds, none.needsPeople, none.group], [[], true, 'Legal']);
  assert.equal(f(undefined).mode, 'me');
});

test('reporting: every stored form of "Reports to" and an admin-set manager count', () => {
  const me = { id: 'me', name: 'Asha Rane', phone: '+91 98200 11111', jobRole: 'Tech Lead' };
  for (const reportsTo of ['Tech Lead', 'asha rane', 'Tech Lead — Asha Rane', 'CTO — Asha Rane · 9820011111', 'Someone, +919820011111']) assert.ok(reportsDirectlyTo({ reportsTo }, me), reportsTo);
  assert.ok(reportsDirectlyTo({ managerId: 'me' }, me));
  for (const reportsTo of [undefined, '', 'Tech Lead — Other Person', 'Lead']) assert.ok(!reportsDirectlyTo({ reportsTo }, me), String(reportsTo));
});

test('pool: under me only; team leads get direct reports, task.assign the whole line', () => {
  const p = (id, managerId, extra = {}) => ({ id, name: id, active: true, managerId, ...extra });
  const people = [p('me'), p('lead', 'me'), p('dev', 'lead'), p('other', 'boss'), p('gone', 'me', { active: false }), p('post', undefined, { designationId: 'd2' })];
  const me = { id: 'me', name: 'me', designationId: 'd1' };
  const designations = [{ id: 'd1', parent_id: null }, { id: 'd2', parent_id: 'd1' }];
  const ids = (x) => x.map((y) => y.id);
  assert.deepEqual(ids(poolFor({ me, canAssignAnyone: false, people, designations })), ['lead']);
  assert.deepEqual(ids(poolFor({ me, canAssignAnyone: true, people, designations })), ['lead', 'dev', 'post']);
  assert.deepEqual(ids(poolFor({ me: { id: 'dev', name: 'dev' }, canAssignAnyone: false, people, designations })), []);
  assert.deepEqual(ids(poolFor({ me: { id: 'hr', name: 'hr' }, canAssignAnyone: true, people, designations })), ['me', 'lead', 'dev', 'other', 'post']);
  assert.deepEqual(ids(allReportsOf({ id: 'a' }, [p('a', 'b'), p('b', 'a')])), ['b']); // a reporting loop ends
});

const envelope = (payload) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }), { status: 200 });
const gemini = (fn) => new GeminiAiProvider({ apiKey: 'AIzaTEST', retryDelayMs: 1, fetch: fn });

test('gemini: sends people by ref only, keeps valid suggestions and fills in a skipped task', async () => {
  let body;
  const provider = gemini(async (_u, init) => ((body = JSON.parse(init.body)), envelope({ suggestions: [{ key: 'a', audience: 'me_and_others', people: ['p1', 'p2'], group: 'Backend developers', confidence: 0.95 }, { key: 'zzz', audience: 'nobody' }] })));
  const r = await provider.suggestAssignees({ tasks: [{ key: 'a', title: 'Discuss backend things' }, { key: 'b', title: 'Ask the HR team to share the policy' }], people: PEOPLE, mode: undefined });
  assert.equal(r.provider, 'gemini');
  assert.deepEqual(r.suggestions[0], { key: 'a', audience: 'me_and_others', refs: ['p1', 'p2'], group: 'Backend developers', confidence: 0.95 });
  assert.deepEqual(r.suggestions[1].refs, ['p6']);
  assert.ok(body.generationConfig.responseSchema.properties.suggestions);
  assert.match(body.contents[0].parts[0].text, /Backend Developer/);
});

test('gemini: a quota error falls back to the rules', async () => {
  const r = await gemini(async () => new Response('{}', { status: 429 })).suggestAssignees({ tasks: [{ key: 'a', title: 'Ask the backend team to fix the API' }], people: PEOPLE });
  assert.deepEqual([r.provider, r.fallbackReason, r.suggestions[0].refs], ['heuristic', 'GEMINI_QUOTA', ['p1', 'p2']]);
});

test('service: maps refs to ids, sends no contact details, records the run', async () => {
  const user = (id, name, extra) => ({ id, email: `${name}@x.test`, phone: '9820012345', display_name: name, status: 'ACTIVE', member_active: 1, account_type: 'BUSINESS', approval_status: 'APPROVED', notification_prefs: '{}', created_at: new Date(), ...extra });
  const inserts = [];
  const db = {
    query: async (sql, params) => {
      if (/^INSERT INTO ai_intake_runs/.test(sql.trim())) return inserts.push(params), [{}];
      if (/FROM users u/.test(sql)) return [[user('u-me', 'Asha'), user('u-1', 'Ravi', { designation_name: 'Backend Developer', manager_id: 'u-me' }), user('u-2', 'Sara', { designation_name: 'UI/UX Designer', manager_id: 'u-me' }), user('u-3', 'Dev', { designation_name: 'Backend Developer', manager_id: 'u-other' })]];
      return [[]];
    },
  };
  let sent;
  const provider = gemini(async (_u, init) => ((sent = init.body), envelope({ suggestions: [{ key: 'form', audience: 'me_and_others', people: ['p1'], group: 'Backend team', confidence: 0.9 }] })));
  const service = new AiIntakeService({ db, cipher: { encrypt: (s) => s }, provider });
  const auth = { userId: 'u-me', user: { id: 'u-me', name: 'Asha' }, can: () => false, requireOrg: () => 'org', requireBusiness: () => 'org' };
  const r = await service.suggestAssignees(auth, { tasks: [{ key: 'form', title: 'Discuss backend' }] });
  assert.equal(r.poolSize, 2); // u-3 reports to someone else
  assert.deepEqual(r.suggestions, [{ key: 'form', mode: 'me_and_others', assigneeIds: ['u-me', 'u-1'], needsPeople: false, confidence: 0.9, group: 'Backend team' }]);
  assert.doesNotMatch(sent, /x\.test|9820012345|u-1|u-3/);
  assert.equal(inserts.length, 1);
});

test('service: nobody under the writer never calls the AI', async () => {
  const provider = new HeuristicAiProvider();
  provider.suggestAssignees = () => assert.fail('must not be called');
  const service = new AiIntakeService({ db: { query: async () => [[]] }, cipher: {}, provider });
  const auth = { userId: 'me', user: { id: 'me' }, can: () => false, requireOrg: () => 'org', requireBusiness: () => 'org' };
  const r = await service.suggestAssignees(auth, { tasks: [{ key: 'a', title: 'Ask the backend team' }] });
  assert.deepEqual([r.poolSize, r.suggestions[0].mode, r.suggestions[0].assigneeIds], [0, 'me', ['me']]);
});
