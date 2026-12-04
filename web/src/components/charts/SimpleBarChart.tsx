import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtNum, shortLabel } from '@/lib/stats'
import { axisProps, tooltipStyle, type Series } from './ChartCard'

/**
 * Bar chart for categorical data. Pass several `series` for grouped (or `stacked`) bars, or one
 * series plus `colorKey` to colour each bar from a field on the row (e.g. category colours).
 */
export function SimpleBarChart<T extends object>({
  data,
  xKey,
  series,
  colorKey,
  layout = 'horizontal',
  stacked,
  yFormatter,
  valueFormatter,
  allowDecimals = false,
}: {
  data: T[]
  xKey: keyof T & string
  series: Series[]
  colorKey?: keyof T & string
  layout?: 'horizontal' | 'vertical'
  stacked?: boolean
  /** Formats the value axis and the tooltip values. */
  yFormatter?: (v: number) => string
  /** Formats tooltip values (defaults to `yFormatter`). */
  valueFormatter?: (v: number) => string
  allowDecimals?: boolean
}) {
  const vertical = layout === 'vertical'
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout={vertical ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={vertical} horizontal={!vertical} />
        {vertical ? <XAxis type="number" {...axisProps} allowDecimals={allowDecimals} tickFormatter={yFormatter ?? fmtNum} /> : <XAxis dataKey={xKey as string} {...axisProps} interval={0} tickFormatter={(v: string) => shortLabel(String(v), 12)} />}
        {vertical ? <YAxis type="category" dataKey={xKey as string} {...axisProps} width={104} interval={0} tickFormatter={(v: string) => shortLabel(String(v), 30)} /> : <YAxis {...axisProps} allowDecimals={allowDecimals} width={yFormatter ? 44 : 40} tickFormatter={yFormatter ?? fmtNum} />}
        <Tooltip {...tooltipStyle} cursor={{ fill: 'var(--surface-2)' }} formatter={(v) => (typeof v === 'number' ? (valueFormatter ?? yFormatter ?? fmtNum)(v) : String(v))} />
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={stacked ? 0 : 4} stackId={stacked ? 'a' : undefined} maxBarSize={36}>
            {colorKey && data.map((row, i) => <Cell key={i} fill={String((row as Record<string, unknown>)[colorKey] ?? s.color)} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
