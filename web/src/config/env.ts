const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

/**
 * The in-browser mock API is used only when explicitly requested (VITE_USE_MOCK=true)
 * or, as a convenience, in the dev server when no API URL is configured.
 * A production build never silently falls back to mock data.
 */
const useMock = import.meta.env.VITE_USE_MOCK === 'true' || (!apiBaseUrl && import.meta.env.DEV)

export const env = {
  apiBaseUrl,
  useMock,
  /** Production build with neither an API URL nor an explicit mock opt-in: the app refuses to start. */
  misconfigured: !useMock && !apiBaseUrl,
  mockLatencyMs: Number(import.meta.env.VITE_MOCK_LATENCY_MS ?? 350),
  appVersion: '1.0.0',
}

export const SUPPORTED_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'mr-IN', label: 'मराठी (Marathi)' },
  { code: 'gu-IN', label: 'ગુજરાતી (Gujarati)' },
  { code: 'ta-IN', label: 'தமிழ் (Tamil)' },
  { code: 'te-IN', label: 'తెలుగు (Telugu)' },
  { code: 'bn-IN', label: 'বাংলা (Bengali)' },
  { code: 'es-ES', label: 'Español' },
  { code: 'fr-FR', label: 'Français' },
] as const
