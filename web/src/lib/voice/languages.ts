// Voice-input language selector model (contract §1). Pure and dependency-free so it can run under `node --test`.

/** Selector value for "detect the language on the server". */
export const AUTO = 'auto'
export const VOICE_LANGUAGE_STORAGE_KEY = 'tay.voiceLanguage'

export interface VoiceLanguageOption {
  value: string
  label: string
  /** True when the server can transcribe this language (Gemini); false = browser dictation only. */
  serverCapable: boolean
}

export const SERVER_LANGUAGE_OPTIONS: VoiceLanguageOption[] = [
  { value: AUTO, label: 'Auto (detect language)', serverCapable: true },
  { value: 'en-IN', label: 'English', serverCapable: true },
  { value: 'hi-IN', label: 'हिन्दी', serverCapable: true },
  { value: 'mr-IN', label: 'मराठी', serverCapable: true },
]

/** Legacy languages: browser dictation only. The UI says so. */
export const DEVICE_ONLY_LANGUAGE_OPTIONS: VoiceLanguageOption[] = [
  { value: 'gu-IN', label: 'ગુજરાતી', serverCapable: false },
  { value: 'ta-IN', label: 'தமிழ்', serverCapable: false },
  { value: 'te-IN', label: 'తెలుగు', serverCapable: false },
  { value: 'bn-IN', label: 'বাংলা', serverCapable: false },
  { value: 'es-ES', label: 'Español', serverCapable: false },
  { value: 'fr-FR', label: 'Français', serverCapable: false },
]

export const DEVICE_ONLY_GROUP_LABEL = 'On this device only'

const ALL_OPTIONS = [...SERVER_LANGUAGE_OPTIONS, ...DEVICE_ONLY_LANGUAGE_OPTIONS]
const KNOWN = new Set(ALL_OPTIONS.map((o) => o.value))

/** Mirrors the server's normalisation (contract §1). Returns null when the server would reject the code. */
export function serverLanguage(code: unknown): 'auto' | 'en-IN' | 'hi-IN' | 'mr-IN' | null {
  if (code === undefined || code === null) return AUTO
  if (typeof code !== 'string') return null
  const c = code.trim().toLowerCase()
  if (c === '' || c === AUTO) return AUTO
  if (c === 'en' || c.startsWith('en-')) return 'en-IN'
  if (c === 'hi' || c.startsWith('hi-')) return 'hi-IN'
  if (c === 'mr' || c.startsWith('mr-')) return 'mr-IN'
  return null
}

export function isServerCapable(code: unknown): boolean {
  return serverLanguage(code) !== null
}

/**
 * Coerces anything (stored value, profile language, garbage) to a value the selector can show.
 * Unknown or empty => 'auto'. en-US/en-GB/... => 'en-IN' (the server treats all English the same).
 * Never throws.
 */
export function normalizePref(value: unknown): string {
  if (typeof value !== 'string') return AUTO
  const v = value.trim()
  if (KNOWN.has(v)) return v
  const server = serverLanguage(v)
  if (server) return server
  // Legacy list by base language ('gu', 'es_ES' => gu-IN, es-ES).
  const base = v.toLowerCase().split(/[-_]/)[0]
  const legacy = base.length === 2 ? DEVICE_ONLY_LANGUAGE_OPTIONS.find((o) => o.value.toLowerCase().startsWith(`${base}-`)) : undefined
  return legacy ? legacy.value : AUTO
}

/** Human label for a language code (chips, buttons). Falls back to the code itself. */
export function languageLabel(code: string | undefined | null): string {
  if (!code) return ''
  const norm = normalizePref(code)
  if (norm === AUTO && code.trim().toLowerCase() !== AUTO) return code
  return ALL_OPTIONS.find((o) => o.value === norm)?.label ?? code
}

/** The BCP-47 tag to give the browser's speech recogniser. 'auto' has none (the recogniser is not started). */
export function recognitionLang(pref: string): string | undefined {
  const p = normalizePref(pref)
  return p === AUTO ? undefined : p
}

// ---------- Persistence (per device) ----------

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): StorageLike | undefined {
  try {
    return (globalThis as { localStorage?: StorageLike }).localStorage
  } catch {
    return undefined
  }
}

/** Reads the persisted preference. Missing, unreadable or unknown => 'auto'. */
export function loadVoicePref(storage: StorageLike | undefined = defaultStorage()): string {
  try {
    return normalizePref(storage?.getItem(VOICE_LANGUAGE_STORAGE_KEY))
  } catch {
    return AUTO
  }
}

/** Persists the preference (normalised). Returns the stored value; storage failures are swallowed. */
export function saveVoicePref(value: unknown, storage: StorageLike | undefined = defaultStorage()): string {
  const v = normalizePref(value)
  try {
    storage?.setItem(VOICE_LANGUAGE_STORAGE_KEY, v)
  } catch {
    /* private mode / quota / blocked: the in-memory value still applies for this session */
  }
  return v
}
