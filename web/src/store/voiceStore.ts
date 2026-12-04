// Per-device voice-input preference (language) and the session-cached server speech config / consent.
import { create } from 'zustand'
import type * as C from '@/api/contracts'
import { aiApi } from '@/api/services'
import { DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, SERVER_LANGUAGE_OPTIONS, loadVoicePref, saveVoicePref } from '@/lib/voice/languages'

export type ConfigState = 'idle' | 'loading' | 'ready' | 'failed'

interface VoiceState {
  voiceLanguage: string
  config: C.SpeechConfig | null
  configState: ConfigState
  /** "Not now" was chosen on the consent dialog this session. */
  consentDeclined: boolean
  /** Server answered SPEECH_QUOTA_EXCEEDED this session: stay on-device. */
  quotaExceeded: boolean

  setVoiceLanguage(l: string): void
  /** Fetches (once per session unless `force`) GET /ai/speech/config. A failure is treated as `enabled: false`. */
  loadConfig(force?: boolean): Promise<void>
  /** PUT consent, then store the returned consent object. Throws the ApiError. */
  setConsent(granted: boolean): Promise<C.SpeechConsent>
  /** Server said consent is missing although we thought it was granted. */
  markConsentMissing(): void
  setConsentDeclined(v: boolean): void
  markQuotaExceeded(): void
}

let inflight: Promise<void> | null = null

export const useVoiceStore = create<VoiceState>((set, get) => ({
  voiceLanguage: loadVoicePref(),
  config: null,
  configState: 'idle',
  consentDeclined: false,
  quotaExceeded: false,

  setVoiceLanguage: (l) => set({ voiceLanguage: saveVoicePref(l) }),

  loadConfig(force = false) {
    const { configState } = get()
    if (!force && (configState === 'ready' || inflight)) return inflight ?? Promise.resolve()
    set({ configState: 'loading' })
    inflight = aiApi
      .speechConfig()
      .then((config) => set({ config, configState: 'ready' }))
      .catch(() => set({ config: null, configState: 'failed' }))
      .finally(() => {
        inflight = null
      })
    return inflight
  },

  async setConsent(granted) {
    const cfg = get().config
    const version = cfg?.consent.version
    if (!version) throw new Error('Voice transcription settings are not loaded yet.')
    const consent = await aiApi.setSpeechConsent(granted, version)
    set({ config: { ...cfg, consent }, consentDeclined: false })
    return consent
  },

  markConsentMissing() {
    const cfg = get().config
    if (cfg) set({ config: { ...cfg, consent: { ...cfg.consent, status: 'not_granted', grantedAt: undefined } } })
  },

  setConsentDeclined: (consentDeclined) => set({ consentDeclined }),
  markQuotaExceeded: () => set({ quotaExceeded: true }),
}))

/** Options for the voice-language <Select> (device-only languages are grouped and labelled). */
export const VOICE_LANGUAGE_SELECT_OPTIONS = [
  ...SERVER_LANGUAGE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
  ...DEVICE_ONLY_LANGUAGE_OPTIONS.map((o) => ({ value: o.value, label: o.label, group: DEVICE_ONLY_GROUP_LABEL })),
]
