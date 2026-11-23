// Pure helpers for merging server transcripts into the user's editable text.

/**
 * Appends `next` to `current`. If this recording was transcribed before (`previous` is the text we inserted then)
 * and the user has not edited it away, it is replaced in place instead of duplicated (re-transcribe with another language).
 * A blank `next` never changes anything.
 */
export function mergeTranscript(current: string, previous: string | undefined, next: string): string {
  const add = next.trim()
  if (!add) return current
  if (previous) {
    const at = current.indexOf(previous)
    if (at >= 0) return `${current.slice(0, at)}${add}${current.slice(at + previous.length)}`.trim()
  }
  return `${current} ${add}`.trim()
}
