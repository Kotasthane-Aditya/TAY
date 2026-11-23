import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertCircle, ArrowRight, CheckCircle2, FileText, Info, Keyboard, Mic, Pause, Play, RotateCcw, Sparkles, Square, WandSparkles } from 'lucide-react'
import { aiApi } from '@/api/services'
import type { ApiError } from '@/api/http'
import { SAMPLE_UTTERANCES } from '@/api/mock/nlp'
import { AudioVisualizer } from '@/components/intake/AudioVisualizer'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Badge, Button, Card, CardHeader, PageHeader, Segmented, Select, Spinner, Textarea } from '@/components/ui/primitives'
import { env } from '@/config/env'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { cn, fmtRelative } from '@/lib/format'
import { AUTO, isServerCapable, languageLabel, recognitionLang, serverLanguage } from '@/lib/voice/languages'
import { AUTO_NEEDS_SERVER_MESSAGE, decideVoiceMode, type PlanConfig } from '@/lib/voice/plan'
import { mergeTranscript } from '@/lib/voice/transcript'
import { blobToWav } from '@/lib/voice/wav'
import { connectivity } from '@/offline/connectivity'
import { reviewSummary, useIntakeStore } from '@/store/intakeStore'
import { useSyncStore } from '@/store/syncStore'
import { useVoiceStore, VOICE_LANGUAGE_SELECT_OPTIONS } from '@/store/voiceStore'

type Mode = 'voice' | 'type'
type CaptureMode = 'server' | 'on-device'

/** Hard client-side cap (contract §2). */
const MAX_RECORDING_MS = 120_000

interface Retained {
  blob: Blob
  durationMs: number
  /** Cached 16 kHz WAV (or the raw blob when conversion failed) so retries don't re-decode. */
  upload?: Blob
  /** Text we inserted from the last server result, so a re-transcribe replaces it instead of duplicating. */
  serverText?: string
}

interface ResultNotice {
  requested: string
  detected?: string
  uncertain: boolean
  suggested?: string
  incomplete: boolean
}

interface ServerFailure {
  message: string
  canRetry: boolean
}

const RETRANSCRIBE_CHOICES = ['mr-IN', 'hi-IN', 'en-IN'] as const

