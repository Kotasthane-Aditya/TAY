import type { ReactNode } from 'react'
import { Card, CardHeader } from '@/components/ui/primitives'
import { cn } from '@/lib/format'

/** Card wrapper for a chart. `summary` is announced to screen readers in place of the visual chart. */
export function ChartCard({
  title,
  subtitle,
  summary,
  action,
  children,
  footer,
  className,
  height = 240,
}: {
  title: ReactNode
  subtitle?: ReactNode
  summary: string
  action?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
  height?: number
}) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader title={title} subtitle={subtitle} action={action} />
      <figure className="m-0 px-3 pt-3 pb-3" aria-label={summary}>
        <div style={{ height }} aria-hidden>
          {children}
        </div>
        {footer}
        <figcaption className="sr-only">{summary}</figcaption>
      </figure>
    </Card>
  )
}

export const tooltipStyle = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--fg)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'var(--fg)', fontWeight: 600 },
  itemStyle: { color: 'var(--fg)' },
} as const

export const axisProps = {
  tick: { fill: 'var(--subtle)', fontSize: 11 },
  axisLine: { stroke: 'var(--border)' },
  tickLine: false,
} as const

export interface Series {
  key: string
  label: string
  color: string
}

/** Small legend rendered as HTML so it themes correctly and wraps on mobile. */
export function ChartLegend({ items }: { items: { label: string; color: string; value?: ReactNode }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-2 pt-2 text-xs text-muted">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
          {i.value !== undefined && <span className="font-medium text-fg tabular-nums">{typeof i.value === 'number' ? i.value.toLocaleString('en-IN') : i.value}</span>}
        </li>
      ))}
    </ul>
  )
}
