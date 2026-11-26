import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/format'
import { useT } from '@/i18n'

/** Compact multi-select dropdown with checkboxes. Empty selection = "All". */
export function MultiSelect({ label, options, value, onChange, className }: { label: string; options: { value: string; label: string; color?: string }[]; value: string[]; onChange: (v: string[]) => void; className?: string }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const summary = value.length === 0 ? t('All') : value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? t('1 selected')) : t('{count} selected', { count: value.length })

  return (
    <div ref={ref} className={cn('relative flex flex-col gap-1.5', className)}>
      <span id={`${id}-l`} className="text-sm font-medium text-fg">
        {label}
      </span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-l`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-left text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none"
      >
        <span className="truncate">{summary}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
      </button>
      {open && (
        <div role="listbox" aria-multiselectable aria-labelledby={`${id}-l`} className="absolute top-full z-30 mt-1 max-h-64 w-full min-w-48 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-pop)]">
          <button type="button" className="w-full rounded-md px-2 py-1.5 text-left text-xs text-brand-strong hover:bg-surface-2" onClick={() => onChange([])}>
            {t('Clear (all)')}</button>
          {options.map((o) => {
            const checked = value.includes(o.value)
            return (
              <label key={o.value} role="option" aria-selected={checked} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-surface-2">
                <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={checked} onChange={() => onChange(checked ? value.filter((v) => v !== o.value) : [...value, o.value])} />
                {o.color && <span className="h-2.5 w-2.5 rounded-full" style={{ background: o.color }} aria-hidden />}
                <span className="truncate">{o.label}</span>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}
