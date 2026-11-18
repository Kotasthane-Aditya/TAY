import type { ReactNode } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { tooltipStyle } from './ChartCard'

export interface DonutSlice {
  name: string
  value: number
  color: string
}

/** Donut chart with an optional centre label. Empty data renders a neutral ring. */
export function StatusDonut({ data, center, centerLabel }: { data: DonutSlice[]; center?: ReactNode; centerLabel?: string }) {
  const total = data.reduce((a, b) => a + b.value, 0)
  const slices = total ? data.filter((d) => d.value > 0) : [{ name: 'No data', value: 1, color: 'var(--surface-3)' }]
  return (
    <div className="relative h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={total ? 2 : 0} stroke="var(--surface)" strokeWidth={2} isAnimationActive={false}>
            {slices.map((s) => (
              <Cell key={s.name} fill={s.color} />
            ))}
          </Pie>
          {total > 0 && <Tooltip {...tooltipStyle} />}
        </PieChart>
      </ResponsiveContainer>
      {(center !== undefined || centerLabel) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          {center !== undefined && <span className="text-2xl font-semibold text-fg tabular-nums">{center}</span>}
          {centerLabel && <span className="text-xs text-subtle">{centerLabel}</span>}
        </div>
      )}
    </div>
  )
}
