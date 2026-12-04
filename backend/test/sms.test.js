import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSmsSender, maskPhone, phoneKey, toE164 } from '../src/lib/sms.js';

test('numbers are normalised to E.164 with the default country code', () => {
  assert.equal(toE164('98765 43210'), '+919876543210');
  assert.equal(toE164('098765-43210'), '+919876543210');
  assert.equal(toE164('+44 7700 900123'), '+447700900123');
  assert.equal(toE164('9876543210', '44'), '+449876543210');
  assert.equal(toE164('12345'), null);
  assert.equal(toE164('abc'), null);
});

test('the phone key is the last 10 digits', () => {
  assert.equal(phoneKey('+91 98765 43210'), '9876543210');
  assert.equal(phoneKey('098765-43210'), '9876543210');
});

test('a masked number never shows more than the last 4 digits', () => {
  assert.equal(maskPhone('+919876543210'), '+••••••••3210');
  assert.ok(!maskPhone('9876543210').includes('98765'));
});

test('an injected transport receives the number in E.164 and a text containing the code', async () => {
  const sent = [];
  const sms = createSmsSender({ transport: async (m) => sent.push(m), product: 'tay.co.in' });
  assert.equal(sms.configured, true);
  await sms.sendOtp('98765 43210', { code: '123456', purpose: 'RESET_PASSWORD', minutes: 10 });
  assert.equal(sent[0].to, '+919876543210');
  assert.match(sent[0].text, /123456 is your tay\.co\.in password reset code/);
});

test('without a provider the sender is not configured and refuses to send', async () => {
  const sms = createSmsSender({ sms: {} });
  assert.equal(sms.configured, false);
  await assert.rejects(() => sms.sendOtp('9876543210', { code: '1' }), { code: 'SMS_NOT_CONFIGURED' });
  assert.equal(createSmsSender({ sms: { provider: 'twilio', twilioAccountSid: 'x' } }).configured, false);
  assert.equal(createSmsSender({ sms: { provider: 'msg91', msg91AuthKey: 'k', msg91TemplateId: 't' } }).configured, true);
});
