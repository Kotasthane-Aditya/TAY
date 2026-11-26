import { Fragment, type ReactNode } from 'react'

/**
 * Puts React nodes (a <b>, a <Link>, a <code>) into a translated sentence: `rich(t('Reports to {path}'), { path: <b>…</b> })`.
 * Call `t` WITHOUT the placeholder values you want as nodes (unknown `{names}` are left as they are by `t`), so the whole sentence stays
 * one translatable string and translators can move the placeholders. Plain values can still go through `t(key, vars)`.
 */
export function rich(text: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = text.split(/\{(\w+)\}/g)
  return parts.map((part, i) => (i % 2 === 1 && part in nodes ? <Fragment key={i}>{nodes[part]}</Fragment> : i % 2 === 1 ? `{${part}}` : part))
}
