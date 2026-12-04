// Shared helpers for the admin portal screens (chart theme, error helpers, exports).
import type { CSSProperties, ReactNode } from 'react'
import { ApiError } from '@/api/http'
import { Card, CardHeader } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { t } from '@/i18n'

// ---------- Errors ----------

export function errorFields(e: unknown): Record<string, string> {
  return e instanceof ApiError && e.fields ? e.fields : {}
}

/** Text for an error shown to the user, in the interface language (server messages are translated when known, else shown as sent). */
export function errorMessage(e: unknown, fallback = 'Something went wrong') {
  return t(e instanceof Error && e.message ? e.message : fallback)
}

// ---------- Chart theme (recharts) ----------

export const axisTick = { fill: 'var(--subtle)', fontSize: 12 }
export const gridStroke = 'var(--border)'
export const tooltipStyle: CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  color: 'var(--fg)',
  fontSize: 12,
}
export const tooltipLabelStyle: CSSProperties = { color: 'var(--fg)', fontWeight: 600 }
export const tooltipItemStyle: CSSProperties = { color: 'var(--fg)' }
export const cursorFill = { fill: 'var(--surface-2)' }

export const PRIORITY_COLOR = { high: 'var(--danger)', medium: 'var(--warning)', low: 'var(--info)' } as const

/** Card wrapping a chart with an accessible text summary. */
export function ChartCard({ title, subtitle, summary, children, action, className }: { title: ReactNode; subtitle?: ReactNode; summary: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader title={title} subtitle={subtitle} action={action} />
      <figure className="flex-1 p-4" aria-label={typeof title === 'string' ? title : undefined}>
        <div aria-hidden>{children}</div>
        <figcaption className="mt-2 text-xs text-subtle">{summary}</figcaption>
      </figure>
    </Card>
  )
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

// ---------- Formatting ----------

export function fmtHours(h: number, tr: (key: string, vars?: Record<string, string | number>) => string = t) {
  if (!h) return '—'
  if (h > 48) return tr('{value} days', { value: (h / 24).toFixed(1) })
  return tr('{value} h', { value: h.toFixed(h < 10 ? 1 : 0) })
}

export const pct = (n: number) => `${Math.round(n)}%`

/** yyyymmdd for export filenames */
export function stamp(d = new Date()) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}

// ---------- Exports ----------

export type SheetRows = (string | number | boolean | null | undefined)[][] | Record<string, unknown>[]

/** Writes a workbook with the given sheets. SheetJS is lazy-loaded on demand. */
export async function downloadWorkbook(filename: string, sheets: { name: string; rows: SheetRows; widths?: number[] }[], bookType: 'xlsx' | 'csv' = 'xlsx') {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws = Array.isArray(s.rows[0]) || s.rows.length === 0 ? XLSX.utils.aoa_to_sheet(s.rows as unknown[][]) : XLSX.utils.json_to_sheet(s.rows as Record<string, unknown>[])
    if (s.widths) ws['!cols'] = s.widths.map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31))
  }
  XLSX.writeFile(wb, filename, { bookType })
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
