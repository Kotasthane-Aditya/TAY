// Translated copy of the task-form people picker (the original in components/intake/ belongs to the voice assistant area and is left untouched).
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, Users, X } from 'lucide-react'
import { Avatar } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { useT } from '@/i18n'
import { useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import type { Team } from '@/types/models'

export interface PickerPerson {
  id: string
  name: string
  email?: string
  avatarColor?: string
  active?: boolean
}

export interface AssigneePickerProps {
  value: string[]
  onChange: (ids: string[]) => void
  label?: string
  id?: string
  /** Defaults to the active people in the lookup store. */
  people?: PickerPerson[]
  /** Teams offered as one-click "add all members" chips. */
  teams?: Team[]
  hint?: string
  error?: string
  disabled?: boolean
  className?: string
}

/** Multi-select people picker (combobox + listbox) with optional team quick-add. */
export function AssigneePicker({ value, onChange, label, id, people, teams, hint, error, disabled, className }: AssigneePickerProps) {
  const { t } = useT()
  const heading = label ?? t('Assignees')
  const lookupPeople = useLookupStore((s) => s.people)
  const me = useAuthStore((s) => s.user?.id)
  const all: PickerPerson[] = useMemo(() => (people ?? lookupPeople).filter((p) => p.active !== false), [people, lookupPeople])
  const autoId = useId()
  const inputId = id ?? autoId
  const listId = `${inputId}-list`
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const blurTimer = useRef<number | null>(null)

  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all])
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all.filter((p) => !s || p.name.toLowerCase().includes(s) || p.email?.toLowerCase().includes(s)).slice(0, 50)
  }, [all, q])

  const toggle = (pid: string) => onChange(value.includes(pid) ? value.filter((x) => x !== pid) : [...value, pid])
  const addTeam = (team: Team) => onChange([...new Set([...value, ...team.memberIds.filter((m) => byId.has(m))])])

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, matches.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && matches[active]) {
        e.preventDefault()
        toggle(matches[active].id)
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    } else if (e.key === 'Backspace' && !q && value.length) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-sm font-medium text-fg">
        {heading}
      </label>
      {teams && teams.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label={t('Add a whole team')}>
          <span className="text-xs text-subtle">{t('Add team:')}</span>
          {teams.map((team) => (
            <button
              key={team.id}
              type="button"
              disabled={disabled}
              onClick={() => addTeam(team)}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted hover:border-border-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-brand"
            >
              <Users className="h-3 w-3" aria-hidden />
              {team.name}
              <span className="text-subtle">({team.memberIds.length})</span>
            </button>
          ))}
        </div>
      )}
      <div className="relative">
        <div
          className={cn(
            'flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-lg border bg-surface px-2 py-1.5 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-soft',
            error ? 'border-danger' : 'border-border',
            disabled && 'opacity-60',
          )}
        >
          <ul className="contents" aria-label={t('Selected assignees')}>
            {value.map((pid) => {
              const p = byId.get(pid)
              const name = p?.name ?? t('Unknown user')
              return (
                <li key={pid} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pe-1 ps-0.5 text-xs text-fg">
                  <Avatar name={name} color={p?.avatarColor} size={20} className="ring-0" />
                  {name}
                  {pid === me && <span className="text-subtle">{t('(you)')}</span>}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggle(pid)}
                    className="rounded-full p-0.5 text-subtle hover:bg-surface-3 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand"
                    aria-label={t('Remove {name}', { name })}
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
          <input
            id={inputId}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && matches[active] ? `${listId}-${matches[active].id}` : undefined}
            aria-invalid={!!error || undefined}
            disabled={disabled}
            value={q}
            placeholder={value.length ? t('Add more…') : t('Search people…')}
            onChange={(e) => {
              setQ(e.target.value)
              setOpen(true)
              setActive(0)
            }}
            onFocus={() => {
              if (blurTimer.current) window.clearTimeout(blurTimer.current)
              setOpen(true)
            }}
            onBlur={() => {
              blurTimer.current = window.setTimeout(() => setOpen(false), 150)
            }}
            onKeyDown={onKeyDown}
            className="min-w-28 flex-1 bg-transparent px-1 text-sm text-fg placeholder:text-subtle focus:outline-none"
          />
        </div>
        {open && !disabled && (
          <ul
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={heading}
            className="scroll-thin absolute inset-x-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-pop)]"
          >
            {matches.length === 0 && <li className="px-3 py-2 text-sm text-subtle">{t('No people match “{q}”', { q })}</li>}
            {matches.map((p, i) => {
              const selected = value.includes(p.id)
              return (
                <li
                  key={p.id}
                  id={`${listId}-${p.id}`}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle(p.id)}
                  onMouseEnter={() => setActive(i)}
                  className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm', i === active ? 'bg-surface-2' : '')}
                >
                  <Avatar name={p.name} color={p.avatarColor} size={24} className="ring-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-fg">
                      {p.name}
                      {p.id === me && <span className="text-subtle"> {t('(you)')}</span>}
                    </span>
                    {p.email && <span className="block truncate text-xs text-subtle">{p.email}</span>}
                  </span>
                  {selected && <Check className="h-4 w-4 text-brand" aria-hidden />}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-subtle">{hint}</p>
      ) : null}
    </div>
  )
}
