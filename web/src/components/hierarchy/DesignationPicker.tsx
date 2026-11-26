import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Search } from 'lucide-react'
import { Badge } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { flattenTree, pathLabel, withGuides, type PostLike } from '@/lib/hierarchy'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'

export interface PickerPost extends PostLike {
  status?: 'active' | 'pending_review'
}

/** Vertical/elbow connector lines for one row of an indented tree. */
export function TreeGuides({ depth, continues, isLast, className }: { depth: number; continues: boolean[]; isLast: boolean; className?: string }) {
  if (!depth) return null
  return (
    <span className={cn('flex shrink-0 self-stretch', className)} aria-hidden>
      {Array.from({ length: depth }, (_, i) => {
        const level = i + 1
        const elbow = level === depth
        return (
          <span key={i} className="relative w-4 shrink-0 sm:w-5">
            {elbow ? (
              <>
                <span className={cn('absolute top-0 left-2 border-l border-border-strong sm:left-2.5', isLast ? 'h-1/2' : 'bottom-0')} />
                <span className="absolute top-1/2 right-0 left-2 border-t border-border-strong sm:left-2.5" />
              </>
            ) : (
              continues[level] && <span className="absolute inset-y-0 left-2 border-l border-border-strong sm:left-2.5" />
            )}
          </span>
        )
      })}
    </span>
  )
}

interface Option {
  id: string
  kind: 'none' | 'post' | 'extra'
  post?: ReturnType<typeof withGuides<PickerPost>>[number]
}

interface Props {
  posts: PickerPost[]
  value?: string
  onChange: (id: string | undefined) => void
  label: ReactNode
  hint?: ReactNode
  error?: string
  required?: boolean
  /** Adds a "None" choice at the top (value `undefined`). */
  noneLabel?: string
  /** An extra choice after the posts (e.g. "My post isn't listed"); selecting it passes its id to onChange. */
  extraOption?: { id: string; label: string; description?: string; icon?: ReactNode }
  /** Tailwind max-height class for the scrolling list. */
  listClassName?: string
  className?: string
}

/**
 * Searchable post picker with radio semantics. Shows the hierarchy as an indented tree; while searching
 * it shows matches with their reporting path. Arrow keys move the selection, Home/End jump.
 */
