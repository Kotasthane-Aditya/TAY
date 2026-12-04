// Voice-input notices for the quick add (consent, unsupported browser, recorder errors, language detection).
// Part of the AI voice assistant surface: plain English like the other voice screens (see i18n/exclude.json).
import { AlertCircle, Info, RotateCcw } from 'lucide-react'
import { Badge, Button } from '@/components/ui/primitives'
import { AUTO_NEEDS_SERVER_MESSAGE } from '@/lib/voice/plan'
import { languageLabel } from '@/lib/voice/languages'
import type { useQuickVoice } from '@/features/expenses/useQuickVoice'

const PICK_CHOICES = ['mr-IN', 'hi-IN', 'en-IN'] as const

/** The shared hook words its errors for an expense; this page is about dates. */
export const forDate = (message: string) => message.replace(/\bthe expense\b/g, 'the date').replace(/what you spent/g, 'the date')

export function CelebrationVoiceNotices({ v, setVoiceLanguage }: { v: ReturnType<typeof useQuickVoice>; setVoiceLanguage: (code: string) => void }) {
  return (
    <>
      {v.micBlock === 'auto' && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
          <p className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {AUTO_NEEDS_SERVER_MESSAGE}
          </p>
          <div className="flex flex-wrap gap-2">
            {PICK_CHOICES.map((code) => (
              <Button key={code} type="button" size="sm" variant="secondary" onClick={() => setVoiceLanguage(code)}>
                {languageLabel(code)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {v.micBlock === 'unsupported' && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Voice recording isn’t supported in this browser. Type it instead.
        </p>
      )}
      {v.micBlock === 'no-dictation' && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Voice transcription isn’t available right now and this browser can’t dictate on its own. Type it instead.
        </p>
      )}
      {v.recorderError && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {v.recorderError.message}
        </p>
      )}
      {v.speechError && !v.recorderError && <p className="mt-1 text-xs text-warning">{v.speechError}</p>}
      {v.info && (
        <p className="mt-2 flex items-start gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {v.info}
        </p>
      )}
      {!v.transcribing && v.failure && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-danger/30 bg-danger-soft p-3" role="alert">
          <p className="flex items-start gap-2 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {forDate(v.failure.message)}
          </p>
          {v.failure.canRetry && v.canRetry && (
            <div>
              <Button type="button" size="sm" variant="secondary" onClick={v.retry} icon={<RotateCcw className="h-4 w-4" aria-hidden />}>
                Retry
              </Button>
            </div>
          )}
        </div>
      )}
      {!v.transcribing && v.notice && (
        <div className="mt-2 flex flex-col gap-2">
          {v.notice.detected && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <Badge tone="info">Detected: {languageLabel(v.notice.detected)}</Badge>
            </p>
          )}
          {v.notice.uncertain && (
            <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">
              <p>We couldn’t tell which language you spoke. Check the text, or transcribe the same recording again:</p>
              <div className="flex flex-wrap gap-2">
                {PICK_CHOICES.map((code) => (
                  <Button key={code} type="button" size="sm" variant="secondary" onClick={() => v.transcribeAs(code)}>
                    Transcribe as {languageLabel(code)}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {v.notice.suggested && !v.notice.uncertain && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
              <p>This sounds like {languageLabel(v.notice.suggested)}.</p>
              <Button type="button" size="sm" variant="secondary" onClick={() => v.transcribeAs(v.notice!.suggested!)}>
                Transcribe as {languageLabel(v.notice.suggested)}
              </Button>
            </div>
          )}
          {v.notice.incomplete && <p className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning">Part of the recording may be missing. Check the text.</p>}
        </div>
      )}
    </>
  )
}
