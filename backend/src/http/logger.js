// Fastify/pino logger options: JSON lines at LOG_LEVEL, secrets redacted, join-link tokens and file signatures
// stripped from logged URLs.
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.passwordHash',
  '*.password_hash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.resetToken',
  '*.devCode',
  '*.otp',
  '*.pass',
  '*.secret',
  '*.apiKey',
  'body.password',
  'body.newPassword',
  'body.refreshToken',
  'body.resetToken',
  'body.code',
  'req.body.password',
  'req.body.code',
];

/** /join/<token> → /join/[REDACTED]; signed file URLs lose their signature. */
export function sanitizeUrl(url = '') {
  return String(url)
    .replace(/\/join\/[^/?#]+/g, '/join/[REDACTED]')
    .replace(/([?&](sig|token|exp)=)[^&#]*/g, '$1[REDACTED]');
}

export function loggerOptions(config) {
  return {
    level: config.logLevel || 'info',
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers: {
      req(req) {
        return {
          method: req.method,
          url: sanitizeUrl(req.url),
          host: req.host,
          remoteAddress: req.ip,
          remotePort: req.socket?.remotePort,
        };
      },
    },
  };
}
