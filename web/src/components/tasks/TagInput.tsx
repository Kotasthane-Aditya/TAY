// Translated copy of the plain task-form tag editor (the original in components/intake/ belongs to the voice assistant area and is left untouched).
import { useId, useState, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/format'
import { useT } from '@/i18n'

export interface TagInputProps {
  value: string[]
  onChange: (tags: string[]) => void
  /** Visible label. Omit only when you render your own <label htmlFor={id}>. */
  label?: string
  id?: string
  placeholder?: string
  hint?: string
  maxTags?: number
  disabled?: boolean
  className?: string
  /** Normalises a raw tag before it is added (default: trim + lowercase, spaces to dashes). */
  normalize?: (raw: string) => string
}

const defaultNormalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-').replace(/^#/, '')

/** Chip editor: Enter or comma adds, Backspace on an empty field removes the last chip. */
export function TagInput({ value, onChange, label, id, placeholder, hint, maxTags = 20, disabled, className, normalize = defaultNormalize }: TagInputProps) {
  const { t } = useT()
  const autoId = useId()
  const inputId = id ?? autoId
  const hintId = `${inputId}-hint`
  const [draft, setDraft] = useState('')

  const add = (raw: string) => {
    const parts = raw.split(',').map(normalize).filter(Boolean)
    if (!parts.length) return
    const next = [...value]
    for (const p of parts) if (!next.includes(p) && next.length < maxTags) next.push(p)
    if (next.length !== value.length) onChange(next)
    setDraft('')
  }

  const remove = (tag: string) => onChange(value.filter((x) => x !== tag))

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      if (draft.trim()) {
        e.preventDefault()
        add(draft)
      } else if (e.key === ',') e.preventDefault()
    } else if (e.key === 'Backspace' && !draft && value.length) {
      e.preventDefault()
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-fg">
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1.5 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-soft',
          disabled && 'opacity-60',
        )}
      >
        <ul className="contents" aria-label={t('Selected tags')}>
          {value.map((tag) => (
            <li key={tag} className="inline-flex items-center gap-1 rounded-full bg-brand-soft py-0.5 pe-1 ps-2.5 text-xs font-medium text-brand-strong">
              #{tag}
              <button
                type="button"
                disabled={disabled}
                onClick={() => remove(tag)}
                className="rounded-full p-0.5 hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand"
                aria-label={t('Remove tag {tag}', { tag })}
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <input
          id={inputId}
          value={draft}
          disabled={disabled || value.length >= maxTags}
          onChange={(e) => {
            const v = e.target.value
            if (v.includes(',')) add(v)
            else setDraft(v)
          }}
          onKeyDown={onKeyDown}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={value.length ? '' : (placeholder ?? t('Add a tag…'))}
          aria-describedby={hintId}
          className="min-w-24 flex-1 bg-transparent px-1 text-sm text-fg placeholder:text-subtle focus:outline-none"
        />
      </div>
      <p id={hintId} className={cn('text-xs text-subtle', !hint && 'sr-only')}>
        {hint ?? t('Press Enter or comma to add a tag. Backspace removes the last tag.')}
      </p>
    </div>
  )
}
