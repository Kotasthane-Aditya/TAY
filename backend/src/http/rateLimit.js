// Rate limiting (@fastify/rate-limit, in-memory per process). A global per-IP default plus strict limits on the
// auth endpoints that send email or check secrets. 429s use the contract envelope (code RATE_LIMITED).
// RATE_LIMIT_ENABLED=false turns everything off (tests, load tests). Behind Nginx/ALB the client IP comes from
// X-Forwarded-For (Fastify trustProxy).
import rateLimit from '@fastify/rate-limit';
import { ApiError } from './errors.js';

export const RATE_LIMIT_MESSAGE = 'Too many attempts. Please wait a minute and try again.';

export async function registerRateLimit(app, config) {
  const rl = config.rateLimit ?? {};
  if (rl.enabled === false) return;
  await app.register(rateLimit, {
    global: rl.global > 0,
    max: rl.global > 0 ? rl.global : 1000,
    timeWindow: rl.windowMs ?? 60_000,
    keyGenerator: (req) => req.ip,
    errorResponseBuilder: () => {
      const err = new ApiError(429, 'RATE_LIMITED', RATE_LIMIT_MESSAGE);
      err.statusCode = 429;
      return err;
    },
  });
}

/** Per-route options to spread into route definitions: app.post(url, limits.login, handler). */
export function routeLimits(config) {
  const rl = config.rateLimit ?? {};
  if (rl.enabled === false) return { login: {}, sensitive: {}, otpVerify: {} };
  const timeWindow = rl.windowMs ?? 60_000;
  const byIp = (max) => ({ config: { rateLimit: { max, timeWindow, keyGenerator: (req) => req.ip } } });
  return {
    // Keyed by IP + email/phone, so one office NAT doesn't lock everyone out; runs after body parsing.
    login: {
      config: {
        rateLimit: {
          max: rl.login ?? 10,
          timeWindow,
          hook: 'preHandler',
          keyGenerator: (req) => `${req.ip}|${String(req.body?.identifier ?? req.body?.email ?? req.body?.phone ?? '').trim().toLowerCase().slice(0, 254)}`,
        },
      },
    },
    // Endpoints that send email / create accounts: register, password forgot, OTP resend, join POST.
    sensitive: byIp(rl.sensitive ?? 5),
    otpVerify: byIp(rl.otpVerify ?? 10),
  };
}
