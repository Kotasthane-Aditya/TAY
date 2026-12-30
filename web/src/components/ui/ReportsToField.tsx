import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { Input } from './primitives'
import { cn } from '@/lib/format'
import { useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useT } from '@/i18n'

export interface ReportRoleOption {
  /** Stored value written to `reportsTo` (includes mobile number when available for reverse lookup). */
  value: string
  /** Primary bold line (person name, or designation name if unoccupied). */
  title: string
  /** Secondary muted line (e.g. `Product Manager · 9876543210`). */
  subtitle?: string
  /** Searchable text covering name, role, and mobile number. */
  search: string
}

export function useReportRoleSuggestions(): string[] {
  return useReportRoleOptions().map((o) => o.value)
}

export function useReportRoleOptions(): ReportRoleOption[] {
  const user = useAuthStore((s) => s.user)
  const people = useLookupStore((s) => s.people)
  const designations = useLookupStore((s) => s.designations)

  return useMemo(() => {
    const seen = new Set<string>()
    const occupiedPosts = new Set<string>()
    const out: ReportRoleOption[] = []
    const push = (opt: ReportRoleOption) => {
      const k = opt.value.toLowerCase()
      if (seen.has(k)) return
      seen.add(k)
      out.push(opt)
    }

    people
      .filter((p) => p.id !== user?.id)
      .forEach((p) => {
        const post = p.jobRole?.trim() || p.designationName?.trim() || ''
        const name = p.name?.trim() || ''
        const phone = p.phone?.trim() || ''
        if (post) occupiedPosts.add(post.toLowerCase())
        const subtitleParts = [post, phone].filter(Boolean)
        const subtitle = subtitleParts.length ? subtitleParts.join(' · ') : undefined
        const valueParts = [post && name ? `${post} — ${name}` : name || post, phone].filter(Boolean)
        const value = valueParts.join(' · ')
        if (!value) return
        push({
          value,
          title: name || post,
          subtitle,
          search: `${name} ${post} ${phone}`.toLowerCase(),
        })
      })

    designations.forEach((d) => {
      const name = d.name?.trim()
      if (name && !occupiedPosts.has(name.toLowerCase())) {
        push({ value: name, title: name, search: name.toLowerCase() })
      }
    })
    return out
  }, [designations, people, user?.id])
}

function parseList(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(',')) {
    const s = part.trim()
    if (!s) continue
    const k = s.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(s)
  }
  return out
}

export function ReportsToField({
  label,
  value,
  onChange,
  required,
  placeholder,
  maxLength = 500,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  placeholder?: string
  maxLength?: number
}) {
  const { t } = useT()
  const options = useReportRoleOptions()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  const selected = useMemo(() => parseList(value), [value])
  const selectedKeys = useMemo(() => new Set(selected.map((s) => s.toLowerCase())), [selected])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  function commit(next: string[]) {
    const joined = next.join(', ')
    onChange(joined.length > maxLength ? joined.slice(0, maxLength) : joined)
  }

  function toggleItem(item: string) {
    const k = item.trim().toLowerCase()
    if (!k) return
    if (selectedKeys.has(k)) {
      commit(selected.filter((s) => s.toLowerCase() !== k))
    } else {
      commit([...selected, item.trim()])
    }
  }

  function addCustom() {
    const s = query.trim()
    if (!s) return
    if (!selectedKeys.has(s.toLowerCase())) {
      commit([...selected, s])
    }
    setQuery('')
  }

  const q = query.trim().toLowerCase()
  const matches = useMemo(
    () => (q ? options.filter((o) => o.search.includes(q)) : options),
    [q, options],
  )

  return (
    <div ref={ref} className="relative space-y-2">
      <div className="relative">
        <Input
          label={label}
          required={required && selected.length === 0}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim()) {
              e.preventDefault()
              addCustom()
            }
          }}
          leading={<Search className="h-4 w-4" aria-hidden />}
          placeholder={placeholder ?? t('Search by name, role or mobile')}
          maxLength={160}
          className="pr-9"
        />
        <button
          type="button"
          aria-label={t('Toggle existing roles')}
          onClick={() => setOpen((v) => !v)}
          className="absolute right-2.5 bottom-2.5 cursor-pointer rounded p-0.5 text-muted hover:text-fg"
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full border border-brand/35 bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand-strong"
            >
              <span>{item}</span>
              <button
                type="button"
                aria-label={t('Remove {item}', { item })}
                onClick={() => toggleItem(item)}
                className="cursor-pointer rounded-full p-0.5 hover:bg-brand/15"
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}

      {open && (matches.length > 0 || q.length > 0) && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute right-0 left-0 z-40 mt-1 max-h-60 overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg"
        >
          {matches.length > 0 && (
            <p className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-subtle uppercase">
              {t('Existing roles & people')}
            </p>
          )}
          {matches.map((o) => {
            const active = selectedKeys.has(o.value.toLowerCase())
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => toggleItem(o.value)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors hover:bg-surface-2',
                  active && 'bg-brand-soft text-brand-strong',
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className={cn('truncate text-sm font-semibold', active ? 'text-brand-strong' : 'text-fg')}>{o.title}</p>
                  {o.subtitle && <p className="truncate text-xs text-muted">{o.subtitle}</p>}
                </div>
                {active && <Check className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden />}
              </button>
            )
          })}
          {q.length > 0 && !matches.some((o) => o.value.toLowerCase() === q) && (
            <button
              type="button"
              onClick={addCustom}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-brand-strong transition-colors hover:bg-surface-2"
            >
              <span>{t('Add “{value}”', { value: query.trim() })}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
