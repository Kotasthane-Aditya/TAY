// The assistant box on the New task page = smart capture. Type or dictate anything, in any language: a task, an expense, income,
// a birthday or an anniversary. One task alone fills the form below (review it, press Save); anything else goes to the review
// screen first, so the user always checks before something is saved. Same one-line box and voice pipeline as the Accounts quick
// add and the Assign page. Plain English like the other voice surfaces (see i18n/exclude.json).
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { AlertCircle, Mic, Paperclip, Sparkles, Square } from 'lucide-react'
import type * as C from '@/api/contracts'
import { ApiError } from '@/api/http'
import { aiApi } from '@/api/services'
import { CaptureChips } from '@/components/intake/CaptureChips'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Button, Card, Spinner } from '@/components/ui/primitives'
import { CelebrationVoiceNotices } from '@/features/celebrations/CelebrationVoiceNotices'
import { useQuickVoice } from '@/features/expenses/useQuickVoice'
import { cn } from '@/lib/format'
import { BOX_HINT, captureCounts, filledFieldNames, formFillOf, NOTHING_FOUND_MESSAGE, routeOfExtraction, type CaptureCounts, type FormFill } from '@/lib/smartCapture'
import { AUTO, DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, SERVER_LANGUAGE_OPTIONS } from '@/lib/voice/languages'
import { AUTO_NEEDS_SERVER_MESSAGE } from '@/lib/voice/plan'
import { useAuthStore } from '@/store/authStore'
import { useIntakeStore } from '@/store/intakeStore'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** An outage, the network or the limits: the built-in rules take over. Anything else (a validation error) is shown. */
const fallsBack = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status === 429 || e.status >= 500 || e.code === 'NETWORK' || e.code === 'OFFLINE' || e.code === 'AI_UNAVAILABLE'

/** Which form fields were just filled, for the success note. `basicRules`: read by the rules in this browser, not the AI. */
export interface SmartFill {
  fill: FormFill
  basicRules: boolean
}