export function DesignationPicker({ posts, value, onChange, label, hint, error, required, noneLabel, extraOption, listClassName = 'max-h-72', className }: Props) {
  const { t } = useT()
  const id = useId()
  const [q, setQ] = useState('')
  const refs = useRef(new Map<string, HTMLDivElement | null>())
  const tree = useMemo(() => withGuides(flattenTree(posts)), [posts])
  const search = q.trim().toLowerCase()

  const options: Option[] = useMemo(() => {
    const matches = search ? tree.filter((p) => p.name.toLowerCase().includes(search) || p.path.some((a) => a.toLowerCase().includes(search))) : tree
    return [
      ...(noneLabel !== undefined && !search ? [{ id: '__none__', kind: 'none' as const }] : []),
      ...matches.map((p) => ({ id: p.id, kind: 'post' as const, post: p })),
      ...(extraOption ? [{ id: extraOption.id, kind: 'extra' as const }] : []),
    ]
  }, [tree, search, noneLabel, extraOption])

  const selectedKey = value ?? (noneLabel !== undefined ? '__none__' : undefined)
  const selectedPost = tree.find((p) => p.id === value)
  const focusKey = options.some((o) => o.id === selectedKey) ? selectedKey : options[0]?.id

  const pick = (o: Option, focus = false) => {
    onChange(o.kind === 'none' ? undefined : o.id)
    if (focus) {
      const el = refs.current.get(o.id)
      el?.focus()
      el?.scrollIntoView({ block: 'nearest' })
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, index: number) => {
    const move = (to: number) => {
      e.preventDefault()
      const o = options[Math.max(0, Math.min(options.length - 1, to))]
      if (o) pick(o, true)
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') move(index + 1)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') move(index - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(options.length - 1)
    else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      pick(options[index])
    }
  }

  const rowLabel = (name: string, pathText: string, pending: boolean) => {
    const base = pathText ? t('{name}, reports to {path}', { name, path: pathText }) : t('{name}, top level', { name })
    return pending ? t('{label}, pending review', { label: base }) : base
  }

  const describedBy = [error ? `${id}-err` : hint ? `${id}-hint` : undefined, `${id}-sel`].filter(Boolean).join(' ')

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <p id={`${id}-label`} className="text-sm font-medium text-fg">
        {label}
        {required && (
          <span className="ml-0.5 text-danger" aria-hidden>
            *
          </span>
        )}
      </p>
      <div className={cn('overflow-hidden rounded-lg border bg-surface', error ? 'border-danger' : 'border-border')}>
        {posts.length > 6 && (
          <div className="relative border-b border-border">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Search posts')}
              aria-label={t('Search posts')}
              aria-controls={`${id}-group`}
              className="h-10 w-full bg-transparent pr-3 pl-9 text-sm text-fg placeholder:text-subtle focus:outline-none"
            />
          </div>
        )}
        <div
          id={`${id}-group`}
          role="radiogroup"
          aria-labelledby={`${id}-label`}
          aria-describedby={describedBy}
          aria-required={required || undefined}
          aria-invalid={!!error || undefined}
          className={cn('scroll-thin overflow-y-auto py-1', listClassName)}
        >
          {search && !options.some((o) => o.kind === 'post') && <p className="px-3 py-3 text-sm text-muted">{t('No posts match “{query}”.', { query: q.trim() })}</p>}
          {!search && posts.length === 0 && <p className="px-3 py-3 text-sm text-muted">{t('No posts have been set up yet.')}</p>}
          {options.map((o, index) => {
            const checked = o.id === selectedKey
            const p = o.post
            const name = o.kind === 'none' ? noneLabel : o.kind === 'extra' ? extraOption!.label : p!.name
            const pathText = p && p.path.length ? pathLabel(p.path) : ''
            return (
              <div
                key={o.id}
                ref={(el) => {
                  refs.current.set(o.id, el)
                }}
                role="radio"
                aria-checked={checked}
                aria-label={p ? rowLabel(p.name, pathText, p.status === 'pending_review') : undefined}
                tabIndex={o.id === focusKey ? 0 : -1}
                onClick={() => pick(o)}
                onKeyDown={(e) => onKeyDown(e, index)}
                className={cn(
                  'mx-1 flex min-h-10 cursor-pointer items-stretch rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  checked ? 'bg-brand-soft' : 'hover:bg-surface-2',
                  o.kind === 'extra' && 'mt-1 border-t border-dashed border-border',
                )}
              >
                {p && !search && <TreeGuides depth={p.depth} continues={p.continues} isLast={p.isLast} />}
                <span className="flex min-w-0 flex-1 items-center gap-2.5 py-2">
                  <span
                    className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', checked ? 'border-brand bg-brand text-brand-fg' : 'border-border-strong bg-surface')}
                    aria-hidden
                  >
                    {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                  </span>
                  {o.kind === 'extra' && extraOption?.icon}
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate', checked ? 'font-medium text-fg' : 'text-fg', o.kind === 'none' && 'text-muted')}>{name}</span>
                    {search && pathText && <span className="block truncate text-xs text-subtle">{pathText}</span>}
                    {o.kind === 'extra' && extraOption?.description && <span className="block text-xs text-subtle">{extraOption.description}</span>}
                  </span>
                  {p?.status === 'pending_review' && <Badge tone="warning">{t('Pending review')}</Badge>}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <p id={`${id}-sel`} className="sr-only" aria-live="polite">
        {selectedPost
          ? selectedPost.path.length
            ? t('Selected {name}, reports to {path}', { name: selectedPost.name, path: pathLabel(selectedPost.path) })
            : t('Selected {name}', { name: selectedPost.name })
          : ''}
      </p>
      {selectedPost && selectedPost.path.length > 0 && !error && (
        <p className="text-xs text-subtle" aria-hidden>
          {rich(t('Reports to {path}'), { path: <span className="text-muted">{pathLabel(selectedPost.path)}</span> })}
        </p>
      )}
      {error ? (
        <p id={`${id}-err`} className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
