import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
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
    const out: string[] = []
    const add = (raw?: string) => {
      const s = raw?.trim()
      if (!s) return
      const k = s.toLowerCase()
      if (seen.has(k)) return
      seen.add(k)
      out.push(s)
    }
    designations.forEach((d) => add(d.name))
    people.filter((p) => p.id !== user?.id).forEach((p) => add(p.jobRole))
    people.filter((p) => p.id !== user?.id).forEach((p) => add(p.designationName))
    people.filter((p) => p.id !== user?.id).forEach((p) => add(p.name))
    return out
  }, [designations, people, user?.id])
}

export function ReportsToField({
  label,
  value,
  onChange,
  required,
  placeholder,
  maxLength = 160,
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
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const q = value.trim().toLowerCase()
  const matches = useMemo(
    () => (q ? suggestions.filter((s) => s.toLowerCase().includes(q)) : suggestions),
    [q, suggestions],
  )

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Input
          label={label}
          required={required}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value)
            setOpen(true)
          }}
          placeholder={placeholder}
          maxLength={maxLength}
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
      {open && (matches.length > 0 || q.length > 0) && (
        <div
          role="listbox"
          className="absolute right-0 left-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg"
        >
          {matches.length > 0 && (
            <p className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-subtle uppercase">
              {t('Existing roles & people')}
            </p>
          )}
          {matches.map((s) => {
            const active = s.toLowerCase() === q
            return (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(s)
                  setOpen(false)
                }}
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
              onClick={() => setOpen(false)}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-brand-strong transition-colors hover:bg-surface-2"
            >
              <span>{t('Use “{value}”', { value: value.trim() })}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
