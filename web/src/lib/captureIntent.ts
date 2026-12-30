export type CaptureTarget = 'meeting' | 'appointment'

const APPOINTMENT_RE = /\b(appointment|appointments|doctor(?:'s)?\s+visit|dentist\s+visit|check-?up\s+with)\b/i
const MEETING_RE =
  /\b(schedule|book|set\s+up|arrange|plan|organi[sz]e|fix|have|create)\b.{0,24}\b(meeting|sync|stand-?up)\b|\b(meeting|team\s+meeting|client\s+meeting)\s+(with|at|for|on|tomorrow|today|next|about|regarding)\b|\bmeeting\b/i

export function detectCaptureTarget(text: string): CaptureTarget | null {
  const clean = text.trim()
  if (clean.length < 4) return null
  if (APPOINTMENT_RE.test(clean)) return 'appointment'
  if (MEETING_RE.test(clean)) return 'meeting'
  return null
}

let pendingSourceTarget: CaptureTarget | null = null

export function setCaptureSourceTarget(target: CaptureTarget | null) {
  pendingSourceTarget = target
}

export function consumeCaptureSourceTarget(): CaptureTarget | null {
  const t = pendingSourceTarget
  pendingSourceTarget = null
  return t
}
