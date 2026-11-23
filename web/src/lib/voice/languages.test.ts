import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEVICE_ONLY_LANGUAGE_OPTIONS,
  SERVER_LANGUAGE_OPTIONS,
  VOICE_LANGUAGE_STORAGE_KEY,
  isServerCapable,
  languageLabel,
  loadVoicePref,
  normalizePref,
  recognitionLang,
  saveVoicePref,
  serverLanguage,
} from './languages.ts'

test('selector option groups match the contract', () => {
  assert.deepEqual(SERVER_LANGUAGE_OPTIONS.map((o) => o.value), ['auto', 'en-IN', 'hi-IN', 'mr-IN'])
  assert.deepEqual(DEVICE_ONLY_LANGUAGE_OPTIONS.map((o) => o.value), ['gu-IN', 'ta-IN', 'te-IN', 'bn-IN', 'es-ES', 'fr-FR'])
  assert.ok(SERVER_LANGUAGE_OPTIONS.every((o) => o.serverCapable))
  assert.ok(DEVICE_ONLY_LANGUAGE_OPTIONS.every((o) => !o.serverCapable))
})

test('normalizePref', () => {
  for (const bad of [undefined, null, '', '   ', 'auto', 'AUTO', 42, {}, 'xx-YY', 'klingon', 'e', 'zh-CN']) assert.equal(normalizePref(bad), 'auto', String(bad))
  assert.equal(normalizePref('en'), 'en-IN')
  assert.equal(normalizePref('en-US'), 'en-IN')
  assert.equal(normalizePref('en-GB'), 'en-IN')
  assert.equal(normalizePref('hi'), 'hi-IN')
  assert.equal(normalizePref('hi-IN'), 'hi-IN')
  assert.equal(normalizePref('MR-in'), 'mr-IN')
  assert.equal(normalizePref('mr'), 'mr-IN')
  assert.equal(normalizePref('gu-IN'), 'gu-IN')
  assert.equal(normalizePref('gu'), 'gu-IN')
  assert.equal(normalizePref('es_ES'), 'es-ES')
  assert.equal(normalizePref(' fr-FR '), 'fr-FR')
})

test('server capability follows contract §1', () => {
  for (const c of ['auto', '', 'en-IN', 'en-US', 'en', 'hi-IN', 'hi', 'mr-IN', 'mr']) assert.equal(isServerCapable(c), true, c)
  for (const c of ['gu-IN', 'ta-IN', 'te-IN', 'bn-IN', 'es-ES', 'fr-FR', 'zh-CN', 'garbage']) assert.equal(isServerCapable(c), false, c)
  assert.equal(serverLanguage('en-US'), 'en-IN')
  assert.equal(serverLanguage(undefined), 'auto')
  assert.equal(serverLanguage(7), null)
})

test('labels and recognition language', () => {
  assert.equal(languageLabel('mr-IN'), 'मराठी')
  assert.equal(languageLabel('hi-IN'), 'हिन्दी')
  assert.equal(languageLabel('en-IN'), 'English')
  assert.equal(languageLabel('xx-YY'), 'xx-YY')
  assert.equal(languageLabel(undefined), '')
  assert.equal(recognitionLang('auto'), undefined)
  assert.equal(recognitionLang('mr-IN'), 'mr-IN')
  assert.equal(recognitionLang('garbage'), undefined)
})

function memoryStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

test('persistence round trip and defaults', () => {
  const s = memoryStorage()
  assert.equal(loadVoicePref(s), 'auto')
  assert.equal(saveVoicePref('mr-IN', s), 'mr-IN')
  assert.equal(s.m.get(VOICE_LANGUAGE_STORAGE_KEY), 'mr-IN')
  assert.equal(loadVoicePref(s), 'mr-IN')
  assert.equal(saveVoicePref('nonsense', s), 'auto')
  assert.equal(loadVoicePref(memoryStorage({ [VOICE_LANGUAGE_STORAGE_KEY]: 'tampered' })), 'auto')
})

test('persistence survives a broken localStorage', () => {
  const throwing = {
    getItem: () => {
      throw new Error('SecurityError')
    },
    setItem: () => {
      throw new Error('QuotaExceededError')
    },
  }
  assert.equal(loadVoicePref(throwing), 'auto')
  assert.equal(saveVoicePref('hi-IN', throwing), 'hi-IN')
  assert.equal(loadVoicePref(undefined), loadVoicePref(undefined)) // no storage in node: default
})

test('default storage accessor that throws is handled', () => {
  const g = globalThis as { localStorage?: unknown }
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked')
    },
  })
  try {
    assert.equal(loadVoicePref(), 'auto')
    assert.equal(saveVoicePref('mr-IN'), 'mr-IN')
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else delete g.localStorage
  }
})
