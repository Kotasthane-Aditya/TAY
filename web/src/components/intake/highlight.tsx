// Shared colour cycle linking a transcript span to its candidate card.
const TOKENS = ['--brand', '--info', '--success', '--warning', '--danger'] as const

export function candidateColor(index: number) {
  const token = TOKENS[index % TOKENS.length]
  return {
    /** Solid marker background. */
    solid: `var(${token})`,
    /** Readable text on the solid marker in both themes. */
    onSolid: token === '--brand' ? 'var(--brand-fg)' : 'var(--surface)',
    /** Tinted span background. */
    tint: `color-mix(in oklab, var(${token}) 16%, transparent)`,
    /** Stronger tint for the hovered / focused span. */
    tintStrong: `color-mix(in oklab, var(${token}) 34%, transparent)`,
  }
}

export function CandidateMarker({ index, className }: { index: number; className?: string }) {
  const c = candidateColor(index)
  return (
    <span
      aria-hidden
      className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] leading-none font-semibold ${className ?? ''}`}
      style={{ background: c.solid, color: c.onSolid }}
    >
      {index + 1}
    </span>
  )
}
