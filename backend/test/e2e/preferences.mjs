// Interface-language preference against a RUNNING backend with a THROW-AWAY database.
//   BASE=http://127.0.0.1:3100/api/v1 PW=... EXPECT_COLUMN=1 node test/e2e/preferences.mjs
// EXPECT_COLUMN=0 checks the "migration 008 not applied yet" behaviour (GET -> null, PUT -> 503).
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1'; const PW = process.env.PW; const COL = process.env.EXPECT_COLUMN !== '0'
if (!PW) throw new Error('set PW')
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++ }
const call = async (t, m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { ...(b ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j; try { j = await r.json() } catch {} return { s: r.status, j } }
const login = async (e) => { const r = await call(null, 'POST', '/auth/login', { email: e, password: PW }); return { tok: r.j.accessToken, user: r.j.user } }
const a = await login('admin@acme.test'), b = await login('employee@acme.test')
ok((await call(null, 'GET', '/user/preferences')).s === 401, 'requires sign-in (GET)')
ok((await call(null, 'PUT', '/user/preferences', { language: 'hi' })).s === 401, 'requires sign-in (PUT)')
const g0 = await call(a.tok, 'GET', '/user/preferences'); ok(g0.s === 200 && 'language' in g0.j, 'GET works for a signed-in user')
if (!COL) {
  ok(g0.j.language === null, 'before the migration GET returns { language: null }')
  const p = await call(a.tok, 'PUT', '/user/preferences', { language: 'hi' }); ok(p.s === 503 && p.j.error.code === 'FEATURE_UNAVAILABLE', 'before the migration PUT answers 503 FEATURE_UNAVAILABLE')
  const bad = await call(a.tok, 'PUT', '/user/preferences', { language: 'zz' }); ok(bad.s === 422, 'invalid codes are rejected (422) even before the migration')
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0)
}
ok(g0.j.language === null, 'a user who never chose has language null')
const put = await call(a.tok, 'PUT', '/user/preferences', { language: 'mr' }); ok(put.s === 200 && put.j.language === 'mr', 'PUT saves and returns the language')
ok((await call(a.tok, 'GET', '/user/preferences')).j.language === 'mr', 'GET returns the saved language')
ok((await call(b.tok, 'GET', '/user/preferences')).j.language === null, "another user's preference is untouched / not exposed")
for (const bad of ['zz', 'hi-IN', '', 'EN', '../x']) ok((await call(a.tok, 'PUT', '/user/preferences', { language: bad })).s === 422, `rejects "${bad}" (422)`)
ok((await call(a.tok, 'PUT', '/user/preferences', {})).s === 422, 'rejects a missing language (422)')
ok((await call(a.tok, 'GET', '/user/preferences')).j.language === 'mr', 'a rejected PUT does not change the saved value')
for (const code of ['en', 'ur', 'kok', 'mni', 'sat']) { const r = await call(a.tok, 'PUT', '/user/preferences', { language: code }); ok(r.s === 200 && r.j.language === code, `accepts ${code}`) }
const me = (await call(a.tok, 'GET', '/me')).j.user
ok(me.language === a.user.language, 'the profile/voice language (users.language) is NOT changed by the interface language')
await call(a.tok, 'PUT', '/user/preferences', { language: 'en' })
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0)
