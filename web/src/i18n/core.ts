// The interface-language engine. Independent of the AI voice assistant (its own language settings are untouched).
//   t('Save changes')                      translate (English text is the key; unknown keys show the English text)
//   t('{n} of {total}', { n, total })      interpolation
//   t('{count, plural, one {# task} other {# tasks}}', { count })
//   const { t } = useT()                   inside components: re-renders immediately when the language changes
import { tokenStorage } from '@/lib/tokenStorage'
import { useMemo } from 'react'
import { create } from 'zustand'
import { DEFAULT_LANGUAGE, intlLocaleFor, isLanguageCode, LANGUAGES, languageOf } from './languages'
import { formatMessage, type Vars } from './message'
import { chainFor, lookup, type Catalog } from './resolve'
import { prefsApi } from './sync'

/** Hidden QA language: every translated string is wrapped in ⟦ ⟧, so visible text without brackets is hard-coded English. Not in the picker. */
export const PSEUDO = 'qps'
const STORAGE_KEY = 'tay.uiLanguage'
const PENDING_KEY = 'tay.uiLanguage.pending'

const loaders = import.meta.glob<{ default: Catalog }>('./locales/*.json')

const safe = {
  get: (k: string): string | null => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      /* private mode: the language still applies for this session */
    }
  },
  remove: (k: string) => {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}

interface I18nState {
  language: string
  catalogs: Record<string, Catalog | undefined>
}
export const useI18nStore = create<I18nState>(() => ({ language: DEFAULT_LANGUAGE, catalogs: {} }))

const missing = new Map<string, Set<string>>()
/** Strings that were asked for in `language` but found in no catalog of its fallback chain (QA aid). */
export const missingTranslations = (language: string): string[] => [...(missing.get(language) ?? [])]

export function translate(key: string, vars?: Vars, language = useI18nStore.getState().language): string {
  if (language === PSEUDO) return `⟦${formatMessage(key, vars, 'en-IN')}⟧`
  const { catalogs } = useI18nStore.getState()
  const chain = chainFor(language, LANGUAGES)
  const { value, from } = lookup(key, chain, catalogs)
  if (from === DEFAULT_LANGUAGE && language !== DEFAULT_LANGUAGE) {
    if (!missing.has(language)) missing.set(language, new Set())
    missing.get(language)!.add(key)
  }
  return formatMessage(value, vars, intlLocaleFor(language))
}

/** Translate outside React (toasts, services). Components should use `useT()` so they re-render on change. */
export const t = (key: string, vars?: Vars) => translate(key, vars)
/** Marks a string for extraction without translating it now (module-level constants); render it with `t(value)`. */
export const tx = (key: string) => key

async function loadCatalog(code: string): Promise<void> {
  if (code === DEFAULT_LANGUAGE || useI18nStore.getState().catalogs[code]) return
  const load = loaders[`./locales/${code}.json`]
  if (!load) return
  const mod = await load()
  useI18nStore.setState((s) => ({ catalogs: { ...s.catalogs, [code]: mod.default } }))
}
const loadChain = (code: string) => Promise.all(chainFor(code, LANGUAGES).map((c) => loadCatalog(c).catch(() => undefined)))

function applyToDocument(code: string) {
  const l = languageOf(code)
  const el = document.documentElement
  el.lang = l.locale.split('-')[0] === l.code ? l.locale : l.code
  el.dir = l.rtl ? 'rtl' : 'ltr'
  el.dataset.script = l.script
}

export const getSavedLanguage = (): string | null => {
  const v = safe.get(STORAGE_KEY)
  return isLanguageCode(v) || v === PSEUDO ? v : null
}

/** Loads the saved language before the first render so there is no flash of English. Never throws. */
export async function initI18n(): Promise<void> {
  // The language belongs to the account. Without a session (never signed in, or signed out) the app starts in English and
  // forgets any language left over on this device; signing in restores the account's language.
  if (!tokenStorage.getRefresh() && !tokenStorage.getAccess()) {
    safe.remove(STORAGE_KEY)
    safe.remove(PENDING_KEY)
  }
  const saved = getSavedLanguage()
  const code = saved ?? DEFAULT_LANGUAGE
  try {
    await loadChain(code)
  } catch {
    /* fall back to English below */
  }
  const ok = code === DEFAULT_LANGUAGE || code === PSEUDO || !!useI18nStore.getState().catalogs[code]
  useI18nStore.setState({ language: ok ? code : DEFAULT_LANGUAGE })
  applyToDocument(ok ? code : DEFAULT_LANGUAGE)
}

async function push(code: string): Promise<void> {
  try {
    await prefsApi.put(code)
    if (safe.get(PENDING_KEY) === code) safe.remove(PENDING_KEY)
  } catch {
    safe.set(PENDING_KEY, code) // retried at the next sign-in / app start; the local choice is kept
  }
}

/** Switches the whole interface now. `sync` pushes the choice to the account (skipped when the choice came from the server). */
export async function setLanguage(code: string, opts: { sync?: boolean } = {}): Promise<void> {
  if (!isLanguageCode(code) && code !== PSEUDO) return
  await loadChain(code).catch(() => undefined)
  useI18nStore.setState({ language: code })
  applyToDocument(code)
  safe.set(STORAGE_KEY, code)
  if (code === PSEUDO) return // QA only: never sent to the account
  if (opts.sync !== false && navigator.onLine !== false) void push(code)
  else if (opts.sync !== false) safe.set(PENDING_KEY, code)
}

/**
 * Sign-out: a language change still waiting to reach the account is sent first (`flushPendingLanguage`, while the token is
 * still valid), then this device goes back to English so the sign-in and sign-up pages, and the next person, start in the default language. Signing in restores the
 * account's language from the server.
 */
export async function flushPendingLanguage(): Promise<void> {
  const pending = safe.get(PENDING_KEY)
  if (isLanguageCode(pending)) await push(pending)
}

/** Second half of the sign-out reset (after the tokens are gone): forget the device choice and show English. */
export function resetLanguageForSignOut(): void {
  safe.remove(STORAGE_KEY)
  safe.remove(PENDING_KEY)
  useI18nStore.setState({ language: DEFAULT_LANGUAGE })
  applyToDocument(DEFAULT_LANGUAGE)
}

/**
 * Called once the user is signed in. A change made while offline is pushed first; otherwise the account's language wins (so the
 * choice follows the person across Web and Android); with no account value yet, this device's explicit choice is saved to it.
 */
export async function reconcileWithAccount(): Promise<void> {
  try {
    const pending = safe.get(PENDING_KEY)
    if (isLanguageCode(pending)) {
      await push(pending)
      return
    }
    const remote = (await prefsApi.get()).language
    const local = getSavedLanguage()
    if (isLanguageCode(remote)) {
      if (remote !== useI18nStore.getState().language) await setLanguage(remote, { sync: false })
    } else if (local) {
      await push(local)
    }
  } catch {
    /* offline or an older server: keep the local choice */
  }
}

export function useT() {
  const language = useI18nStore((s) => s.language)
  return useMemo(() => {
    const info = languageOf(language)
    const locale = intlLocaleFor(language)
    return {
      t: (key: string, vars?: Vars) => translate(key, vars, language),
      language,
      locale,
      rtl: info.rtl,
      dir: (info.rtl ? 'rtl' : 'ltr') as 'rtl' | 'ltr',
    }
  }, [language])
}

/** Intl locale of the active interface language (dates, numbers, currency). */
export const currentLocale = () => intlLocaleFor(useI18nStore.getState().language)
export const currentLanguage = () => useI18nStore.getState().language
