import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

export const PRODUCT_NAME = 'tay.co.in';
/** Display name shown in the app header/sidebar (the domain stays in PRODUCT_NAME for emails and links). */
export const BRAND_NAME = 'TAY';

/** Placeholder secrets that must never reach production. */
const DEFAULT_JWT_SECRETS = new Set(['development-only-secret-replace-me', 'replace-with-at-least-32-random-bytes', 'change-me', 'secret']);
const ZERO_KEY = Buffer.alloc(32).toString('base64');
const MYSQL_REQUIRED = ['MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_USER', 'MYSQL_PASSWORD'];

const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return !['false', '0', 'no', 'off'].includes(String(value).trim().toLowerCase());
};
const int = (value, fallback) => {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const list = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const isLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url);
const noProxyTrust = new Set(['false', 'no', 'off']);

function parseTrustProxy(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw || noProxyTrust.has(raw)) return false;
  if (/^(0|[1-9]\d*)$/.test(raw) && Number.isSafeInteger(Number(raw))) return Number(raw);
  throw new Error('TRUST_PROXY must be false or a non-negative integer hop count');
}

/**
 * Production safety checks. Returns { errors, warnings }; config() throws on errors when NODE_ENV=production.
 * Exported so it can be unit-tested without touching process.env.
 */
