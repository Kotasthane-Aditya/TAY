// The AI voice / typing box of the Assign tasks page: type or dictate "All the Operations Executive people should meet me at
// 1pm tomorrow", press "Fill form", and the page's form gets the title, people, deadline and priority to review. Nothing is
// saved here. Same one-line box and voice pipeline as the Accounts quick add; plain English like the other voice surfaces.
import { useRef, useState } from 'react'
import { AlertCircle, Mic, Pause, Play, Sparkles, Square, Users } from 'lucide-react'
import { ApiError } from '@/api/http'
import { aiApi } from '@/api/services'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Button, Card, Spinner } from '@/components/ui/primitives'
import { CelebrationVoiceNotices } from '@/features/celebrations/CelebrationVoiceNotices'
import { useQuickVoice } from '@/features/expenses/useQuickVoice'
import { buildFill, type AssignFill, type CandidateLike } from '@/lib/assignVoice'
import { cn } from '@/lib/format'
import { AUTO, DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, SERVER_LANGUAGE_OPTIONS } from '@/lib/voice/languages'
import { AUTO_NEEDS_SERVER_MESSAGE } from '@/lib/voice/plan'
import { useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'
import { errorMessage } from './shared'

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** An outage, the network or the limits: the built-in rules take over. Anything else (a validation error) is shown. */
const fallsBack = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status === 429 || e.status >= 500 || e.code === 'NETWORK' || e.code === 'OFFLINE'

export function TaskVoiceBox({ onFill }: { onFill: (fill: AssignFill) => void }) {
  const user = useAuthStore((s) => s.user)
  const online = useSyncStore((s) => s.online)
  const { people, teams, categories, designations } = useLookupStore()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [result, setResult] = useState<AssignFill>()
  const inputRef = useRef<HTMLInputElement>(null)

  const v = useQuickVoice({ setText, profileLanguage: user?.language, what: 'the task' })
  const { voiceLanguage } = v
  const micTitle = v.micBlock === 'checking' ? 'Checking voice input…' : v.micBlock === 'auto' ? AUTO_NEEDS_SERVER_MESSAGE : v.micBlock ? 'Voice input isn’t available here' : undefined
  const micDisabled = !v.active && (!!v.micBlock || v.transcribing)

  async function fill() {
    const said = text.trim()
    if (said.length < 2) {
      setMessage('Type or say who the task is for and what to do, e.g. “All the Operations Executive people should meet me at 1pm tomorrow”.')
      inputRef.current?.focus()
      return
    }
    if (v.active) v.onMicClick()
    setBusy(true)
    setMessage(undefined)
    setResult(undefined)
    let candidate: CandidateLike | undefined
    try {
      if (online) {
        try {
          const res = await aiApi.extract({
            text: said,
            language: v.parseLanguage,
            timezone: user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
            referenceTime: new Date().toISOString(),
            source: v.usedVoice ? 'voice' : 'text',
            multi: false,
          })
          candidate = res.candidates[0] as CandidateLike | undefined
        } catch (e) {
          if (!fallsBack(e)) throw e
        }
      }
      const fillResult = buildFill({
        text: said,
        candidate,
        people,
        teams,
        posts: designations,
        categories,
        meId: user?.id,
        meName: user?.name,
        mePost: user?.designationName,
        viaVoice: v.usedVoice,
      })
      v.reset()
      setText('')
      setResult(fillResult)
      onFill(fillResult)
    } catch (e) {
      setMessage(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const note = !v.micBlock && v.plan.mode === 'consent-needed' ? 'Voice transcription needs your permission. You’ll be asked when you tap the microphone.' : undefined

  return (
    <Card className="p-3 sm:p-4">
      {/* A div, not a <form>: this box sits inside the Assign page's own form, and forms cannot nest. */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="task-voice" className="sr-only">
          Describe the task to assign
        </label>
        <div className="relative flex-1">
          <input
            ref={inputRef}
            id="task-voice"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setMessage(undefined)
            }}
            placeholder="e.g. Assign Q3 report to Priya by Friday"
            autoComplete="off"
            maxLength={500}
            onKeyDown={(e) => {
              // Enter fills the box's form fields; it must not submit (assign) the task itself.
              if (e.key === 'Enter') {
                e.preventDefault()
                if (!busy && !v.active && !v.transcribing) void fill()
              }
            }}
            aria-describedby="task-voice-hint"
            className={cn(
              'h-11 w-full rounded-lg border border-border bg-surface pl-3 text-sm text-fg placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none',
              v.recording ? 'pr-24' : 'pr-12',
            )}
          />
          {v.recording && (
            <span className="absolute top-1/2 right-11 -translate-y-1/2 font-mono text-xs text-danger tabular-nums" aria-label={`Recording ${mmss(v.elapsedMs)}`}>
              {mmss(v.elapsedMs)}
            </span>
          )}
          <button
            type="button"
            onClick={v.onMicClick}
            disabled={micDisabled}
            aria-pressed={v.active}
            aria-label={v.recording ? 'Stop recording' : v.dictating ? 'Stop dictation' : v.transcribing ? 'Transcribing' : 'Dictate a task'}
            title={micTitle}
            className={cn(
              'absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50',
              v.active ? 'animate-pulse bg-danger text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {v.transcribing ? <Spinner label="Transcribing your recording" /> : v.active ? <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
          </button>
        </div>
        {v.active && (
          <div className="flex items-center gap-2">
            {v.paused ? (
              <Button type="button" size="sm" variant="secondary" className="h-11" icon={<Play className="h-4 w-4" aria-hidden />} onClick={v.resume}>
                Resume
              </Button>
            ) : (
              <Button type="button" size="sm" variant="secondary" className="h-11" icon={<Pause className="h-4 w-4" aria-hidden />} onClick={v.pause}>
                Pause
              </Button>
            )}
            <Button type="button" size="sm" variant="danger" className="h-11" icon={<Square className="h-4 w-4" aria-hidden />} onClick={() => void v.stop()}>
              Stop
            </Button>
          </div>
        )}
        <div className="flex gap-2">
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
          <Button type="button" onClick={() => void fill()} className="h-11 min-w-0 flex-1 px-3 sm:flex-none sm:px-4" loading={busy} disabled={busy || v.active || v.transcribing} icon={<Sparkles className="h-4 w-4" aria-hidden />}>
            Fill form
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
      <p id="task-voice-hint" className="mt-1.5 text-xs text-subtle">
        {v.recording ? (
          <span className="text-fg">{voiceLanguage === AUTO ? 'Recording… tap the square to stop.' : 'Recording… tap the square to stop. Transcribed when you stop.'}</span>
        ) : v.dictating ? (
          <span className="text-fg">{v.interim || 'Listening…'}</span>
        ) : v.transcribing ? (
          'Transcribing…'
        ) : v.micBlock === 'checking' ? (
          'Checking voice input…'
        ) : online ? (
          (note ?? 'Type or dictate. The assistant fills in the title, people, deadline and priority for you to review.')
        ) : (
          'You’re offline. Built-in rules will read it; review the form before assigning.'
        )}
      </p>

      <CelebrationVoiceNotices v={v} setVoiceLanguage={v.setVoiceLanguage} />
      {message && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {message}
        </p>
      )}
      {result && (
        <div className="mt-2 flex flex-col gap-2" role="status" data-testid="voice-result">
          <p className="rounded-lg border border-success/30 bg-success-soft p-3 text-sm text-success">
            Filled from what you said: {result.filled.join(', ')}. Review the form below, then press Assign task.
            {result.basicRules ? ' (Read with built-in rules.)' : ''}
          </p>
          {result.posts.map((p) => (
            <p key={p.id} className="flex items-start gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info">
              <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {p.name}: {p.count === 1 ? '1 person' : `${p.count} people`} will get this task.
            </p>
          ))}
          {result.emptyPosts.map((name) => (
            <p key={name} className="rounded-lg bg-warning-soft p-3 text-sm text-warning">
              Nobody holds the post {name} yet, so nobody was assigned. Add people to it under Hierarchy, or pick people below.
            </p>
          ))}
          {!result.assigneeIds.length && !result.emptyPosts.length && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning">No assignee was found in what you said. Choose people below.</p>}
          {result.ambiguous.length > 0 && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning">More than one person is called {result.ambiguous.join(', ')}. Pick the right one under Assignees.</p>}
        </div>
      )}
      {v.speechConfig && <SpeechConsentDialog open={!!v.consentOpen} disclosure={v.speechConfig.consent.disclosure} onAllow={v.allowConsent} onDecline={v.declineConsent} />}
    </Card>
  )
}
