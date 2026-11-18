import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { errorHandler } from '../src/http/errors.js';
import { RATE_LIMIT_MESSAGE, registerRateLimit, routeLimits } from '../src/http/rateLimit.js';

async function tinyApp(rateLimit) {
  const config = { rateLimit: { enabled: true, windowMs: 60_000, global: 300, login: 10, sensitive: 5, otpVerify: 10, ...rateLimit } };
  const app = Fastify({ logger: false });
  app.setErrorHandler(errorHandler);
  await registerRateLimit(app, config);
  const limits = routeLimits(config);
  app.post('/auth/login', limits.login, async () => ({ ok: true }));
  app.post('/auth/register', limits.sensitive, async () => ({ ok: true }));
  app.get('/anything', async () => ({ ok: true }));
  await app.ready();
  return app;
}

test('login: 10 per minute per IP + email, then 429 with the contract envelope', async () => {
  const app = await tinyApp();
  const login = (email) => app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  for (let i = 0; i < 10; i++) assert.equal((await login('a@tay.co.in')).statusCode, 200);
  const res = await login('A@tay.co.in ');
  assert.equal(res.statusCode, 429);
  const body = res.json();
  assert.equal(body.error.code, 'RATE_LIMITED');
  assert.equal(body.error.message, RATE_LIMIT_MESSAGE);
  assert.ok(body.error.requestId);
  assert.ok(res.headers['retry-after']);
  // Another email from the same IP has its own budget.
  assert.equal((await login('b@tay.co.in')).statusCode, 200);
  await app.close();
});

test('register: 5 per minute per IP', async () => {
  const app = await tinyApp();
  for (let i = 0; i < 5; i++) assert.equal((await app.inject({ method: 'POST', url: '/auth/register', payload: {} })).statusCode, 200);
  const res = await app.inject({ method: 'POST', url: '/auth/register', payload: {} });
  assert.equal(res.statusCode, 429);
  assert.equal(res.json().error.code, 'RATE_LIMITED');
  await app.close();
});

test('global default applies to other routes', async () => {
  const app = await tinyApp({ global: 3 });
  for (let i = 0; i < 3; i++) assert.equal((await app.inject('/anything')).statusCode, 200);
  assert.equal((await app.inject('/anything')).statusCode, 429);
  await app.close();
});

test('RATE_LIMIT_ENABLED=false disables every limit', async () => {
  const app = await tinyApp({ enabled: false });
  for (let i = 0; i < 20; i++) assert.equal((await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@b.c' } })).statusCode, 200);
  await app.close();
});
