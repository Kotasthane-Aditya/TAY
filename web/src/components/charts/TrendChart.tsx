import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtNum } from '@/lib/stats'
import { axisProps, tooltipStyle, type Series } from './ChartCard'

/** Time-series chart (area or line) for one or more numeric series. Straight segments: one value per bucket, nothing is implied between two buckets. */
export function TrendChart<T extends object>({
  data,
  xKey,
  series,
  kind = 'area',
  xFormatter,
  yFormatter,
  valueFormatter,
  allowDecimals = false,
}: {
  data: T[]
  xKey: keyof T & string
  series: Series[]
  kind?: 'area' | 'line'
  xFormatter?: (v: string) => string
  yFormatter?: (v: number) => string
  /** Formats tooltip values (defaults to `yFormatter`; use it when the axis text is abbreviated). */
  valueFormatter?: (v: number) => string
  /** Whole-number ticks suit counts; money axes need fractions (ticks of 0.25, 0.5 ...). */
  allowDecimals?: boolean
}) {
  const margin = { top: 8, right: 8, left: 0, bottom: 0 }
  const fmtX = xFormatter ? (v: unknown) => xFormatter(String(v)) : undefined
  const children = [
    <CartesianGrid key="g" stroke="var(--border)" strokeDasharray="3 3" vertical={false} />,
    <XAxis key="x" dataKey={xKey as string} {...axisProps} tickFormatter={fmtX} minTickGap={16} />,
    <YAxis key="y" {...axisProps} allowDecimals={allowDecimals} width={yFormatter ? 48 : 36} tickFormatter={yFormatter ?? fmtNum} />,
    <Tooltip key="t" {...tooltipStyle} labelFormatter={(l) => (xFormatter ? xFormatter(String(l)) : String(l))} formatter={(v) => (typeof v === 'number' ? (valueFormatter ?? yFormatter ?? fmtNum)(v) : String(v))} />,
  ]
  return (
    <ResponsiveContainer width="100%" height="100%">
      {kind === 'area' ? (
        <AreaChart data={data} margin={margin}>
          {children}
          {series.map((s) => (
            <Area key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} fillOpacity={0.15} strokeWidth={2} />
          ))}
        </AreaChart>
      ) : (
        <LineChart data={data} margin={margin}>
          {children}
          {series.map((s) => (
            <Line key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
          ))}
        </LineChart>
      )}
    </ResponsiveContainer>
  )
}
