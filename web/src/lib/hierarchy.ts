// Helpers for the organisation post hierarchy (designations): tree ordering, paths and join tokens.

export interface PostLike {
  id: string
  name: string
  parentId?: string
  sortOrder?: number
}

export type FlatPost<T extends PostLike> = T & {
  /** Depth within the given list (posts whose parent isn't in the list are roots). */
  depth: number
  /** Ancestor names, top first, e.g. ["Managing Director", "Operations Manager"]. */
  path: string[]
  hasChildren: boolean
  /** True when this is the last child of its parent (for drawing tree connectors). */
  isLast: boolean
}

/** Depth-first flattening: parents first, siblings by sortOrder (when present) and then input order. Cycle-safe. */
export function flattenTree<T extends PostLike>(items: T[]): FlatPost<T>[] {
  const ids = new Set(items.map((i) => i.id))
  const index = new Map(items.map((i, n) => [i.id, n]))
  const order = (a: T, b: T) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || index.get(a.id)! - index.get(b.id)!
  const children = new Map<string | undefined, T[]>()
  for (const i of items) {
    const key = i.parentId && ids.has(i.parentId) && i.parentId !== i.id ? i.parentId : undefined
    children.set(key, [...(children.get(key) ?? []), i])
  }
  const out: FlatPost<T>[] = []
  const seen = new Set<string>()
  const visit = (node: T, depth: number, path: string[], isLast: boolean) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    const kids = (children.get(node.id) ?? []).filter((k) => !seen.has(k.id)).sort(order)
    out.push({ ...node, depth, path, hasChildren: kids.length > 0, isLast })
    kids.forEach((k, n) => visit(k, depth + 1, [...path, node.name], n === kids.length - 1))
  }
  const roots = (children.get(undefined) ?? []).sort(order)
  roots.forEach((r, n) => visit(r, 0, [], n === roots.length - 1))
  // Anything left is part of a cycle: list it at the top level rather than dropping it.
  items.filter((i) => !seen.has(i.id)).forEach((i) => visit(i, 0, [], true))
  return out
}

/** Ids of every post below `id`. */
export function descendantIds(items: PostLike[], id: string): Set<string> {
  const out = new Set<string>()
  const walk = (pid: string) => {
    for (const i of items) {
      if (i.parentId === pid && !out.has(i.id)) {
        out.add(i.id)
        walk(i.id)
      }
    }
  }
  walk(id)
  return out
}

/** "Managing Director › Operations Manager" — the chain above a post. */
export function pathLabel(path: string[]) {
  return path.join(' › ')
}

/** Ancestor names of a post, top first. */
export function ancestorNames(items: PostLike[], id?: string): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  let cur = items.find((i) => i.id === id)
  while (cur?.parentId && !seen.has(cur.parentId)) {
    seen.add(cur.parentId)
    const parent = items.find((i) => i.id === cur!.parentId)
    if (!parent) break
    names.unshift(parent.name)
    cur = parent
  }
  return names
}

/** Options for a native <select>, indented by depth with non-breaking spaces. */
export function indentedOptions<T extends PostLike>(items: T[], exclude?: Set<string>, suffix?: (p: T) => string) {
  return flattenTree(items)
    .filter((p) => !exclude?.has(p.id))
    .map((p) => ({ value: p.id, label: `${'   '.repeat(p.depth)}${p.depth ? '└ ' : ''}${p.name}${suffix?.(p) ?? ''}` }))
}

/** Accepts a full join URL ("https://…/join/abc123"), a path ("/join/abc123") or the bare code. */
export function extractJoinToken(input: string): string | undefined {
  const s = input.trim()
  if (!s) return undefined
  const m = s.match(/\/join\/([A-Za-z0-9_-]+)/)
  if (m) return m[1]
  if (/^[A-Za-z0-9_-]{4,}$/.test(s)) return s
  return undefined
}

/** The shareable join URL for a token. */
export function joinUrl(token: string) {
  return `${window.location.origin}/join/${token}`
}

/** Adds, per row, whether the ancestor line at each depth continues past it (for drawing tree connectors). */
export function withGuides<T extends PostLike>(flat: FlatPost<T>[]) {
  const lastAt: boolean[] = []
  return flat.map((p) => {
    lastAt[p.depth] = p.isLast
    const continues = Array.from({ length: p.depth + 1 }, (_, k) => k > 0 && k < p.depth && !lastAt[k])
    return { ...p, continues }
  })
}
