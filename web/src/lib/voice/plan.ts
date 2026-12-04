// Mode decision for voice capture (contract §6) and the language sent to extraction (contract §1).
import { AUTO, isServerCapable, normalizePref } from './languages.ts'

export type ConsentStatus = 'granted' | 'not_granted' | 'withdrawn'

/** What the decision needs from `GET /ai/speech/config`. `null` = not loaded / request failed. */
export interface PlanConfig {
  enabled: boolean
  consent: { required?: boolean; status: ConsentStatus | string }
}

export type VoiceMode = 'server' | 'on-device' | 'consent-needed' | 'blocked-auto-on-device'
export type OnDeviceReason = 'language-not-server-capable' | 'offline' | 'config-unavailable' | 'server-disabled' | 'consent-declined'

export interface VoicePlan {
  mode: VoiceMode
  /** Why the server is not used (only for on-device and blocked-auto-on-device). */
  reason?: OnDeviceReason
}

export interface PlanInput {
  language: string
  config: PlanConfig | null | undefined
  online: boolean
  /** The user pressed "Not now" on the consent dialog this session. */
  consentDeclined?: boolean
}

export const AUTO_NEEDS_SERVER_MESSAGE = 'Auto-detect needs server transcription. Choose English, हिन्दी or मराठी to dictate on this device.'

function onDevice(language: string, reason: OnDeviceReason): VoicePlan {
  // Auto cannot be recognised on the device: never fall back to English silently.
  return language === AUTO ? { mode: 'blocked-auto-on-device', reason } : { mode: 'on-device', reason }
}

export function decideVoiceMode(input: PlanInput): VoicePlan {
  const language = normalizePref(input.language)
  if (!isServerCapable(language)) return { mode: 'on-device', reason: 'language-not-server-capable' }
  if (!input.online) return onDevice(language, 'offline')
  const cfg = input.config
  if (!cfg) return onDevice(language, 'config-unavailable')
  if (!cfg.enabled) return onDevice(language, 'server-disabled')
  if (cfg.consent.required === false || cfg.consent.status === 'granted') return { mode: 'server' }
  if (input.consentDeclined) return onDevice(language, 'consent-declined')
  return { mode: 'consent-needed' }
}

function clean(s: string | undefined | null): string | undefined {
  const t = typeof s === 'string' ? s.trim() : ''
  return t ? t : undefined
}

/**
 * `language` sent with /ai/extract: detectedLanguage ?? (selected language if not auto) ?? profile language ?? en-IN.
 */
export function extractionLanguage(input: { detectedLanguage?: string | null; selected?: string | null; profile?: string | null }): string {
  const detected = clean(input.detectedLanguage ?? undefined)
  if (detected) return detected
  const selected = clean(input.selected ?? undefined)
  if (selected && selected.toLowerCase() !== AUTO) return selected
  return clean(input.profile ?? undefined) ?? 'en-IN'
}

// ---------- Microphone availability (shared by the Capture page and the Accounts quick add) ----------

export type MicBlock = 'checking' | 'auto' | 'unsupported' | 'no-dictation'

/** Why the microphone can't be used right now, if it can't. */
export function micBlock(input: { online: boolean; configState: string; active: boolean; plan: VoicePlan; recorderSupported: boolean; dictationSupported: boolean }): MicBlock | undefined {
  const { online, configState, active, plan } = input
  if (online && (configState === 'loading' || configState === 'idle') && !active) return 'checking'
  if (plan.mode === 'blocked-auto-on-device') return 'auto'
  if (!input.recorderSupported && !(plan.mode === 'on-device' && input.dictationSupported)) return 'unsupported'
  if (plan.mode === 'on-device' && !input.dictationSupported) return 'no-dictation'
  return undefined
}

/**
 * Language sent to /ai/parse-expense. Typed text uses the profile language (as before); spoken text uses
 * the detected language, else the selected one, else the profile language.
 */
export function parseLanguage(input: { usedVoice: boolean; detectedLanguage?: string | null; selected?: string | null; profile?: string | null }): string {
  if (!input.usedVoice) return clean(input.profile ?? undefined) ?? 'en-IN'
  return extractionLanguage({ detectedLanguage: input.detectedLanguage, selected: input.selected, profile: input.profile })
}
