// Message formatting: {name} interpolation and a small ICU subset for plurals:
//   "{count, plural, one {# task} other {# tasks}}"  ("=0 {…}" exact matches are supported too).
// Pure functions (no state) so they are unit-tested in plain Node.
export type Vars = Record<string, string | number | null | undefined>

const PLURAL_HEAD = /^\{\s*(\w+)\s*,\s*plural\s*,/

/** Index of the "}" that closes the "{" at `open` (or -1). */
function closing(s: string, open: number): number {
  let depth = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++
    else if (s[i] === '}' && --depth === 0) return i
  }
  return -1
}

function pluralCategory(n: number, locale: string): string {
  try {
    return new Intl.PluralRules(locale).select(n)
  } catch {
    return n === 1 ? 'one' : 'other'
  }
}

/** Parses the options of one plural block that starts at `start` (a "{"); returns the chosen text and where the block ends. */
function choosePlural(s: string, start: number, vars: Vars, locale: string): { text: string; end: number } | null {
  const head = PLURAL_HEAD.exec(s.slice(start))
  const end = closing(s, start)
  if (!head || end < 0) return null
  const name = head[1]
  const raw = vars[name]
  const n = typeof raw === 'number' ? raw : Number(raw)
  const options = new Map<string, string>()
  let i = start + head[0].length
  while (i < end) {
    while (i < end && /\s/.test(s[i])) i++
    const sel = /^[=\w]+/.exec(s.slice(i, end))
    if (!sel) break
    i += sel[0].length
    while (i < end && /\s/.test(s[i])) i++
    if (s[i] !== '{') break
    const close = closing(s, i)
    if (close < 0 || close > end) break
    options.set(sel[0], s.slice(i + 1, close))
    i = close + 1
  }
  const exact = options.get(`=${n}`)
  const body = exact ?? options.get(pluralCategory(Number.isFinite(n) ? n : 0, locale)) ?? options.get('other') ?? ''
  let numberText = String(n)
  try {
    numberText = new Intl.NumberFormat(locale).format(n)
  } catch {
    /* keep plain */
  }
  return { text: body.replace(/#/g, numberText), end }
}

export function formatMessage(template: string, vars?: Vars, locale = 'en'): string {
  if (!vars && !template.includes('{')) return template
  const v = vars ?? {}
  let out = ''
  for (let i = 0; i < template.length; i++) {
    const ch = template[i]
    if (ch !== '{') {
      out += ch
      continue
    }
    if (PLURAL_HEAD.test(template.slice(i))) {
      const p = choosePlural(template, i, v, locale)
      if (p) {
        out += formatMessage(p.text, v, locale)
        i = p.end
        continue
      }
    }
    const m = /^\{(\w+)\}/.exec(template.slice(i))
    if (m && m[1] in v) {
      out += String(v[m[1]] ?? '')
      i += m[0].length - 1
      continue
    }
    out += ch
  }
  return out
}
