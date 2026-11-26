// Language fallback chain and catalog lookup (pure, unit-tested).
export interface LanguageInfo {
  code: string
  fallback: string | null
  status?: 'complete' | 'partial'
}
export type Catalog = Record<string, string>

/** [selected, its fallback, the fallback's fallback, …, 'en'] without duplicates. */
export function chainFor(code: string, languages: LanguageInfo[], base = 'en'): string[] {
  const byCode = new Map(languages.map((l) => [l.code, l]))
  const chain: string[] = []
  let cur: string | null | undefined = code
  while (cur && !chain.includes(cur) && chain.length < 6) {
    chain.push(cur)
    cur = byCode.get(cur)?.fallback
  }
  if (!chain.includes(base)) chain.push(base)
  return chain
}

/** The translation of `key` from the first catalog in `chain` that has it; the key itself (English source) otherwise. */
export function lookup(key: string, chain: string[], catalogs: Record<string, Catalog | undefined>, base = 'en'): { value: string; from: string } {
  for (const code of chain) {
    if (code === base) break
    const v = catalogs[code]?.[key]
    if (typeof v === 'string' && v !== '') return { value: v, from: code }
  }
  return { value: key, from: base }
}
