import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { Input } from './primitives'
import { cn } from '@/lib/format'
import { useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useT } from '@/i18n'

export function useReportRoleSuggestions(): string[] {
  const user = useAuthStore((s) => s.user)
  const people = useLookupStore((s) => s.people)
  const designations = useLookupStore((s) => s.designations)

  return useMemo(() => {
    const seen = new Set<string>()
    const occupiedPosts = new Set<string>()
    const out: string[] = []
    const add = (raw?: string) => {
      const s = raw?.trim()
      if (!s) return
      const k = s.toLowerCase()
      if (seen.has(k)) return
      seen.add(k)
      out.push(s)
    }
    people
      .filter((p) => p.id !== user?.id)
      .forEach((p) => {
        const post = p.jobRole?.trim() || p.designationName?.trim()
        const name = p.name?.trim()
        if (post && name) {
          occupiedPosts.add(post.toLowerCase())
          add(`${post} — ${name}`)
        } else if (post) {
          occupiedPosts.add(post.toLowerCase())
          add(post)
        } else {
          add(name)
        }
      })
    designations.forEach((d) => {
      const name = d.name?.trim()
      if (name && !occupiedPosts.has(name.toLowerCase())) add(name)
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
  const suggestions = useReportRoleSuggestions()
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
    () => (q ? suggestions.filter((s) => s.toLowerCase().includes(q)) : suggestions),
    [q, suggestions],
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
          placeholder={placeholder}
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
          className="absolute right-0 left-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg"
        >
          {matches.length > 0 && (
            <p className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-subtle uppercase">
              {t('Existing roles & people')}
            </p>
          )}
          {matches.map((s) => {
            const active = selectedKeys.has(s.toLowerCase())
            return (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => toggleItem(s)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-surface-2',
                  active && 'bg-brand-soft text-brand-strong font-medium',
                )}
              >
                <span className="truncate">{s}</span>
                {active && <Check className="h-4 w-4 shrink-0" aria-hidden />}
              </button>
            )
          })}
          {q.length > 0 && !matches.some((s) => s.toLowerCase() === q) && (
            <button
              type="button"
              onClick={addCustom}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-brand-strong transition-colors hover:bg-surface-2"
            >
              <span>{t('Add “{value}”', { value: query.trim() })}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