export function validateProductionEnv(env) {
  const errors = [];
  const warnings = [];
  const jwt = env.JWT_SECRET ?? '';
  if (!jwt) errors.push('JWT_SECRET is not set');
  else if (DEFAULT_JWT_SECRETS.has(jwt)) errors.push('JWT_SECRET still has the example/default value');
  else if (jwt.length < 32) errors.push('JWT_SECRET must be at least 32 characters');

  const key = env.FIELD_ENCRYPTION_KEY_BASE64 ?? '';
  if (!key) errors.push('FIELD_ENCRYPTION_KEY_BASE64 is not set');
  else if (key === ZERO_KEY || /^A+=*$/.test(key)) errors.push('FIELD_ENCRYPTION_KEY_BASE64 is the all-zero development key');
  else if (Buffer.from(key, 'base64').length !== 32) errors.push('FIELD_ENCRYPTION_KEY_BASE64 must decode to exactly 32 bytes');

  const missingMysql = MYSQL_REQUIRED.filter((k) => !env[k]);
  if (missingMysql.length) errors.push(`MySQL settings missing: ${missingMysql.join(', ')}`);

  if (!String(env.TRUST_PROXY ?? '').trim()) errors.push('TRUST_PROXY must be set explicitly in production');
  else {
    try {
      parseTrustProxy(env.TRUST_PROXY);
    } catch (error) {
      errors.push(error.message);
    }
  }

  const cors = list(env.CORS_ORIGINS);
  if (!cors.length) errors.push('CORS_ORIGINS is empty (set it to the web app origin, e.g. https://tay.co.in)');
  else if (cors.some(isLocal)) warnings.push(`CORS_ORIGINS includes a localhost origin: ${cors.filter(isLocal).join(', ')}`);

  if ((env.STORAGE_DRIVER ?? 'local').trim().toLowerCase() === 's3') {
    if (!env.S3_BUCKET) errors.push('STORAGE_DRIVER=s3 needs S3_BUCKET');
    if (!env.AWS_REGION && !env.AWS_DEFAULT_REGION) errors.push('STORAGE_DRIVER=s3 needs AWS_REGION');
  }

  for (const name of ['API_PUBLIC_URL', 'APP_URL']) {
    if (!env[name]) warnings.push(`${name} is not set`);
    else if (!/^https:\/\//i.test(env[name])) warnings.push(`${name} should be an https:// URL (got ${env[name]})`);
  }
  if (!env.SMTP_HOST) warnings.push('SMTP_HOST is not set: sign-up, OTP and password-reset emails cannot be sent (those endpoints return 503)');
  if (!env.SMS_PROVIDER) warnings.push('SMS_PROVIDER is not set: phone-only sign-up and password reset by phone cannot send codes (those requests return 503)');
  return { errors, warnings };
}

export function config(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  let warnings = [];
  if (isProduction) {
    const checked = validateProductionEnv(env);
    if (checked.errors.length) {
      throw new Error(`Refusing to start in production. Fix these environment variables:\n  - ${checked.errors.join('\n  - ')}`);
    }
    warnings = checked.warnings;
  }
  const port = Number(env.PORT || 3000);
  const corsOrigins = list(env.CORS_ORIGINS || 'http://localhost:5173');
  const smtpPort = int(env.SMTP_PORT, 587);
  const mysqlSsl = (env.MYSQL_SSL ?? '').trim().toLowerCase();
  return {
    env: env.NODE_ENV || 'development',
    isProduction,
    warnings,
    port,
    host: env.HOST || '0.0.0.0',
    // Forwarded client IPs are untrusted unless the exact number of proxy hops is configured.
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    logLevel: (env.LOG_LEVEL || 'info').trim().toLowerCase(),
    mysql: {
      host: env.MYSQL_HOST || 'localhost',
      port: Number(env.MYSQL_PORT || 3306),
      database: env.MYSQL_DATABASE || 'ai_task_manager',
      user: env.MYSQL_USER || 'task_manager',
      password: env.MYSQL_PASSWORD || 'change-me',
      connectionLimit: int(env.MYSQL_POOL_SIZE, 20) || 20,
      // MYSQL_SSL=rds uses mysql2's bundled Amazon RDS CA certificates; =true verifies against MYSQL_SSL_CA or the system CAs.
      ...(mysqlSsl === 'rds' ? { ssl: 'Amazon RDS' } : bool(mysqlSsl, false) ? { ssl: { rejectUnauthorized: true, ...(env.MYSQL_SSL_CA ? { ca: fs.readFileSync(env.MYSQL_SSL_CA, 'utf8') } : {}) } } : {}),
    },
    // Optional: without Redis the API still runs; background jobs (reminders, escalation) need the worker + Redis.
    redisUrl: env.REDIS_URL || '',
    jwtSecret: env.JWT_SECRET || 'development-only-secret-replace-me',
    jwtAccessTtl: env.JWT_ACCESS_TTL || '15m',
    refreshTtlDays: Number.parseInt(env.JWT_REFRESH_TTL || '30', 10) || 30,
    encryptionKey: env.FIELD_ENCRYPTION_KEY_BASE64 || ZERO_KEY,
    defaultTimezone: env.DEFAULT_TIMEZONE || 'UTC',
    corsOrigins,
    publicUrl: (env.API_PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''),
    // The web app (links and the logo in emails).
    appUrl: (env.APP_URL || (isProduction ? 'https://tay.co.in' : corsOrigins[0] || 'http://localhost:5173')).replace(/\/$/, ''),
    storageDir: path.resolve(env.STORAGE_DIR || 'storage'),
    // Optional: serve the built web app (web/dist) from this same server/port, so web + API share one origin.
    webDir: env.SERVE_WEB_DIR ? path.resolve(env.SERVE_WEB_DIR) : '',
    maxUploadBytes: Number(env.MAX_UPLOAD_MB || 20) * 1024 * 1024,
    storage: {
      driver: (env.STORAGE_DRIVER || 'local').trim().toLowerCase() === 's3' ? 's3' : 'local',
      dir: path.resolve(env.STORAGE_DIR || 'storage'),
      s3: { bucket: env.S3_BUCKET || '', prefix: env.S3_PREFIX ?? 'uploads/', region: env.AWS_REGION || env.AWS_DEFAULT_REGION || '' },
      urlTtlSeconds: int(env.FILE_URL_TTL_SECONDS, 3600) || 3600,
    },
    // In development the OTP is logged and echoed in the API response as `devCode`; never in production.
    exposeDevOtp: !isProduction && env.EXPOSE_DEV_OTP !== 'false',
    // Swagger UI at /docs: always outside production, opt-in (ENABLE_API_DOCS=true) in production.
    enableApiDocs: !isProduction || bool(env.ENABLE_API_DOCS, false),
    mail: {
      host: (env.SMTP_HOST || '').trim(),
      port: smtpPort,
      // 465 = implicit TLS; anything else (587) upgrades with STARTTLS, which is required.
      secure: env.SMTP_SECURE !== undefined && env.SMTP_SECURE !== '' ? bool(env.SMTP_SECURE, false) : smtpPort === 465,
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.MAIL_FROM || `${PRODUCT_NAME} <no-reply@tay.co.in>`,
      replyTo: env.MAIL_REPLY_TO || '',
    },
    // Sign-up is instant by default: the account is active and signed in straight away, with no code to enter.
    // REQUIRE_SIGNUP_VERIFICATION=true brings back the 6-digit code (SMS, or email when no SMS provider is set up).
    requireSignupVerification: bool(env.REQUIRE_SIGNUP_VERIFICATION, false),
    // Verification codes by SMS (phone-only sign-up, password reset by phone). Leave SMS_PROVIDER empty in development:
    // codes are returned as devCode. See lib/sms.js for the providers.
    sms: {
      provider: (env.SMS_PROVIDER || '').trim().toLowerCase(),
      defaultCountryCode: (env.SMS_DEFAULT_COUNTRY_CODE || '91').replace(/\D/g, '') || '91',
      twilioAccountSid: env.TWILIO_ACCOUNT_SID || '',
      twilioAuthToken: env.TWILIO_AUTH_TOKEN || '',
      twilioFrom: env.TWILIO_FROM || '',
      twilioMessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID || '',
      msg91AuthKey: env.MSG91_AUTH_KEY || '',
      msg91TemplateId: env.MSG91_OTP_TEMPLATE_ID || '',
    },
    rateLimit: {
      enabled: bool(env.RATE_LIMIT_ENABLED, true),
      windowMs: int(env.RATE_LIMIT_WINDOW_MS, 60_000) || 60_000,
      global: int(env.RATE_LIMIT_GLOBAL_MAX, 300),
      login: int(env.RATE_LIMIT_LOGIN_MAX, 10),
      sensitive: int(env.RATE_LIMIT_SENSITIVE_MAX, 5),
      otpVerify: int(env.RATE_LIMIT_OTP_VERIFY_MAX, 10),
    },
    // AI task understanding. AI_PROVIDER=gemini + GEMINI_API_KEY enables Google Gemini; anything else
    // (or a missing key) uses the built-in heuristic extractor. The key is only ever read from the environment.
    ai: {
      provider: (env.AI_PROVIDER || 'heuristic').trim().toLowerCase(),
      geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
      geminiModel: (env.GEMINI_MODEL || '').trim() || 'gemini-3.6-flash',
      geminiTimeoutMs: Number(env.GEMINI_TIMEOUT_MS) > 0 ? Number(env.GEMINI_TIMEOUT_MS) : 25000,
      // Gemini 3.x thinking level: MINIMAL | LOW | MEDIUM | HIGH. LOW = fast structured extraction. Empty = model default.
      geminiThinkingLevel: (env.GEMINI_THINKING_LEVEL ?? 'LOW').trim(),
    },
    // Server-side speech-to-text (POST /ai/transcribe). STT_PROVIDER=none (default) keeps the endpoint on its legacy
    // behaviour (echo of a client transcript); STT_PROVIDER=gemini sends the audio to Google's dedicated transcription model
    // using GEMINI_API_KEY (read from the environment only). The numeric limits are safeguards, not Google quotas.
    stt: {
      provider: (env.STT_PROVIDER || 'none').trim().toLowerCase(),
      sarvamApiKey: (env.SARVAM_API_KEY || '').trim(),
      sarvamModel: (env.SARVAM_STT_MODEL || '').trim() || 'saaras:v4',
      geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
      model: (env.STT_GEMINI_MODEL || '').trim() || 'gemini-3.5-transcribe',
      // Interactions API revision header; empty omits it.
      apiRevision: env.STT_API_REVISION === undefined ? '2026-05-20' : env.STT_API_REVISION.trim(),
      timeoutMs: Number(env.STT_TIMEOUT_MS) > 0 ? Number(env.STT_TIMEOUT_MS) : 30000,
      maxDurationSeconds: int(env.STT_MAX_DURATION_SECONDS, 120) || 120,
      maxUploadBytes: (int(env.STT_MAX_UPLOAD_MB, 10) || 10) * 1024 * 1024,
      ratePerMinute: int(env.STT_RATE_PER_MINUTE, 6),
      maxConcurrent: int(env.STT_MAX_CONCURRENT, 4) || 4,
      // Monthly usage caps (0 = unlimited). Per user and across the whole deployment (the spending cap).
      monthlyRequestsPerUser: int(env.STT_MONTHLY_REQUESTS_PER_USER, 300),
      monthlySecondsPerUser: int(env.STT_MONTHLY_SECONDS_PER_USER, 7200),
      monthlyRequestsGlobal: int(env.STT_MONTHLY_REQUESTS_GLOBAL, 30000),
      monthlySecondsGlobal: int(env.STT_MONTHLY_SECONDS_GLOBAL, 360000),
    },
  };
}