export function SmartCaptureBox({ onFill }: { onFill: (fill: SmartFill) => void }) {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const org = useAuthStore((s) => s.organization)
  const online = useSyncStore((s) => s.online)
  const categories = useLookupStore((s) => s.categories)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [result, setResult] = useState<{ counts: CaptureCounts; filled: string[]; basicRules: boolean }>()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const v = useQuickVoice({ setText, profileLanguage: user?.language, what: 'the task' })
  const { voiceLanguage } = v
  const micTitle = v.micBlock === 'checking' ? 'Checking voice input…' : v.micBlock === 'auto' ? AUTO_NEEDS_SERVER_MESSAGE : v.micBlock ? 'Voice input isn’t available here' : undefined
  const micDisabled = !v.active && (!!v.micBlock || v.transcribing)

  useEffect(() => {
    const field = inputRef.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${Math.max(field.scrollHeight, 44)}px`
  }, [text])

  async function capture() {
    const said = text.trim()
    if (said.length < 3) {
      setMessage('Type or say something first, e.g. “Send the report to Priya by Friday”, “Spent 450 on a cab” or “Remind me on 31 Dec to wish Aditya happy birthday”.')
      inputRef.current?.focus()
      return
    }
    if (v.active) v.onMicClick()
    setBusy(true)
    setMessage(undefined)
    setResult(undefined)
    const source = v.usedVoice ? 'voice' : 'text'
    const req: C.ExtractRequest = {
      text: said,
      language: v.parseLanguage,
      timezone: user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      referenceTime: new Date().toISOString(),
      source,
      multi: true,
    }
    try {
      let extraction: C.ExtractResponse | undefined
      let basicRules = false
      if (online) {
        try {
          extraction = await aiApi.extract(req)
        } catch (e) {
          if (!fallsBack(e)) throw e
        }
      }
      if (!extraction) {
        // Offline or the AI is down: the same built-in rules the server falls back to, loaded on demand.
        const { extract } = await import('@/api/mock/nlp')
        extraction = extract(req, categories, org?.currency ?? 'INR')
        basicRules = true
      }
      const route = routeOfExtraction(extraction)
      if (route === 'none') {
        // Friendly message; the text stays so it can be edited and tried again.
        setMessage(NOTHING_FOUND_MESSAGE)
        inputRef.current?.focus()
        return
      }
      if (route === 'review') {
        // Anything but one lone task: the user checks it on the review screen before anything is saved.
        useIntakeStore.getState().applyExtraction(said, extraction, source, { local: basicRules })
        v.reset()
        setText('')
        navigate('/app/capture/review')
        return
      }
      const fill = formFillOf(extraction.candidates[0])
      v.reset()
      setText('')
      setResult({ counts: captureCounts({ tasks: 1, money: [], dates: [] }), filled: filledFieldNames(fill), basicRules })
      onFill({ fill, basicRules })
    } catch (e) {
      setMessage((e as Error).message || 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const note = !v.micBlock && v.plan.mode === 'consent-needed' ? 'Voice transcription needs your permission. You’ll be asked when you tap the microphone.' : undefined

  return (
    <Card className="mb-4 p-3 sm:p-4" data-testid="smart-capture">
      {/* A div, not a <form>: the New task form sits right below and Enter must not submit it. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <label htmlFor="smart-capture-input" className="sr-only">
          Tell the assistant what to capture
        </label>
        <div className="relative flex-1">
          <textarea
            ref={inputRef}
            id="smart-capture-input"
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setMessage(undefined)
            }}
            placeholder="Type or speak what you want to add..."
            autoComplete="off"
            maxLength={500}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (!busy && !v.active && !v.transcribing) void capture()
              }
            }}
            aria-describedby="smart-capture-hint"
            className={cn(
              'min-h-11 w-full resize-none overflow-y-hidden rounded-lg border border-border bg-surface py-2.5 pl-3 text-sm leading-5 text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none',
              v.recording ? 'pr-24' : 'pr-12',
            )}
          />
          {v.recording && (
            <span className="absolute top-2 right-11 font-mono text-xs text-danger tabular-nums" aria-label={`Recording ${mmss(v.elapsedMs)}`}>
              {mmss(v.elapsedMs)}
            </span>
          )}
          <button
            type="button"
            onClick={v.onMicClick}
            disabled={micDisabled}
            aria-pressed={v.active}
            aria-label={v.recording ? 'Stop recording' : v.dictating ? 'Stop dictation' : v.transcribing ? 'Transcribing' : 'Dictate'}
            title={micTitle}
            className={cn(
              'absolute top-1.5 right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50',
              v.active ? 'animate-pulse bg-danger text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {v.transcribing ? <Spinner label="Transcribing your recording" /> : v.active ? <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
          </button>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="audio/*,.m4a,.amr,.opus,.webm,.ogg,.wav,.mp3,.aac,.flac,.aiff,.wma"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setUploadBusy(true)
              setMessage(undefined)
              try {
                await v.transcribeUpload(file)
                setResult(undefined)
              } catch (err) {
                setMessage((err as Error)?.message || 'The audio could not be uploaded. Try a supported audio format or type instead.')
              } finally {
                setUploadBusy(false)
              }
            }}
          />
          <Button
            type="button"
            variant="secondary"
            className="h-11 w-11 px-0"
            disabled={busy || uploadBusy || v.active || v.transcribing}
            onClick={() => fileRef.current?.click()}
            icon={<Paperclip className="h-4 w-4" aria-hidden />}
            title="Upload an audio file"
          >
            <span className="sr-only">Upload audio</span>
          </Button>
          <select
            aria-label="Voice language"
            value={voiceLanguage}
            disabled={v.active || v.transcribing}
            onChange={(e) => v.setVoiceLanguage(e.target.value)}
            className="h-11 w-[5.5rem] min-w-0 shrink-0 rounded-lg border border-border bg-surface px-2 text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none disabled:opacity-50"
          >
            {SERVER_LANGUAGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.value === AUTO ? 'Auto' : o.label}
              </option>
            ))}
            <optgroup label={DEVICE_ONLY_GROUP_LABEL}>
              {DEVICE_ONLY_LANGUAGE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          </select>
          <Button type="button" onClick={() => void capture()} className="h-11 min-w-0 flex-1 px-3 sm:flex-none sm:px-4" loading={busy} disabled={busy || v.active || v.transcribing} icon={<Sparkles className="h-4 w-4" aria-hidden />}>
            Capture
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-11 min-w-0 flex-1 px-3 sm:flex-none sm:px-4"
            disabled={busy || (!text && !result)}
            onClick={() => {
              v.reset()
              setText('')
              setMessage(undefined)
              setResult(undefined)
            }}
          >
            Clear
          </Button>
        </div>
      </div>
      <p id="smart-capture-hint" className="mt-1.5 text-xs text-subtle">
        {v.recording ? (
          <span className="text-fg">{voiceLanguage === AUTO ? 'Recording… tap the square to stop.' : 'Recording… tap the square to stop. Transcribed when you stop.'}</span>
        ) : v.dictating ? (
          <span className="text-fg">{v.interim || 'Listening…'}</span>
        ) : v.transcribing ? (
          'Transcribing…'
        ) : v.micBlock === 'checking' ? (
          'Checking voice input…'
        ) : online ? (
          (note ?? `${BOX_HINT} A single task fills the form below; anything else is shown for your review first.`)
        ) : (
          'You’re offline. Built-in rules will read it; you can review everything before it is saved.'
        )}
      </p>

      <CelebrationVoiceNotices v={v} setVoiceLanguage={v.setVoiceLanguage} />
      {message && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status" data-testid="smart-capture-message">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {message}
        </p>
      )}
      {result && (
        <div className="mt-2 flex flex-col gap-2" role="status" data-testid="smart-capture-result">
          <CaptureChips counts={result.counts} />
          <p className="rounded-lg border border-success/30 bg-success-soft p-3 text-sm text-success">
            {result.filled.length ? `Filled from what you said: ${result.filled.join(', ')}.` : 'Nothing could be filled in from that.'} Review the form below, then press Save.
            {result.basicRules ? ' (Read with built-in rules.)' : ''}
          </p>
        </div>
      )}
      {v.speechConfig && <SpeechConsentDialog open={!!v.consentOpen} disclosure={v.speechConfig.consent.disclosure} onAllow={v.allowConsent} onDecline={v.declineConsent} />}
    </Card>
  )
}
