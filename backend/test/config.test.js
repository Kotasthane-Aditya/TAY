import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { config, validateProductionEnv } from '../src/config.js';

const strong = {
  NODE_ENV: 'production',
  JWT_SECRET: crypto.randomBytes(48).toString('base64'),
  FIELD_ENCRYPTION_KEY_BASE64: crypto.randomBytes(32).toString('base64'),
  MYSQL_HOST: 'db.example.internal',
  MYSQL_DATABASE: 'tay',
  MYSQL_USER: 'tay_app',
  MYSQL_PASSWORD: 'x'.repeat(24),
  CORS_ORIGINS: 'https://tay.co.in',
  API_PUBLIC_URL: 'https://api.tay.co.in',
  APP_URL: 'https://tay.co.in',
  TRUST_PROXY: '1',
  SMTP_HOST: 'email-smtp.ap-south-1.amazonaws.com',
  SMS_PROVIDER: 'msg91',
};

test('production config with strong settings passes without warnings', () => {
  const { errors, warnings } = validateProductionEnv(strong);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  const cfg = config(strong);
  assert.equal(cfg.isProduction, true);
  assert.equal(cfg.exposeDevOtp, false);
  assert.equal(cfg.enableApiDocs, false);
  assert.equal(cfg.appUrl, 'https://tay.co.in');
  assert.equal(cfg.mail.port, 587);
  assert.equal(cfg.mail.secure, false);
  assert.equal(cfg.mail.from, 'tay.co.in <no-reply@tay.co.in>');
});

test('production fails fast on weak or missing secrets', () => {
  for (const [patch, pattern] of [
    [{ JWT_SECRET: undefined }, /JWT_SECRET is not set/],
    [{ JWT_SECRET: 'development-only-secret-replace-me' }, /default value/],
    [{ JWT_SECRET: 'replace-with-at-least-32-random-bytes' }, /default value/],
    [{ JWT_SECRET: 'short-secret' }, /at least 32/],
    [{ FIELD_ENCRYPTION_KEY_BASE64: undefined }, /FIELD_ENCRYPTION_KEY_BASE64 is not set/],
    [{ FIELD_ENCRYPTION_KEY_BASE64: Buffer.alloc(32).toString('base64') }, /all-zero/],
    [{ FIELD_ENCRYPTION_KEY_BASE64: 'abcd' }, /32 bytes/],
    [{ MYSQL_PASSWORD: '' }, /MySQL settings missing: MYSQL_PASSWORD/],
    [{ TRUST_PROXY: undefined }, /TRUST_PROXY must be set explicitly/],
    [{ TRUST_PROXY: 'true' }, /TRUST_PROXY must be false or a non-negative integer/],
    [{ CORS_ORIGINS: ' , ' }, /CORS_ORIGINS is empty/],
    [{ STORAGE_DRIVER: 's3' }, /S3_BUCKET/],
  ]) {
    const env = { ...strong, ...patch };
    assert.throws(() => config(env), pattern, JSON.stringify(patch));
  }
});

test('production warns (does not fail) on http URLs, localhost CORS and missing SMTP', () => {
  const env = { ...strong, API_PUBLIC_URL: 'http://api.tay.co.in', CORS_ORIGINS: 'https://tay.co.in,http://localhost:5173', SMTP_HOST: '' };
  const cfg = config(env);
  assert.equal(cfg.warnings.length, 3);
  assert.match(cfg.warnings.join('\n'), /API_PUBLIC_URL should be an https/);
  assert.match(cfg.warnings.join('\n'), /localhost/);
  assert.match(cfg.warnings.join('\n'), /SMTP_HOST/);
});

test('exposeDevOtp can never be enabled in production; docs are opt-in', () => {
  const cfg = config({ ...strong, EXPOSE_DEV_OTP: 'true', ENABLE_API_DOCS: 'true' });
  assert.equal(cfg.exposeDevOtp, false);
  assert.equal(cfg.enableApiDocs, true);
});

test('development defaults are unchanged', () => {
  const cfg = config({ NODE_ENV: 'development' });
  assert.equal(cfg.isProduction, false);
  assert.equal(cfg.trustProxy, false);
  assert.equal(cfg.exposeDevOtp, true);
  assert.equal(cfg.enableApiDocs, true);
  assert.equal(cfg.rateLimit.enabled, true);
  assert.equal(cfg.storage.driver, 'local');
  assert.equal(config({ RATE_LIMIT_ENABLED: 'false' }).rateLimit.enabled, false);
  assert.equal(config({ SMTP_PORT: '465' }).mail.secure, true);
});

test('proxy trust must be disabled or configured with an explicit hop count', () => {
  assert.equal(config({ TRUST_PROXY: 'false' }).trustProxy, false);
  assert.equal(config({ TRUST_PROXY: '1' }).trustProxy, 1);
  assert.equal(config({ TRUST_PROXY: '2' }).trustProxy, 2);
  assert.throws(() => config({ TRUST_PROXY: 'true' }), /TRUST_PROXY must be false or a non-negative integer/);
});

test('production warns when no SMS provider is configured, and reads the provider settings', () => {
  assert.match(validateProductionEnv({ ...strong, SMS_PROVIDER: '' }).warnings.join('\n'), /SMS_PROVIDER/);
  const cfg = config({ ...strong, MSG91_AUTH_KEY: 'k', MSG91_OTP_TEMPLATE_ID: 't', SMS_DEFAULT_COUNTRY_CODE: '+44' });
  assert.equal(cfg.sms.provider, 'msg91');
  assert.equal(cfg.sms.msg91AuthKey, 'k');
  assert.equal(cfg.sms.defaultCountryCode, '44');
});
