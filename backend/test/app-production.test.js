// createApp in production mode with stub dependencies (no MySQL, Redis, SMTP or AWS).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { createFieldCipher } from '../src/lib/crypto.js';
import { createStorage } from '../src/lib/storage.js';
import { createAiProvider } from '../src/ai/provider.js';

async function prodApp(extraEnv = {}) {
  const cfg = config({
    NODE_ENV: 'production',
    JWT_SECRET: crypto.randomBytes(48).toString('base64'),
    FIELD_ENCRYPTION_KEY_BASE64: crypto.randomBytes(32).toString('base64'),
    MYSQL_HOST: 'h', MYSQL_DATABASE: 'd', MYSQL_USER: 'u', MYSQL_PASSWORD: 'p',
    CORS_ORIGINS: 'https://tay.co.in', API_PUBLIC_URL: 'https://api.tay.co.in', APP_URL: 'https://tay.co.in', TRUST_PROXY: '1',
    ...extraEnv,
  });
  const writes = [];
  const db = {
    query: async (sql) => {
      if (sql === 'SELECT 1') return [[{ 1: 1 }]];
      if (/information_schema\.(columns|tables)/.test(sql)) return [[]]; // startup probes (expenses.entry_type, personal_celebrations): read-only, not a write
      writes.push(sql);
      return [[]];
    },
    transaction: async () => { throw new Error('no db'); },
  };
  const app = await createApp({
    config: cfg, db, logger: false,
    cipher: createFieldCipher(cfg.encryptionKey),
    queues: { enabled: false },
    storage: createStorage({ dir: path.join(os.tmpdir(), 'tay-prod-test'), publicUrl: cfg.publicUrl, secret: 'x' }),
    aiProvider: createAiProvider(),
  });
  await app.ready();
  return { app, writes };
}

test('production: no /docs, security headers, health reports email + storage', async () => {
  const { app } = await prodApp();
  assert.equal((await app.inject('/docs')).statusCode, 404);
  const res = await app.inject('/health');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().email, { configured: false });
  assert.deepEqual(res.json().storage, { driver: 'local' });
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
  assert.match(res.headers['strict-transport-security'], /max-age=31536000/);
  assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin');
  assert.equal(res.headers['x-powered-by'], undefined);
  await app.close();
});

test('production without SMTP, with sign-up verification on: register answers 503 SERVICE_UNAVAILABLE without writing', async () => {
  const { app, writes } = await prodApp({ REQUIRE_SIGNUP_VERIFICATION: 'true' });
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { name: 'A', email: 'a@x.in', phone: '9876543210', password: 'Abcdefg1' } });
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().error.code, 'SERVICE_UNAVAILABLE');
  assert.equal(res.json().error.message, 'Email delivery is not configured. Contact support.');
  assert.equal(writes.length, 0);
  // Phone-only sign-up needs SMS (or the email migration); with neither available it also fails fast without writing.
  const phoneOnly = await app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { name: 'A', phone: '9876543210', password: 'Abcdefg1' } });
  assert.equal(phoneOnly.statusCode, 503);
  assert.equal(writes.length, 0);
  const smsForgot = await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { phone: '9876543210' } });
  assert.equal(smsForgot.statusCode, 503);
  assert.equal(smsForgot.json().error.message, 'SMS delivery is not configured. Contact support.');
  const forgot = await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { email: 'a@x.in' } });
  assert.equal(forgot.statusCode, 503);
  await app.close();
});

test('ENABLE_API_DOCS=true exposes Swagger UI in production', async () => {
  const { app } = await prodApp({ ENABLE_API_DOCS: 'true' });
  const res = await app.inject('/docs/');
  assert.equal(res.statusCode, 200);
  await app.close();
});

test('MySQL 8 native UUID_TO_BIN rejecting a malformed id maps to 404, not 500', async () => {
  const { errorHandler } = await import('../src/http/errors.js');
  let sent;
  const reply = { code(s) { this.s = s; return this; }, send(b) { sent = { status: this.s, ...b }; } };
  errorHandler(Object.assign(new Error("Incorrect string value: 'abc' for function uuid_to_bin"), { code: 'ER_WRONG_VALUE_FOR_TYPE', errno: 1411 }), { id: 'r1', log: { warn() {}, error() {} } }, reply);
  assert.equal(sent.status, 404);
  assert.equal(sent.error.code, 'NOT_FOUND');
});
