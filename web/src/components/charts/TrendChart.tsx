import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axisProps, tooltipStyle, type Series } from './ChartCard'

/** Time-series chart (area or line) for one or more numeric series. */
export function TrendChart<T extends object>({
  data,
  xKey,
  series,
  kind = 'area',
  xFormatter,
  yFormatter,
}: {
  data: T[]
  xKey: keyof T & string
  series: Series[]
  kind?: 'area' | 'line'
  xFormatter?: (v: string) => string
  yFormatter?: (v: number) => string
}) {
  const margin = { top: 8, right: 8, left: 0, bottom: 0 }
  const fmtX = xFormatter ? (v: unknown) => xFormatter(String(v)) : undefined
  const children = [
    <CartesianGrid key="g" stroke="var(--border)" strokeDasharray="3 3" vertical={false} />,
    <XAxis key="x" dataKey={xKey as string} {...axisProps} tickFormatter={fmtX} minTickGap={16} />,
    <YAxis key="y" {...axisProps} allowDecimals={false} width={36} tickFormatter={yFormatter} />,
    <Tooltip key="t" {...tooltipStyle} labelFormatter={(l) => (xFormatter ? xFormatter(String(l)) : String(l))} />,
  ]
  return (
    <ResponsiveContainer width="100%" height="100%">
      {kind === 'area' ? (
        <AreaChart data={data} margin={margin}>
          {children}
          {series.map((s) => (
            <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} fillOpacity={0.15} strokeWidth={2} />
          ))}
        </AreaChart>
      ) : (
        <LineChart data={data} margin={margin}>
          {children}
          {series.map((s) => (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
          ))}
        </LineChart>
      )}
    </ResponsiveContainer>
  )
}
