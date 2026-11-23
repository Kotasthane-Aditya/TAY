import test from 'node:test'
import assert from 'node:assert/strict'
import { decideVoiceMode, extractionLanguage, type PlanConfig } from './plan.ts'

const cfg = (enabled: boolean, status: string, required = true): PlanConfig => ({ enabled, consent: { required, status } })

test('server mode: enabled + granted + capable language + online', () => {
  for (const language of ['auto', 'en-IN', 'hi-IN', 'mr-IN', 'en-US']) {
    assert.deepEqual(decideVoiceMode({ language, config: cfg(true, 'granted'), online: true }), { mode: 'server' }, language)
  }
})

test('consent not required => server even when status is not_granted', () => {
  assert.deepEqual(decideVoiceMode({ language: 'mr-IN', config: cfg(true, 'not_granted', false), online: true }), { mode: 'server' })
})

test('consent-needed for not_granted and withdrawn (any server-capable language incl. auto)', () => {
  for (const status of ['not_granted', 'withdrawn']) {
    for (const language of ['auto', 'en-IN', 'mr-IN']) {
      assert.deepEqual(decideVoiceMode({ language, config: cfg(true, status), online: true }), { mode: 'consent-needed' }, `${status}/${language}`)
    }
  }
})

test('Not now => on-device, or blocked for auto', () => {
  assert.deepEqual(decideVoiceMode({ language: 'hi-IN', config: cfg(true, 'not_granted'), online: true, consentDeclined: true }), { mode: 'on-device', reason: 'consent-declined' })
  assert.deepEqual(decideVoiceMode({ language: 'auto', config: cfg(true, 'withdrawn'), online: true, consentDeclined: true }), { mode: 'blocked-auto-on-device', reason: 'consent-declined' })
  // Declining is irrelevant once consent is granted.
  assert.deepEqual(decideVoiceMode({ language: 'hi-IN', config: cfg(true, 'granted'), online: true, consentDeclined: true }), { mode: 'server' })
})

test('offline: explicit => on-device, auto => blocked, regardless of consent', () => {
  for (const status of ['granted', 'not_granted']) {
    assert.deepEqual(decideVoiceMode({ language: 'mr-IN', config: cfg(true, status), online: false }), { mode: 'on-device', reason: 'offline' })
    assert.deepEqual(decideVoiceMode({ language: 'auto', config: cfg(true, status), online: false }), { mode: 'blocked-auto-on-device', reason: 'offline' })
  }
  assert.deepEqual(decideVoiceMode({ language: 'auto', config: null, online: false }), { mode: 'blocked-auto-on-device', reason: 'offline' })
})

test('config failed / missing', () => {
  for (const config of [null, undefined]) {
    assert.deepEqual(decideVoiceMode({ language: 'en-IN', config, online: true }), { mode: 'on-device', reason: 'config-unavailable' })
    assert.deepEqual(decideVoiceMode({ language: 'auto', config, online: true }), { mode: 'blocked-auto-on-device', reason: 'config-unavailable' })
  }
})

test('server disabled', () => {
  assert.deepEqual(decideVoiceMode({ language: 'mr-IN', config: cfg(false, 'granted'), online: true }), { mode: 'on-device', reason: 'server-disabled' })
  assert.deepEqual(decideVoiceMode({ language: 'auto', config: cfg(false, 'not_granted'), online: true }), { mode: 'blocked-auto-on-device', reason: 'server-disabled' })
})

test('legacy (device-only) languages are always on-device, never blocked, never prompt for consent', () => {
  for (const language of ['gu-IN', 'ta-IN', 'te-IN', 'bn-IN', 'es-ES', 'fr-FR']) {
    for (const config of [null, cfg(true, 'granted'), cfg(true, 'not_granted'), cfg(false, 'granted')]) {
      for (const online of [true, false]) {
        assert.deepEqual(decideVoiceMode({ language, config, online }), { mode: 'on-device', reason: 'language-not-server-capable' }, `${language}/${online}`)
      }
    }
  }
})

test('garbage language is normalised to auto', () => {
  assert.deepEqual(decideVoiceMode({ language: 'zzz', config: cfg(true, 'granted'), online: true }), { mode: 'server' })
  assert.deepEqual(decideVoiceMode({ language: '', config: null, online: true }), { mode: 'blocked-auto-on-device', reason: 'config-unavailable' })
})

