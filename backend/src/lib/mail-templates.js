// Branded transactional email templates (HTML + plain text). Pure functions: no I/O.
// Every template returns { subject, html, text }. All interpolated values are HTML-escaped.
import { PRODUCT_NAME } from '../config.js';

const BRAND = '#4f46e5';
const INK = '#111827';
const MUTED = '#4b5563';

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

/** Shared accessible layout: single column, role="presentation" tables, real text (not images), 4.5:1+ contrast. */
function layout({ appUrl, preheader, heading, paragraphs = [], code, button, footnote }) {
  const p = (html) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${INK};">${html}</p>`;
  const codeBlock = code
    ? `<p style="margin:8px 0 24px;font-size:32px;line-height:40px;font-weight:700;letter-spacing:8px;color:${INK};font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;" aria-label="Your code is ${escapeHtml(code.split('').join(' '))}">${escapeHtml(code)}</p>`
    : '';
  const buttonBlock = button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:${BRAND};">
        <a href="${escapeHtml(button.href)}" style="display:inline-block;padding:12px 24px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(button.label)}</a>
      </td></tr></table>
      <p style="margin:0 0 16px;font-size:14px;line-height:20px;color:${MUTED};">Or copy this link into your browser:<br><a href="${escapeHtml(button.href)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(button.href)}</a></p>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader || heading)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border-radius:12px;border-top:4px solid ${BRAND};">
    <tr><td style="padding:28px 32px 8px;">
      <a href="${escapeHtml(appUrl)}" style="text-decoration:none;"><img src="${escapeHtml(appUrl)}/brand/tay-logo-light.png" width="120" alt="${PRODUCT_NAME}" style="display:block;border:0;height:auto;max-width:120px;"></a>
    </td></tr>
    <tr><td style="padding:16px 32px 8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <h1 style="margin:0 0 16px;font-size:22px;line-height:30px;color:${INK};">${escapeHtml(heading)}</h1>
      ${paragraphs.map(p).join('\n      ')}
      ${codeBlock}
      ${buttonBlock}
      ${footnote ? `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:${MUTED};">${footnote}</p>` : ''}
    </td></tr>
    <tr><td style="padding:16px 32px 28px;border-top:1px solid #e5e7eb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <p style="margin:0;font-size:13px;line-height:20px;color:${MUTED};">Sent by <a href="${escapeHtml(appUrl)}" style="color:${BRAND};text-decoration:none;font-weight:600;">${PRODUCT_NAME}</a>. This is an automated message; replies are not monitored.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

const textFooter = (appUrl) => `\n\n--\n${PRODUCT_NAME} · ${appUrl}\nThis is an automated message; replies are not monitored.`;

/** Email verification or password-reset code. purpose: VERIFY_EMAIL | RESET_PASSWORD | LOGIN */
export function otpEmail({ appUrl, name, code, purpose, minutes = 10 }) {
  const reset = purpose === 'RESET_PASSWORD';
  const subject = reset ? `${code} is your ${PRODUCT_NAME} password reset code` : `${code} is your ${PRODUCT_NAME} verification code`;
  const heading = reset ? 'Reset your password' : 'Verify your email';
  const intro = reset
    ? 'We received a request to reset the password for your account. Enter this code to choose a new password:'
    : `Welcome to ${PRODUCT_NAME}! Enter this code to verify your email address and finish creating your account:`;
  const ignore = reset
    ? "If you didn't ask to reset your password, you can ignore this email; your password stays the same."
    : "If you didn't sign up, you can ignore this email.";
  return {
    subject,
    html: layout({
      appUrl,
      preheader: `Your code is ${code}. It expires in ${minutes} minutes.`,
      heading,
      paragraphs: [`Hi ${escapeHtml(firstName(name))},`, escapeHtml(intro)],
      code,
      footnote: `The code expires in ${minutes} minutes. Never share it with anyone. ${escapeHtml(ignore)}`,
    }),
    text: `Hi ${firstName(name)},\n\n${intro}\n\n    ${code}\n\nThe code expires in ${minutes} minutes. Never share it with anyone.\n${ignore}${textFooter(appUrl)}`,
  };
}

/** To someone who asked to join a company and is waiting for an admin. */
export function joinPendingEmail({ appUrl, name, organizationName }) {
  const org = organizationName || 'the organisation';
  const body = `Your request to join ${org} on ${PRODUCT_NAME} has been received. An administrator will review it, and we'll email you as soon as they decide.`;
  return {
    subject: `Your request to join ${org} is waiting for approval`,
    html: layout({
      appUrl,
      heading: 'Request received',
      paragraphs: [`Hi ${escapeHtml(firstName(name))},`, escapeHtml(body), 'You can sign in once your request is approved.'],
    }),
    text: `Hi ${firstName(name)},\n\n${body}\n\nYou can sign in once your request is approved.${textFooter(appUrl)}`,
  };
}

export function joinApprovedEmail({ appUrl, name, organizationName, note }) {
  const org = organizationName || 'the organisation';
  const loginUrl = `${appUrl}/login`;
  return {
    subject: `Welcome to ${org}: your request was approved`,
    html: layout({
      appUrl,
      heading: `You're in! Welcome to ${org}`,
      paragraphs: [
        `Hi ${escapeHtml(firstName(name))},`,
        `Your request to join <strong>${escapeHtml(org)}</strong> was approved. You can now sign in and start working on your tasks.`,
        ...(note ? [`Note from your administrator: “${escapeHtml(note)}”`] : []),
      ],
      button: { href: loginUrl, label: 'Sign in' },
    }),
    text: `Hi ${firstName(name)},\n\nYour request to join ${org} was approved. You can now sign in: ${loginUrl}${note ? `\n\nNote from your administrator: "${note}"` : ''}${textFooter(appUrl)}`,
  };
}

export function joinDeclinedEmail({ appUrl, name, organizationName, note }) {
  const org = organizationName || 'the organisation';
  return {
    subject: `Your request to join ${org} was declined`,
    html: layout({
      appUrl,
      heading: 'Join request declined',
      paragraphs: [
        `Hi ${escapeHtml(firstName(name))},`,
        `Your request to join <strong>${escapeHtml(org)}</strong> was declined by an administrator.`,
        ...(note ? [`Reason: “${escapeHtml(note)}”`] : []),
        'If you think this is a mistake, please contact your administrator.',
      ],
    }),
    text: `Hi ${firstName(name)},\n\nYour request to join ${org} was declined by an administrator.${note ? `\nReason: "${note}"` : ''}\n\nIf you think this is a mistake, please contact your administrator.${textFooter(appUrl)}`,
  };
}

/**
 * To an employee an admin added. Admins never set passwords in production, so the employee sets one through
 * "Forgot password" with this email. `temporaryPassword` is only passed outside production (demo password).
 */
export function welcomeEmployeeEmail({ appUrl, name, email, organizationName, invitedBy, temporaryPassword }) {
  const org = organizationName || 'your organisation';
  const setUrl = `${appUrl}/forgot-password`;
  const who = invitedBy ? `${invitedBy} added you` : 'You have been added';
  const steps = temporaryPassword
    ? [`Sign in with <strong>${escapeHtml(email)}</strong> and the temporary password <strong>${escapeHtml(temporaryPassword)}</strong>, then change it from your profile.`]
    : [
        `To get started, set your password: open <a href="${escapeHtml(setUrl)}" style="color:${BRAND};">${escapeHtml(setUrl)}</a>, enter <strong>${escapeHtml(email)}</strong>, and use the code we email you to choose a password.`,
        'After that, sign in with your email and new password.',
      ];
  const textSteps = temporaryPassword
    ? `Sign in with ${email} and the temporary password ${temporaryPassword}, then change it from your profile.`
    : `To get started, set your password:\n  1. Open ${setUrl}\n  2. Enter ${email}\n  3. Use the code we email you to choose a password.\nAfter that, sign in with your email and new password.`;
  return {
    subject: `You've been added to ${org} on ${PRODUCT_NAME}`,
    html: layout({
      appUrl,
      heading: `Welcome to ${org}`,
      paragraphs: [`Hi ${escapeHtml(firstName(name))},`, `${escapeHtml(who)} to <strong>${escapeHtml(org)}</strong> on ${PRODUCT_NAME}, where your team plans and tracks its tasks.`, ...steps],
      button: temporaryPassword ? { href: `${appUrl}/login`, label: 'Sign in' } : { href: setUrl, label: 'Set your password' },
    }),
    text: `Hi ${firstName(name)},\n\n${who} to ${org} on ${PRODUCT_NAME}, where your team plans and tracks its tasks.\n\n${textSteps}${textFooter(appUrl)}`,
  };
}

export const TEMPLATES = {
  otp: otpEmail,
  joinPending: joinPendingEmail,
  joinApproved: joinApprovedEmail,
  joinDeclined: joinDeclinedEmail,
  welcomeEmployee: welcomeEmployeeEmail,
};
