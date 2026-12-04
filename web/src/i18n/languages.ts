import registry from './locales/languages.json'
import type { LanguageInfo } from './resolve'

export interface Language extends LanguageInfo {
  native: string
  english: string
  script: string
  rtl: boolean
  /** BCP-47 tag used for Intl (dates, numbers, plurals). */
  locale: string
  status: 'complete' | 'partial'
}

export const LANGUAGES: Language[] = registry.languages as Language[]
export const DEFAULT_LANGUAGE: string = registry.default
export const isLanguageCode = (code: unknown): code is string => typeof code === 'string' && LANGUAGES.some((l) => l.code === code)
export const languageOf = (code: string): Language => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]

/** Intl locale for `code`, falling back to the first fallback language the browser supports, then en-IN. */
export function intlLocaleFor(code: string): string {
  let cur: Language | undefined = LANGUAGES.find((l) => l.code === code)
  for (let i = 0; cur && i < 4; i++) {
    try {
      if (Intl.DateTimeFormat.supportedLocalesOf([cur.locale]).length) return cur.locale
    } catch {
      /* try the next one */
    }
    cur = cur.fallback ? LANGUAGES.find((l) => l.code === cur!.fallback) : undefined
  }
  return 'en-IN'
}