function mmss(ms: number) {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function VoiceCapturePage() {
  const navigate = useNavigate()
  const status = useIntakeStore((s) => s.status)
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
  const [captions, setCaptions] = useState('')
  const [notice, setNotice] = useState<ResultNotice>()
  const [failure, setFailure] = useState<ServerFailure>()
  const [consentOpen, setConsentOpen] = useState<'start' | 'retry' | null>(null)
  const recording = useRef<Retained | undefined>(undefined)
  const captionsRef = useRef('')
  const captureMode = useRef<CaptureMode>('on-device')
  const lastHint = useRef<string>(AUTO)
  const stopping = useRef(false)
  // Status was 'review' when we arrived → offer to continue rather than redirect.
  const [resumeReview] = useState(() => useIntakeStore.getState().status === 'review' && useIntakeStore.getState().candidates.length + useIntakeStore.getState().expenses.length > 0)

  const voiceLanguage = useVoiceStore((s) => s.voiceLanguage)
  const speechConfig = useVoiceStore((s) => s.config)
  const configState = useVoiceStore((s) => s.configState)
  const consentDeclined = useVoiceStore((s) => s.consentDeclined)
  const quotaExceeded = useVoiceStore((s) => s.quotaExceeded)
  const voice = useVoiceStore.getState

  const addCaption = useCallback((t: string) => {
    captionsRef.current = `${captionsRef.current} ${t}`.trim()
    setCaptions(captionsRef.current)
  }, [])
  const clearCaptions = useCallback(() => {
    captionsRef.current = ''
    setCaptions('')
  }, [])

  const recorder = useAudioRecorder()
  const speech = useSpeechRecognition({
    lang: recognitionLang(voiceLanguage) ?? 'en-IN',
    // With server transcription the browser text is only a preview/fallback; it must not be mixed into the transcript.
    onFinal: (t) => (captureMode.current === 'server' ? addCaption(t) : intake().appendFinal(t)),
    onInterim: (t) => intake().setInterim(t),
  })

  const isListening = status === 'listening'
  const isPaused = status === 'paused'
  const isActive = isListening || isPaused
  const busy = status === 'extracting'

  // Mode decision (contract §6). A quota error pins the session to on-device.
  const planConfig: PlanConfig | null = speechConfig ? { enabled: speechConfig.enabled && !quotaExceeded, consent: speechConfig.consent } : null
  const plan = decideVoiceMode({ language: voiceLanguage, config: planConfig, online, consentDeclined })

  // Fetch the server speech config on open (and again when connectivity returns after a failure).
  useEffect(() => {
    if (online) void voice().loadConfig(voice().configState === 'failed')
  }, [online, voice])

  // A capture interrupted by navigation can't be resumed (the mic was released).
  useEffect(() => {
    const s = useIntakeStore.getState().status
    if (s === 'listening' || s === 'paused') intake().setStatus('idle')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Why the microphone can't be used right now (if it can't).
  let micBlock: 'checking' | 'auto' | 'unsupported' | 'no-dictation' | undefined
  if (online && (configState === 'loading' || configState === 'idle') && !isActive) micBlock = 'checking'
  else if (plan.mode === 'blocked-auto-on-device') micBlock = 'auto'
  else if (!recorder.supported && !(plan.mode === 'on-device' && speech.supported)) micBlock = 'unsupported'
  else if (plan.mode === 'on-device' && !speech.supported) micBlock = 'no-dictation'
  const micDisabled = !isActive && !!micBlock

  const captionsWanted = (cm: CaptureMode) => speech.supported && (cm === 'on-device' || voiceLanguage !== AUTO)

  const begin = useCallback(
    async (cm: CaptureMode) => {
      captureMode.current = cm
      lastHint.current = voiceLanguage
      setInfo(undefined)
      setFailure(undefined)
      setNotice(undefined)
      clearCaptions()
      intake().setInterim('')
      intake().setDetectedLanguage(undefined)
      if (useIntakeStore.getState().status === 'error') intake().setStatus('idle')
      if (recorder.supported || cm === 'server') {
        try {
          await recorder.start()
        } catch {
          // Recorder error is surfaced via recorder.error. Browser dictation alone still works on-device.
          if (cm === 'server' || !speech.supported) return
        }
      }
      if (captionsWanted(cm)) speech.start()
      intake().setStatus('listening')
      setAnnounce(cm === 'server' && voiceLanguage === AUTO ? 'Recording. The text will appear after you stop. Press Escape to stop.' : 'Listening. Press Escape to stop.')
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recorder, speech, voiceLanguage, intake, clearCaptions],
  )

  const pause = useCallback(() => {
    recorder.pause()
    speech.stop()
    intake().setStatus('paused')
    setAnnounce('Paused')
  }, [recorder, speech, intake])

  const resume = useCallback(() => {
    recorder.resume()
    if (captionsWanted(captureMode.current)) speech.start()
    intake().setStatus('listening')
    setAnnounce('Listening')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder, speech, intake, voiceLanguage])

  const failWith = useCallback((err: unknown) => {
    const e = err as ApiError
    if (e?.code === 'SPEECH_CONSENT_REQUIRED') {
      voice().markConsentMissing()
      setFailure({ message: 'Voice transcription needs your permission first. Your recording is kept.', canRetry: false })
      setConsentOpen('retry')
    } else if (e?.code === 'SPEECH_QUOTA_EXCEEDED') {
      voice().markQuotaExceeded()
      setFailure({ message: 'You’ve reached this month’s voice transcription limit. Type your tasks, or pick English, हिन्दी or मराठी to dictate on this device.', canRetry: false })
    } else if (e?.code === 'RATE_LIMITED') {
      setFailure({ message: 'Too many recordings in a short time. Wait a moment, then retry.', canRetry: true })
    } else if (e?.status === 422) {
      setFailure(
        e.fields?.language
          ? { message: 'That language can’t be transcribed by the server. Pick another language, or dictate on this device.', canRetry: false }
          : { message: `${e.message || 'We couldn’t use that recording.'} Record again, or type your tasks.`, canRetry: false },
      )
    } else {
      setFailure({ message: 'Transcription isn’t available right now. Your recording is kept — retry, or type your tasks instead.', canRetry: true })
    }
  }, [voice])

  /** Uploads the retained recording with one language hint ('auto' or a single code) and fills the transcript. */
  const transcribeRecording = useCallback(
    async (hint: string) => {
      const rec = recording.current
      if (!rec) return
      lastHint.current = hint
      setFailure(undefined)
      setNotice(undefined)
      if (!connectivity.isOnline()) {
        setFailure({ message: 'You’re offline, so the recording can’t be transcribed yet. Retry when you’re back online, or type your tasks.', canRetry: true })
        return
      }
      setTranscribing(true)
      setAnnounce('Transcribing your recording…')
      try {
        rec.upload ??= await blobToWav(rec.blob)
        const out = await aiApi.transcribe(rec.upload, hint, rec.durationMs)
        const text = (out.transcript ?? '').trim()
        if (!text) {
          setFailure({ message: 'No speech was detected in that recording. Try again closer to the microphone, or type your tasks.', canRetry: false })
          setAnnounce('No speech was detected.')
          return
        }
        intake().setTranscript(mergeTranscript(useIntakeStore.getState().transcript, rec.serverText, text))
        rec.serverText = text
        clearCaptions()
        // Extraction language: what the server detected, else the language the user asked for.
        intake().setDetectedLanguage(out.detectedLanguage || (hint !== AUTO ? (serverLanguage(hint) ?? undefined) : undefined) || undefined)
        const requested = out.requestedLanguage || hint
        const suggested = out.suggestedLanguage && serverLanguage(out.suggestedLanguage) !== serverLanguage(out.detectedLanguage || requested) ? out.suggestedLanguage : undefined
        setNotice({ requested, detected: out.detectedLanguage || undefined, uncertain: !!out.languageUncertain, suggested, incomplete: !!out.possiblyIncomplete })
        setAnnounce(
          [
            'Transcription ready. You can edit the text before extracting tasks.',
            out.detectedLanguage ? `Detected language: ${languageLabel(out.detectedLanguage)}.` : '',
            out.languageUncertain ? 'The language is uncertain. Please check the text.' : '',
            out.possiblyIncomplete ? 'Part of the recording may be missing.' : '',
          ]
            .filter(Boolean)
            .join(' '),
        )
      } catch (e) {
        failWith(e)
        setAnnounce('Transcription failed.')
      } finally {
        setTranscribing(false)
      }
    },
    [intake, clearCaptions, failWith],
  )

  const stop = useCallback(async () => {
    if (stopping.current) return
    stopping.current = true
    try {
      speech.stop()
      const res = await recorder.stop()
      const cm = captureMode.current
      const pending = useIntakeStore.getState().interim
      if (cm === 'server') {
        if (pending) addCaption(pending)
        intake().setInterim('')
      } else if (pending) intake().appendFinal(pending)
      intake().setStatus('idle')
      if (cm === 'on-device') setAnnounce('Recording stopped. You can edit the transcript before extracting tasks.')
      if (!res) {
        if (cm === 'server') setFailure({ message: 'Nothing was recorded. Try again, or type your tasks.', canRetry: false })
        return
      }
      recording.current = { blob: res.blob, durationMs: res.durationMs }
      intake().setAudio(res.blob, res.durationMs)
      if (cm === 'server') await transcribeRecording(lastHint.current)
    } finally {
      stopping.current = false
    }
  }, [recorder, speech, intake, addCaption, transcribeRecording])

  // 120 s hard cap: stop automatically and say so.
  useEffect(() => {
    if (isListening && recorder.elapsedMs >= MAX_RECORDING_MS) {
      setInfo('Recording stopped automatically at the 2-minute limit. Record the rest separately; it will be added to the text.')
      void stop()
    }
  }, [isListening, recorder.elapsedMs, stop])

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
    else if (plan.mode === 'consent-needed') setConsentOpen('start')
    else if (plan.mode === 'server') void begin('server')
    else if (plan.mode === 'on-device') void begin('on-device')
  }

  const allowConsent = async () => {
    await voice().setConsent(true)
    const intent = consentOpen
    setConsentOpen(null)
    if (intent === 'retry') void transcribeRecording(lastHint.current)
    else void begin('server')
  }

  const declineConsent = () => {
    const intent = consentOpen
    setConsentOpen(null)
    voice().setConsentDeclined(true)
    if (intent === 'retry') setFailure({ message: 'Voice transcription is off, so the recording can’t be transcribed. Type your tasks, or pick a language to dictate on this device.', canRetry: false })
    setAnnounce('Voice transcription is off. You can dictate on this device by choosing a language.')
  }

  const useOnDeviceText = () => {
    if (captionsRef.current) intake().appendFinal(captionsRef.current)
    clearCaptions()
    setFailure(undefined)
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
    clearCaptions()
    setNotice(undefined)
    setFailure(undefined)
    setConsentOpen(null)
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
  const deviceOnlyLanguage = !isServerCapable(voiceLanguage)
  let speechNote: string | undefined
  if (mode === 'voice' && !micBlock) {
    if (plan.mode === 'consent-needed') speechNote = 'Voice transcription needs your permission. You’ll be asked when you tap the microphone.'
    else if (plan.mode === 'server' && voiceLanguage === AUTO) speechNote = 'Auto-detect: live captions aren’t shown. Your words appear after you stop.'
    else if (plan.mode === 'server' && speech.supported) speechNote = 'Live captions are only a preview. The recording is transcribed when you stop.'
    else if (plan.mode === 'server') speechNote = 'Live captions aren’t available in this browser. Your recording will be transcribed when you stop.'
    else if (deviceOnlyLanguage) speechNote = 'This language is dictated on this device only, using your browser’s speech recognition.'
    else if (plan.mode === 'on-device') speechNote = 'Dictation uses your browser’s speech recognition, not our transcription service.'
  }
  const liveText = captureMode.current === 'server' ? `${transcript} ${captions}`.trim() : transcript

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
              label="Voice language"
              wrapperClassName="sm:w-64"
              value={voiceLanguage}
              disabled={isActive || transcribing}
              onChange={(e) => useVoiceStore.getState().setVoiceLanguage(e.target.value)}
              options={VOICE_LANGUAGE_SELECT_OPTIONS}
              hint={voiceLanguage === AUTO ? 'Detected from your speech after you stop.' : deviceOnlyLanguage ? 'Dictation on this device only.' : undefined}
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
                  disabled={busy || transcribing || micDisabled}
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
                  {isListening ? (captureMode.current === 'server' && voiceLanguage === AUTO ? 'Recording' : 'Listening') : isPaused ? 'Paused' : transcribing ? 'Transcribing' : recorder.state === 'stopped' ? 'Recorded' : micDisabled ? 'Microphone unavailable' : 'Tap to speak'}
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

              {micBlock === 'auto' && (
                <div className="flex max-w-md flex-col items-center gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-center text-sm text-info" role="status">
                  <p className="flex items-start gap-2 text-left">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    {AUTO_NEEDS_SERVER_MESSAGE}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {RETRANSCRIBE_CHOICES.map((code) => (
                      <Button key={code} size="sm" variant="secondary" onClick={() => useVoiceStore.getState().setVoiceLanguage(code)}>
                        {languageLabel(code)}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {micBlock === 'unsupported' && (
                <p className="flex max-w-md items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    Voice recording isn’t supported in this browser.{' '}
                    <button type="button" className="font-medium underline" onClick={() => setMode('type')}>
                      Type your tasks instead
                    </button>
                  </span>
                </p>
              )}
              {micBlock === 'no-dictation' && (
                <p className="flex max-w-md items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning" role="status">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    Voice transcription isn’t available right now and this browser can’t dictate on its own.{' '}
                    <button type="button" className="font-medium underline" onClick={() => setMode('type')}>
                      Type your tasks instead
                    </button>
                  </span>
                </p>
              )}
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
                {liveText || interim ? (
                  <>
                    {liveText}
                    {interim && <span className="text-muted italic"> {interim}</span>}
                  </>
                ) : (
                  <span className="text-subtle">
                    {captionsWanted(captureMode.current) ? 'Start speaking…' : 'Recording… the transcript will appear when you stop.'}
                  </span>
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
              Transcribing…
            </div>
          )}

          {!transcribing && notice && (
            <div className="flex flex-col gap-2">
              {notice.detected && (
                <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                  <Badge tone="info">Detected: {languageLabel(notice.detected)}</Badge>
                  <span className="text-xs text-subtle">Used to read dates and names when extracting tasks.</span>
                </p>
              )}
              {notice.uncertain && (
                <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">
                  <p className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    We couldn’t tell which language you spoke. Check the text below, or transcribe the same recording again:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {RETRANSCRIBE_CHOICES.map((code) => (
                      <Button key={code} size="sm" variant="secondary" onClick={() => void transcribeRecording(code)}>
                        Transcribe as {languageLabel(code)}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {notice.suggested && !notice.uncertain && (
                <div className="flex flex-col gap-2 rounded-lg border border-info/30 bg-info-soft p-3 text-sm text-info sm:flex-row sm:items-center sm:justify-between" role="status">
                  <p className="flex items-start gap-2">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    This sounds like {languageLabel(notice.suggested)}.
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => void transcribeRecording(notice.suggested!)}>
                    Transcribe as {languageLabel(notice.suggested)}
                  </Button>
                </div>
              )}
              {notice.incomplete && (
                <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  Part of the recording may be missing. Check the text.
                </p>
              )}
            </div>
          )}

          {!transcribing && failure && (
            <div className="flex flex-col gap-3 rounded-lg border border-danger/30 bg-danger-soft p-3" role="alert">
              <p className="flex items-start gap-2 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {failure.message}
              </p>
              <div className="flex flex-wrap gap-2">
                {failure.canRetry && recording.current && (
                  <Button size="sm" variant="secondary" onClick={() => void transcribeRecording(lastHint.current)} icon={<RotateCcw className="h-4 w-4" aria-hidden />}>
                    Retry
                  </Button>
                )}
                {captions && (
                  <Button size="sm" variant="secondary" onClick={useOnDeviceText}>
                    Use on-device text
                  </Button>
                )}
                {mode === 'voice' && (
                  <Button size="sm" variant="ghost" onClick={() => setMode('type')} icon={<Keyboard className="h-4 w-4" aria-hidden />}>
                    Type instead
                  </Button>
                )}
              </div>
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

      {speechConfig && (
        <SpeechConsentDialog open={consentOpen !== null} disclosure={speechConfig.consent.disclosure} onAllow={allowConsent} onDecline={declineConsent} />
      )}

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
