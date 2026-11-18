// Outgoing email over SMTP (works with Amazon SES SMTP: port 587 + STARTTLS, SMTP credentials from the SES console).
//   SMTP configured      → emails are sent. OTPs are awaited (callers turn failures into 503); notifications are
//                          fire-and-forget with errors logged.
//   not configured (dev) → nothing is sent; the caller logs the OTP / returns devCode as before.
//   not configured (prod)→ `configured` is false; OTP endpoints answer 503 SERVICE_UNAVAILABLE.
import nodemailer from 'nodemailer';
import { TEMPLATES } from './mail-templates.js';

const maskAddress = (email) => {
  const [n = '', d = ''] = String(email).split('@');
  return `${n.slice(0, 2)}***@${d}`;
};

/**
 * @param {object} opts
 * @param {object} opts.mail     config().mail
 * @param {string} opts.appUrl   web app URL (links, logo)
 * @param {object} [opts.logger] pino-style logger
 * @param {object} [opts.transport] nodemailer-compatible transport ({ sendMail }) — tests inject a fake
 */
export function createMailer({ mail = {}, appUrl = 'http://localhost:5173', logger, transport } = {}) {
  const configured = !!(transport || mail.host);
  let tx = transport ?? null;
  const getTransport = () => {
    if (!tx) {
      tx = nodemailer.createTransport({
        host: mail.host,
        port: mail.port ?? 587,
        secure: !!mail.secure,
        // Never send credentials or codes over plain text: require STARTTLS on 587.
        requireTLS: !mail.secure,
        auth: mail.user ? { user: mail.user, pass: mail.pass } : undefined,
        pool: true,
        maxConnections: 3,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    return tx;
  };

  function render(template, data) {
    const fn = TEMPLATES[template];
    if (!fn) throw new Error(`Unknown email template: ${template}`);
    return fn({ appUrl, ...data });
  }

  /** Sends one rendered template. Throws when delivery fails (or when not configured). */
  async function send(template, to, data = {}) {
    if (!configured) throw Object.assign(new Error('Email delivery is not configured'), { code: 'MAIL_NOT_CONFIGURED' });
    const message = render(template, data);
    const info = await getTransport().sendMail({
      from: mail.from,
      to,
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    logger?.info?.({ template, to: maskAddress(to), messageId: info?.messageId }, 'email sent');
    return info;
  }

  /** Fire-and-forget notification: never throws, never blocks the request. */
  function notify(template, to, data = {}) {
    if (!to) return Promise.resolve(null);
    if (!configured) {
      logger?.debug?.({ template, to: maskAddress(to) }, 'email skipped: SMTP not configured');
      return Promise.resolve(null);
    }
    return send(template, to, data).catch((err) => {
      logger?.error?.({ err: { message: err?.message, code: err?.code, responseCode: err?.responseCode }, template, to: maskAddress(to) }, 'email delivery failed');
      return null;
    });
  }

  return {
    configured,
    render,
    send,
    notify,
    /** For graceful shutdown. */
    close: () => tx?.close?.(),
  };
}
