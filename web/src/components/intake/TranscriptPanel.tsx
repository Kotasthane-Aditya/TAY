import { Fragment, useMemo } from 'react'
import { cn } from '@/lib/format'
import { candidateColor, CandidateMarker } from './highlight'

interface Span {
  start: number
  end: number
  kind: 'candidate' | 'discarded'
  index: number
  id?: string
}

function findRange(haystack: string, needle: string, from: number) {
  const h = haystack.toLowerCase()
  const n = needle.trim().toLowerCase()
  if (!n) return -1
  const i = h.indexOf(n, from)
  return i >= 0 ? i : h.indexOf(n)
}

function overlaps(spans: Span[], s: number, e: number) {
  return spans.some((x) => s < x.end && e > x.start)
}

export interface TranscriptPanelProps {
  transcript: string
  candidates: { candidateId: string; sourceText: string; include?: boolean }[]
  discardedText?: string
  activeId?: string
  onActivate?: (id: string | undefined) => void
}

/** Full transcript with each candidate's source slice tinted to match its card. */
export function TranscriptPanel({ transcript, candidates, discardedText, activeId, onActivate }: TranscriptPanelProps) {
  const { spans, discardedInline } = useMemo(() => {
    const out: Span[] = []
    let cursor = 0
    candidates.forEach((c, index) => {
      const start = findRange(transcript, c.sourceText, cursor)
      if (start < 0) return
      const end = start + c.sourceText.trim().length
      if (overlaps(out, start, end)) return
      out.push({ start, end, kind: 'candidate', index, id: c.candidateId })
      cursor = end
    })
    let inline = false
    if (discardedText?.trim()) {
      // The service may join several ignored fragments; place each one we can find.
      const pieces = [discardedText, ...discardedText.split(/(?<=[.!?,])\s+|\s{2,}/)].map((p) => p.trim()).filter(Boolean)
      for (const p of pieces) {
        const s = findRange(transcript, p, 0)
        if (s >= 0 && !overlaps(out, s, s + p.length)) {
          out.push({ start: s, end: s + p.length, kind: 'discarded', index: -1 })
          inline = true
          if (p === discardedText.trim()) break
        }
      }
    }
    out.sort((a, b) => a.start - b.start)
    return { spans: out, discardedInline: inline }
  }, [transcript, candidates, discardedText])

  const parts: React.ReactNode[] = []
  let pos = 0
  spans.forEach((s, k) => {
    if (s.start > pos) parts.push(<Fragment key={`t${k}`}>{transcript.slice(pos, s.start)}</Fragment>)
    const text = transcript.slice(s.start, s.end)
    if (s.kind === 'discarded') {
      parts.push(
        <span key={`d${k}`} className="rounded px-0.5 text-subtle line-through" title="Ignored as small talk">
          {text}
          <span className="sr-only"> (ignored as small talk)</span>
        </span>,
      )
    } else {
      const color = candidateColor(s.index)
      const active = activeId === s.id
      const excluded = candidates[s.index]?.include === false
      parts.push(
        <mark
          key={`c${k}`}
          onMouseEnter={() => onActivate?.(s.id)}
          onMouseLeave={() => onActivate?.(undefined)}
          className={cn('rounded px-0.5 text-fg transition-[background-color,box-shadow] [box-decoration-break:clone]', active && 'ring-2', excluded && 'opacity-50')}
          style={{ background: active ? color.tintStrong : color.tint, ['--tw-ring-color' as string]: color.solid }}
        >
          <CandidateMarker index={s.index} className="mr-1 align-[1px]" />
          <span className="sr-only">Task {s.index + 1}: </span>
          {text}
        </mark>,
      )
    }
    pos = s.end
  })
  if (pos < transcript.length) parts.push(<Fragment key="tail">{transcript.slice(pos)}</Fragment>)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-7 whitespace-pre-wrap text-muted">{transcript ? parts : <span className="text-subtle italic">No transcript</span>}</p>
      {discardedText && (
        <div className="flex flex-col gap-1 border-t border-border pt-3 text-xs">
          <span className="font-medium text-subtle">Ignored as small talk</span>
          {!discardedInline && <span className="text-subtle line-through">{discardedText}</span>}
        </div>
      )}
      {candidates.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs text-subtle" aria-label="Legend">
          {candidates.map((c, i) => (
            <li key={c.candidateId} className="inline-flex items-center gap-1">
              <CandidateMarker index={i} /> Task {i + 1}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
