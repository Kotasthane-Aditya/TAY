// User-facing messages for the server speech pipeline, shared by the Capture page and the Accounts quick add.
// Pure (no React): `what` is how the page names its content ("your tasks", "the expense").

export const MAX_RECORDING_MS = 120_000

export type TranscribeFailureKind = 'consent' | 'quota' | 'rate-limited' | 'language' | 'invalid' | 'unavailable'

export interface TranscribeFailure {
  kind: TranscribeFailureKind
  message: string
  /** Retrying the same recording may help. */
  canRetry: boolean
}

interface ErrLike {
  code?: string
  status?: number
  message?: string
  fields?: Record<string, string>
}

export const noSpeechMessage = (what: string) => `No speech was detected in that recording. Try again closer to the microphone, or type ${what}.`
export const nothingRecordedMessage = (what: string) => `Nothing was recorded. Try again, or type ${what}.`
export const offlineTranscribeMessage = (what: string) => `You’re offline, so the recording can’t be transcribed yet. Retry when you’re back online, or type ${what}.`
export const consentDeclinedMessage = (what: string) => `Voice transcription is off, so the recording can’t be transcribed. Type ${what}, or pick a language to dictate on this device.`
export const TOO_LONG_INFO = 'Recording stopped automatically at the 2-minute limit. Record the rest separately; it will be added to the text.'

/** Maps an /ai/transcribe error to the message shown to the user (contract §2). */
export function classifyTranscribeError(err: unknown, what: string): TranscribeFailure {
  const e = (err ?? {}) as ErrLike
  if (e.code === 'SPEECH_CONSENT_REQUIRED') return { kind: 'consent', message: 'Voice transcription needs your permission first. Your recording is kept.', canRetry: false }
  if (e.code === 'SPEECH_QUOTA_EXCEEDED')
    return { kind: 'quota', message: `You’ve reached this month’s voice transcription limit. Type ${what}, or pick English, हिन्दी or मराठी to dictate on this device.`, canRetry: false }
  if (e.code === 'RATE_LIMITED') return { kind: 'rate-limited', message: 'Too many recordings in a short time. Wait a moment, then retry.', canRetry: true }
  if (e.status === 422) {
    return e.fields?.language
      ? { kind: 'language', message: 'That language can’t be transcribed by the server. Pick another language, or dictate on this device.', canRetry: false }
      : { kind: 'invalid', message: `${e.message || 'We couldn’t use that recording.'} Record again, or type ${what}.`, canRetry: false }
  }
  return { kind: 'unavailable', message: `Transcription isn’t available right now. Your recording is kept — retry, or type ${what} instead.`, canRetry: true }
}
