import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertCircle, ArrowRight, CheckCircle2, FileText, Info, Keyboard, Mic, Pause, Play, RotateCcw, Sparkles, Square, WandSparkles } from 'lucide-react'
import { aiApi } from '@/api/services'
import { SAMPLE_UTTERANCES } from '@/api/mock/nlp'
import { AudioVisualizer } from '@/components/intake/AudioVisualizer'
import { Badge, Button, Card, CardHeader, PageHeader, Segmented, Select, Spinner, Textarea } from '@/components/ui/primitives'
import { env, SUPPORTED_LANGUAGES } from '@/config/env'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { cn, fmtRelative } from '@/lib/format'
import { connectivity } from '@/offline/connectivity'
import { reviewSummary, useIntakeStore } from '@/store/intakeStore'
import { useSyncStore } from '@/store/syncStore'

type Mode = 'voice' | 'type'

function mmss(ms: number) {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function VoiceCapturePage() {
  const navigate = useNavigate()
  const status = useIntakeStore((s) => s.status)
  const language = useIntakeStore((s) => s.language)
  const transcript = useIntakeStore((s) => s.transcript)
  const interim = useIntakeStore((s) => s.interim)
  const error = useIntakeStore((s) => s.error)
  const candidateCount = useIntakeStore((s) => s.candidates.length)
  const expenseCount = useIntakeStore((s) => s.expenses.length)
  const intake = useIntakeStore.getState

  const online = useSyncStore((s) => s.online)
  const allDrafts = useSyncStore((s) => s.drafts)
  const reviewDrafts = useMemo(() => allDrafts.filter((d) => d.status === 'ready_for_review'), [allDrafts])

  const [mode, setMode] = useState<Mode>('voice')
  const [info, setInfo] = useState<string>()
  const [transcribing, setTranscribing] = useState(false)
  const [announce, setAnnounce] = useState('')
  const recording = useRef<{ blob: Blob; durationMs: number } | undefined>(undefined)
  // Status was 'review' when we arrived → offer to continue rather than redirect.
  const [resumeReview] = useState(() => useIntakeStore.getState().status === 'review' && useIntakeStore.getState().candidates.length + useIntakeStore.getState().expenses.length > 0)

  const recorder = useAudioRecorder()
  const speech = useSpeechRecognition({
    lang: language,
    onFinal: (t) => intake().appendFinal(t),
    onInterim: (t) => intake().setInterim(t),
  })

  const isListening = status === 'listening'
  const isPaused = status === 'paused'
  const isActive = isListening || isPaused
  const busy = status === 'extracting'

  // A capture interrupted by navigation can't be resumed (the mic was released).
  useEffect(() => {
    const s = useIntakeStore.getState().status
    if (s === 'listening' || s === 'paused') intake().setStatus('idle')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const start = useCallback(async () => {
    setInfo(undefined)
    intake().setInterim('')
    if (status === 'error') intake().setStatus('idle')
    try {
      await recorder.start()
    } catch {
      // Recorder error is surfaced via recorder.error. Speech recognition alone still works if supported.
      if (!speech.supported) return
    }
    if (speech.supported) speech.start()
    intake().setStatus('listening')
    setAnnounce('Listening. Press Escape to stop.')
  }, [recorder, speech, status, intake])

  const pause = useCallback(() => {
    recorder.pause()
    speech.stop()
    intake().setStatus('paused')
    setAnnounce('Paused')
  }, [recorder, speech, intake])

  const resume = useCallback(() => {
    recorder.resume()
    if (speech.supported) speech.start()
    intake().setStatus('listening')
    setAnnounce('Listening')
  }, [recorder, speech, intake])

  const stop = useCallback(async () => {
    speech.stop()
    const res = await recorder.stop()
    const pending = useIntakeStore.getState().interim
    if (pending) intake().appendFinal(pending)
    intake().setStatus('idle')
    setAnnounce('Recording stopped. You can edit the transcript before extracting tasks.')
    if (!res) return
    recording.current = { blob: res.blob, durationMs: res.durationMs }
    intake().setAudio(res.blob, res.durationMs)
    const lang = useIntakeStore.getState().language
    const browserText = useIntakeStore.getState().transcript
    if (!speech.supported) {
      // No browser STT: send audio to the server speech pipeline.
      if (!connectivity.isOnline()) {
        setInfo('You’re offline, so the recording can’t be transcribed yet. Type or edit the transcript below.')
        return
      }
      setTranscribing(true)
      try {
        const r = await aiApi.transcribe(res.blob, lang, res.durationMs)
        if (r.transcript) intake().setTranscript(`${useIntakeStore.getState().transcript} ${r.transcript}`.trim())
      } catch {
        setInfo('We couldn’t transcribe that recording automatically. Please type or edit the transcript below.')
      } finally {
        setTranscribing(false)
      }
    } else if (connectivity.isOnline() && browserText) {
      // Best effort: let the server STT see the audio too. We keep the browser transcript.
      void aiApi.transcribe(res.blob, lang, res.durationMs, browserText).catch(() => {})
    }
  }, [recorder, speech, intake])

  // Esc stops an active capture from anywhere on the page.
  useEffect(() => {
    if (!isActive) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void stop()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isActive, stop])

  const micClick = () => {
    if (isListening) void stop()
    else if (isPaused) resume()
    else void start()
  }

  const extract = async () => {
    if (isActive) await stop()
    setInfo(undefined)
    const rec = recording.current
    intake().setAudio(mode === 'voice' ? rec?.blob : undefined, mode === 'voice' ? (rec?.durationMs ?? 0) : 0)
    await intake().extract(mode === 'voice' ? 'voice' : 'text')
    if (useIntakeStore.getState().status === 'review') navigate('/app/capture/review')
  }

  const captureAnother = () => {
    recorder.reset()
    recording.current = undefined
    setInfo(undefined)
    intake().reset()
  }

  const continueReview = (draftId: string) => {
    const d = reviewDrafts.find((x) => x.id === draftId)
    if (!d) return
    intake().loadDraft(d)
    navigate('/app/capture/review')
  }

  const hasText = transcript.trim().length >= 3
  const speechNote = !speech.supported
    ? 'Live captions aren’t available in this browser. Your recording will be transcribed when you stop.'
    : undefined

  // ---------- Queued (offline) ----------
  if (status === 'queued') {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Voice assistant" />
        <Card className="p-6 text-center" role="status" aria-live="polite">
          <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden />
          <h2 className="text-lg font-semibold text-fg">Saved on this device</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">We’ll extract tasks when you’re back online and ask you to review them.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link to="/app/sync" className="inline-flex h-10 items-center rounded-lg border border-border bg-surface-2 px-4 text-sm font-medium text-fg hover:bg-surface-3">
              Open Sync Center
            </Link>
            <Button onClick={captureAnother} icon={<Mic className="h-4 w-4" aria-hidden />}>
              Capture another
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <PageHeader
        title="Voice assistant"
        subtitle="Speak or type naturally — the assistant turns it into tasks you can review before saving."
        actions={
          <Segmented<Mode>
            label="Input mode"
            value={mode}
            onChange={(m) => {
              if (isActive) void stop()
              setMode(m)
            }}
            options={[
              { value: 'voice', label: 'Voice', icon: <Mic className="h-4 w-4" aria-hidden /> },
              { value: 'type', label: 'Type', icon: <Keyboard className="h-4 w-4" aria-hidden /> },
            ]}
          />
        }
      />

      {resumeReview && status === 'review' && (
        <div className="flex flex-col gap-3 rounded-lg border border-info/30 bg-info-soft p-4 sm:flex-row sm:items-center sm:justify-between" role="status">
          <p className="flex items-start gap-2 text-sm text-info">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            You have {reviewSummary(candidateCount, expenseCount)} waiting for review.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={captureAnother}>
              Start over
            </Button>
            <Button size="sm" onClick={() => navigate('/app/capture/review')} icon={<ArrowRight className="h-4 w-4" aria-hidden />}>
              Continue reviewing
            </Button>
          </div>
        </div>
      )}

      {!online && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          You’re offline. You can still capture — we’ll extract tasks once you reconnect.
        </p>
      )}

      <Card>
        <div className="flex flex-col gap-5 p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <Select
              label="Language"
              wrapperClassName="sm:w-64"
              value={language}
              disabled={isActive}
              onChange={(e) => intake().setLanguage(e.target.value)}
              options={SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
            />
            {mode === 'voice' && <p className="text-xs text-subtle sm:max-w-xs sm:text-right">Say several tasks — e.g. ‘…, and also …’ — each becomes its own task.</p>}
          </div>

          {mode === 'voice' && (
            <div className="flex flex-col items-center gap-4 py-2">
              <div className="relative flex h-36 w-36 items-center justify-center">
                {isListening && (
                  <>
                    <span className="animate-pulse-ring absolute inset-3 rounded-full bg-brand" aria-hidden />
                    <span className="animate-pulse-ring absolute inset-3 rounded-full bg-brand [animation-delay:0.8s]" aria-hidden />
                  </>
                )}
                <button
                  type="button"
                  onClick={micClick}
                  disabled={busy || transcribing}
                  aria-pressed={isListening}
                  aria-label={isListening ? 'Stop recording' : isPaused ? 'Resume recording' : 'Start recording'}
                  className={cn(
                    'relative flex h-28 w-28 items-center justify-center rounded-full shadow-lg transition-transform focus-visible:ring-4 focus-visible:ring-brand-soft focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand active:scale-95 disabled:opacity-50',
                    isListening ? 'bg-danger text-white' : 'bg-brand text-brand-fg hover:bg-brand-strong',
                  )}
                >
                  {isListening ? <Square className="h-9 w-9" fill="currentColor" aria-hidden /> : <Mic className="h-11 w-11" aria-hidden />}
                </button>
              </div>

              <div className="flex items-center gap-3 text-sm">
                <span className={cn('inline-flex items-center gap-1.5 font-medium', isListening ? 'text-danger' : 'text-muted')}>
                  <span className={cn('h-2 w-2 rounded-full', isListening ? 'animate-pulse bg-danger' : isPaused ? 'bg-warning' : 'bg-surface-3')} aria-hidden />
                  {isListening ? 'Listening' : isPaused ? 'Paused' : recorder.state === 'stopped' ? 'Recorded' : 'Tap to speak'}
                </span>
                <span className="font-mono text-fg tabular-nums" aria-label={`Elapsed ${mmss(recorder.elapsedMs)}`}>
                  {mmss(recorder.elapsedMs)}
                </span>
              </div>

              <AudioVisualizer getLevels={recorder.getLevels} active={isListening} className="max-w-md" />

              {isActive && (
                <div className="flex gap-2">
                  {isListening ? (
                    <Button variant="secondary" onClick={pause} icon={<Pause className="h-4 w-4" aria-hidden />}>
                      Pause
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={resume} icon={<Play className="h-4 w-4" aria-hidden />}>
                      Resume
                    </Button>
                  )}
                  <Button variant="danger" onClick={() => void stop()} icon={<Square className="h-4 w-4" aria-hidden />}>
                    Stop
                  </Button>
                </div>
              )}
              {isActive && <p className="text-xs text-subtle">Press Esc to stop.</p>}

              {recorder.error && (
                <p className="flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger" role="alert">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    {recorder.error.message}{' '}
                    <button type="button" className="font-medium underline" onClick={() => setMode('type')}>
                      Type instead
                    </button>
                  </span>
                </p>
              )}
              {speech.error && !recorder.error && (
                <p className="flex items-start gap-2 text-sm text-warning" role="status">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {speech.error}
                </p>
              )}
              {speechNote && <p className="text-center text-xs text-subtle">{speechNote}</p>}
            </div>
          )}

          {/* Live / editable transcript */}
          {mode === 'voice' && isActive ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-fg" id="live-transcript-label">
                Live transcript
              </span>
              <div
                aria-labelledby="live-transcript-label"
                aria-live="polite"
                className="min-h-24 rounded-lg border border-border bg-surface-2 p-3 text-sm leading-6 text-fg"
              >
                {transcript || interim ? (
                  <>
                    {transcript}
                    {interim && <span className="text-muted italic"> {interim}</span>}
                  </>
                ) : (
                  <span className="text-subtle">{speech.supported ? 'Start speaking…' : 'Recording… the transcript will appear when you stop.'}</span>
                )}
              </div>
            </div>
          ) : (
            <Textarea
              label={mode === 'voice' ? 'Transcript' : 'Describe your tasks'}
              hint={mode === 'voice' ? 'Fix anything the microphone misheard before extracting.' : 'Write naturally — mention deadlines, priority and who you’re waiting on.'}
              value={transcript}
              rows={5}
              disabled={busy || transcribing}
              onChange={(e) => intake().setTranscript(e.target.value)}
              placeholder={mode === 'voice' ? 'Your words will appear here…' : 'e.g. Send the budget report to finance by Friday, it’s urgent. Also follow up with the client next Tuesday.'}
            />
          )}

          {transcribing && (
            <div className="flex items-center gap-2 text-sm text-muted">
              <Spinner label="Transcribing your recording" />
              Transcribing your recording…
            </div>
          )}

          {info && (
            <p className="flex items-start gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info" role="status">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {info}
            </p>
          )}

          {env.useMock && !isActive && (
            <div className="flex flex-col gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-subtle">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Try a sample (demo mode)
              </span>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_UTTERANCES.map((u, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      intake().setTranscript(u)
                      if (status === 'error') intake().setStatus('idle')
                    }}
                    className="max-w-full truncate rounded-full border border-border bg-surface-2 px-3 py-1 text-left text-xs text-muted hover:border-border-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-brand sm:max-w-xs"
                    title={u}
                  >
                    “{u}”
                  </button>
                ))}
              </div>
            </div>
          )}

          {status === 'error' && error && (
            <div className="flex flex-col gap-3 rounded-lg border border-danger/30 bg-danger-soft p-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
              <p className="flex items-start gap-2 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {error}
              </p>
              <div className="flex shrink-0 gap-2">
                <Link to={`/app/tasks/new?title=${encodeURIComponent(transcript.slice(0, 120))}`} className="inline-flex h-8 items-center rounded-lg px-3 text-sm text-muted hover:bg-surface-2 hover:text-fg">
                  Use the form
                </Link>
                <Button size="sm" variant="secondary" onClick={() => void extract()} icon={<RotateCcw className="h-4 w-4" aria-hidden />} disabled={!hasText}>
                  Retry
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <Link to="/app/tasks/new" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-brand">
              <FileText className="h-4 w-4" aria-hidden />
              Prefer a form? Create task manually
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              {(transcript || recorder.state === 'stopped') && !isActive && !busy && (
                <Button variant="ghost" onClick={captureAnother}>
                  Clear
                </Button>
              )}
              <Button size="lg" onClick={() => void extract()} loading={busy} disabled={!hasText || busy || transcribing || isActive} icon={!busy ? <WandSparkles className="h-4 w-4" aria-hidden /> : undefined}>
                {busy ? 'Understanding your tasks…' : 'Extract tasks'}
              </Button>
            </div>
          </div>
          <div aria-live="polite" className="sr-only">
            {busy ? 'Understanding your tasks…' : announce}
          </div>
        </div>
      </Card>

      {reviewDrafts.length > 0 && (
        <Card>
          <CardHeader title="Pending review" subtitle="Captured offline — tasks were extracted and need your confirmation." action={<Badge tone="brand">{reviewDrafts.length}</Badge>} />
          <ul className="divide-y divide-border">
            {reviewDrafts.map((d) => (
              <li key={d.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm text-fg">“{d.transcript}”</p>
                  <p className="text-xs text-subtle">
                    {d.source === 'voice' ? 'Voice' : 'Text'} · {fmtRelative(d.createdAt)} · {reviewSummary(d.extraction?.candidates.length ?? 0, d.extraction?.expenses?.length ?? 0)} found
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => continueReview(d.id)}>
                  Review
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