test('auto never resolves to an on-device mode', () => {
  for (const config of [null, cfg(true, 'granted'), cfg(true, 'not_granted'), cfg(false, 'granted')]) {
    for (const online of [true, false]) {
      for (const consentDeclined of [true, false]) {
        assert.notEqual(decideVoiceMode({ language: 'auto', config, online, consentDeclined }).mode, 'on-device')
      }
    }
  }
})

test('extractionLanguage precedence', () => {
  assert.equal(extractionLanguage({ detectedLanguage: 'mr-IN', selected: 'hi-IN', profile: 'en-IN' }), 'mr-IN')
  assert.equal(extractionLanguage({ detectedLanguage: undefined, selected: 'hi-IN', profile: 'en-IN' }), 'hi-IN')
  assert.equal(extractionLanguage({ detectedLanguage: '', selected: 'auto', profile: 'mr-IN' }), 'mr-IN')
  assert.equal(extractionLanguage({ selected: 'auto', profile: undefined }), 'en-IN')
  assert.equal(extractionLanguage({ selected: 'AUTO', profile: ' ' }), 'en-IN')
  assert.equal(extractionLanguage({ detectedLanguage: null, selected: null, profile: 'hi-IN' }), 'hi-IN')
  assert.equal(extractionLanguage({ selected: 'gu-IN', profile: 'en-IN' }), 'gu-IN')
})

import { micBlock, parseLanguage } from './plan.ts'

const okIn = { online: true, configState: 'ready', active: false, recorderSupported: true, dictationSupported: true }

test('micBlock: checking while the config loads (online, idle)', () => {
  assert.equal(micBlock({ ...okIn, configState: 'loading', plan: { mode: 'server' } }), 'checking')
  assert.equal(micBlock({ ...okIn, configState: 'idle', plan: { mode: 'on-device' } }), 'checking')
  assert.equal(micBlock({ ...okIn, configState: 'loading', active: true, plan: { mode: 'server' } }), undefined)
  assert.equal(micBlock({ ...okIn, online: false, configState: 'idle', plan: { mode: 'on-device' } }), undefined)
})

test('micBlock: auto on device, unsupported, no dictation', () => {
  assert.equal(micBlock({ ...okIn, plan: { mode: 'blocked-auto-on-device', reason: 'server-disabled' } }), 'auto')
  assert.equal(micBlock({ ...okIn, recorderSupported: false, dictationSupported: false, plan: { mode: 'on-device' } }), 'unsupported')
  assert.equal(micBlock({ ...okIn, recorderSupported: false, plan: { mode: 'on-device' } }), undefined) // dictation alone is fine
  assert.equal(micBlock({ ...okIn, recorderSupported: false, plan: { mode: 'server' } }), 'unsupported')
  assert.equal(micBlock({ ...okIn, dictationSupported: false, plan: { mode: 'on-device' } }), 'no-dictation')
  assert.equal(micBlock({ ...okIn, dictationSupported: false, plan: { mode: 'server' } }), undefined)
  assert.equal(micBlock({ ...okIn, plan: { mode: 'consent-needed' } }), undefined)
})

test('parseLanguage: typed text keeps the profile language; spoken text uses detected > selected > profile', () => {
  assert.equal(parseLanguage({ usedVoice: false, detectedLanguage: 'mr-IN', selected: 'hi-IN', profile: 'en-IN' }), 'en-IN')
  assert.equal(parseLanguage({ usedVoice: false }), 'en-IN')
  assert.equal(parseLanguage({ usedVoice: true, detectedLanguage: 'mr-IN', selected: 'auto', profile: 'en-IN' }), 'mr-IN')
  assert.equal(parseLanguage({ usedVoice: true, selected: 'hi-IN', profile: 'en-IN' }), 'hi-IN')
  assert.equal(parseLanguage({ usedVoice: true, selected: 'auto', profile: 'gu-IN' }), 'gu-IN')
  assert.equal(parseLanguage({ usedVoice: true, selected: 'auto' }), 'en-IN')
})
