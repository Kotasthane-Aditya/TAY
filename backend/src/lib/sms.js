// Outgoing SMS for verification codes (phone-only sign-up, password reset by phone). Mirrors lib/mailer.js:
//   provider configured  → the text message is sent; failures throw (callers turn them into 503).
//   not configured (dev) → nothing is sent; the caller logs the code / returns devCode as for email.
//   not configured (prod)→ `configured` is false; OTP endpoints that need SMS answer 503 SERVICE_UNAVAILABLE.
// Providers (SMS_PROVIDER): "twilio" (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID)
// and "msg91" (MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID; India, DLT-registered template). Tests inject `transport`.

/** Digits-only form of a phone number as typed. */
export const phoneDigits = (raw) => String(raw ?? '').replace(/\D/g, '');

/** Last 10 digits: "+91 98765 43210", "098765 43210" and "9876543210" are the same number. */
export const phoneKey = (raw) => phoneDigits(raw).slice(-10);

/**
 * E.164 for sending. A leading "+" is trusted as typed; 10 digits (or 0 + 10) get the default country code.
 * Returns null when the number cannot be a phone number.
 */
export function toE164(raw, defaultCountryCode = '91') {
  const value = String(raw ?? '').trim();
  const digits = phoneDigits(value);
  if (digits.length < 7 || digits.length > 15) return null;
  if (value.startsWith('+')) return `+${digits}`;
  if (digits.length === 10) return `+${defaultCountryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+${defaultCountryCode}${digits.slice(1)}`;
  return `+${digits}`;
}

/** "+91 ••••••3210": enough for the person to recognise their number, never the whole of it. */
export const maskPhone = (raw) => {
  const digits = phoneDigits(raw);
  return `${String(raw).trim().startsWith('+') ? '+' : ''}${'•'.repeat(Math.max(digits.length - 4, 3))}${digits.slice(-4)}`;
};

const SMS_TEXT = {
  VERIFY_EMAIL: (code, product, minutes) => `${code} is your ${product} verification code. It expires in ${minutes} minutes. Do not share it with anyone.`,
  RESET_PASSWORD: (code, product, minutes) => `${code} is your ${product} password reset code. It expires in ${minutes} minutes. Do not share it with anyone.`,
};

const PROVIDERS = {
  async twilio({ sms, to, text }) {
    const body = new URLSearchParams({ To: to, Body: text });
    if (sms.twilioMessagingServiceSid) body.set('MessagingServiceSid', sms.twilioMessagingServiceSid);
    else body.set('From', sms.twilioFrom);
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sms.twilioAccountSid)}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${sms.twilioAccountSid}:${sms.twilioAuthToken}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw Object.assign(new Error(`Twilio responded ${res.status}`), { code: 'SMS_SEND_FAILED', responseCode: res.status });
  },
  async msg91({ sms, to, code }) {
    // MSG91 "Send OTP": the DLT template owns the wording; we only supply the number and the code.
    const url = new URL('https://control.msg91.com/api/v5/otp');
    url.searchParams.set('template_id', sms.msg91TemplateId);
    url.searchParams.set('mobile', to.replace(/^\+/, ''));
    url.searchParams.set('otp', code);
    const res = await fetch(url, { method: 'POST', headers: { authkey: sms.msg91AuthKey, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10_000) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.type === 'error') throw Object.assign(new Error(`MSG91 responded ${res.status} ${json.message ?? ''}`.trim()), { code: 'SMS_SEND_FAILED', responseCode: res.status });
  },
};

/**
 * @param {object} opts
 * @param {object} opts.sms        config().sms
 * @param {string} [opts.product]  product name used in the message text
 * @param {object} [opts.logger]   pino-style logger
 * @param {(m: {to: string, text: string, code: string}) => Promise<void>} [opts.transport] tests inject a fake
 */
export function createSmsSender({ sms = {}, product = 'tay.co.in', logger, transport } = {}) {
  const provider = transport ? 'custom' : sms.provider || '';
  const configured = !!transport || (provider === 'twilio' && !!(sms.twilioAccountSid && sms.twilioAuthToken && (sms.twilioFrom || sms.twilioMessagingServiceSid))) ||
    (provider === 'msg91' && !!(sms.msg91AuthKey && sms.msg91TemplateId));

  /** Sends a verification code. Throws when delivery fails (or when not configured). */
  async function sendOtp(phone, { code, purpose = 'VERIFY_EMAIL', minutes = 10 }) {
    if (!configured) throw Object.assign(new Error('SMS delivery is not configured'), { code: 'SMS_NOT_CONFIGURED' });
    const to = toE164(phone, sms.defaultCountryCode || '91');
    if (!to) throw Object.assign(new Error('Not a valid phone number'), { code: 'SMS_BAD_NUMBER' });
    const text = (SMS_TEXT[purpose] ?? SMS_TEXT.VERIFY_EMAIL)(code, product, minutes);
    if (transport) await transport({ to, text, code });
    else await PROVIDERS[provider]({ sms, to, text, code });
    logger?.info({ to: maskPhone(to), provider }, 'verification SMS sent');
  }

  return { configured, provider, sendOtp };
}
