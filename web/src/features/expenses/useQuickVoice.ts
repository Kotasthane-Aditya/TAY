// Voice input for the Accounts quick add: the same multilingual pipeline as the Capture page
// (plan -> server transcription with language 'auto'/explicit, or on-device dictation as the fallback).
// All decisions live in `@/lib/voice/*`; this hook only wires them to the recorder, the store and the API.
import { useCallback, useEffect, useRef, useState } from 'react'
import { aiApi } from '@/api/services'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { AUTO, languageLabel, recognitionLang, serverLanguage } from '@/lib/voice/languages'
import { classifyTranscribeError, consentDeclinedMessage, MAX_RECORDING_MS, noSpeechMessage, nothingRecordedMessage, offlineTranscribeMessage, TOO_LONG_INFO } from '@/lib/voice/errors'
import { decideVoiceMode, micBlock as computeMicBlock, parseLanguage, type PlanConfig } from '@/lib/voice/plan'
import { mergeTranscript } from '@/lib/voice/transcript'
import { blobToWav } from '@/lib/voice/wav'
import { connectivity } from '@/offline/connectivity'
import { useSyncStore } from '@/store/syncStore'
import { useVoiceStore } from '@/store/voiceStore'

const MAX_TEXT = 500

export interface VoiceFailure {
  message: string
  canRetry: boolean
}

export interface VoiceNotice {
  detected?: string
  uncertain: boolean
  suggested?: string
  incomplete: boolean
}

interface Retained {
  blob: Blob
  durationMs: number
  upload?: Blob
  /** Text inserted from the last server result, so a re-transcribe replaces it instead of duplicating. */
  serverText?: string
}

type Capture = 'server' | 'on-device'

/** [what] words the notices: "the expense" on Accounts, "the task" on the task pages. */
export function useQuickVoice({ setText, profileLanguage, what = 'the expense' }: { setText: (updater: (prev: string) => string) => void; profileLanguage?: string; what?: string }) {
  const online = useSyncStore((s) => s.online)
  const voiceLanguage = useVoiceStore((s) => s.voiceLanguage)
  const speechConfig = useVoiceStore((s) => s.config)
  const configState = useVoiceStore((s) => s.configState)
  const consentDeclined = useVoiceStore((s) => s.consentDeclined)
  const quotaExceeded = useVoiceStore((s) => s.quotaExceeded)
  const voice = useVoiceStore.getState

  const [transcribing, setTranscribing] = useState(false)
  const [failure, setFailure] = useState<VoiceFailure>()
  const [notice, setNotice] = useState<VoiceNotice>()
  const [info, setInfo] = useState<string>()
  const [announce, setAnnounce] = useState('')
  const [interim, setInterim] = useState('')
  const [consentOpen, setConsentOpen] = useState<'start' | 'retry' | 'upload' | null>(null)
  const [usedVoice, setUsedVoice] = useState(false)
  const [detectedLanguage, setDetectedLanguage] = useState<string>()
  const [captureMode, setCaptureMode] = useState<Capture>('on-device')
  const [hasRecording, setHasRecording] = useState(false)
  const [dictatingPaused, setDictatingPaused] = useState(false)
  const lastHint = useRef<string>(AUTO)
  const retained = useRef<Retained | undefined>(undefined)
  const pendingUpload = useRef<File | undefined>(undefined)
  const stopping = useRef(false)
  const limitTimer = useRef<number | null>(null)
  const stopRef = useRef<(reason?: 'limit') => Promise<void>>(async () => {})
  const clearLimit = () => {
    if (limitTimer.current !== null) window.clearTimeout(limitTimer.current)
    limitTimer.current = null
  }

  const recorder = useAudioRecorder()
  const speech = useSpeechRecognition({
    lang: recognitionLang(voiceLanguage) ?? 'en-IN',
    onFinal: (t) => setText((prev) => `${prev} ${t}`.trim().slice(0, MAX_TEXT)),
    onInterim: setInterim,
  })

  const recording = recorder.state === 'recording'
  const paused = recorder.state === 'paused' || dictatingPaused
  const dictating = speech.listening && captureMode === 'on-device'
  const active = recording || paused || dictating

  // Mode decision (contract §6). A quota error pins the session to on-device.
  const planConfig: PlanConfig | null = speechConfig ? { enabled: speechConfig.enabled && !quotaExceeded, consent: speechConfig.consent } : null
  const plan = decideVoiceMode({ language: voiceLanguage, config: planConfig, online, consentDeclined })
  const micBlock = computeMicBlock({ online, configState, active, plan, recorderSupported: recorder.supported, dictationSupported: speech.supported })

  // Load the server speech config once (again when connectivity returns after a failure).
  useEffect(() => {
    if (online) void voice().loadConfig(voice().configState === 'failed')
  }, [online, voice])

  const failWith = useCallback(
    (err: unknown) => {
      const f = classifyTranscribeError(err, what)
      if (f.kind === 'consent') {
        voice().markConsentMissing()
        setConsentOpen('retry')
      } else if (f.kind === 'quota') voice().markQuotaExceeded()
      setFailure({ message: f.message, canRetry: f.canRetry })
    },
    [voice],
  )

  const transcribeRecording = useCallback(
    async (hint: string) => {
      const rec = retained.current
      if (!rec) return
      lastHint.current = hint
      setFailure(undefined)
      setNotice(undefined)
      if (!connectivity.isOnline()) {
        setFailure({ message: offlineTranscribeMessage(what), canRetry: true })
        return
      }
      setTranscribing(true)
      setAnnounce('Transcribing your recording…')
      try {
        rec.upload ??= await blobToWav(rec.blob)
        const out = await aiApi.transcribe(rec.upload, hint, rec.durationMs)
        const text = (out.transcript ?? '').trim()
        if (!text) {
          setFailure({ message: noSpeechMessage(what), canRetry: false })
          setAnnounce('No speech was detected.')
          return
        }
        const previous = rec.serverText
        setText((prev) => mergeTranscript(prev, previous, text).slice(0, MAX_TEXT))
        rec.serverText = text
        setUsedVoice(true)
        // Extraction language: what the server detected, else the language the user asked for.
        setDetectedLanguage(out.detectedLanguage || (hint !== AUTO ? (serverLanguage(hint) ?? undefined) : undefined) || undefined)
        const requested = out.requestedLanguage || hint
        const suggested = out.suggestedLanguage && serverLanguage(out.suggestedLanguage) !== serverLanguage(out.detectedLanguage || requested) ? out.suggestedLanguage : undefined
        setNotice({ detected: out.detectedLanguage || undefined, uncertain: !!out.languageUncertain, suggested, incomplete: !!out.possiblyIncomplete })
        setAnnounce(['Transcription ready. Check the text, then press Add.', out.detectedLanguage ? `Detected language: ${languageLabel(out.detectedLanguage)}.` : ''].filter(Boolean).join(' '))
      } catch (e) {
        failWith(e)
        setAnnounce('Transcription failed.')
      } finally {
        setTranscribing(false)
      }
    },
    [setText, failWith],
  )

  const transcribeUploadedFile = useCallback(
    async (file: File, hint: string) => {
      setFailure(undefined)
      setNotice(undefined)
      setTranscribing(true)
      try {
        const out = await aiApi.transcribe(file, hint, 0)
        const text = (out.transcript ?? '').trim()
        if (!text) {
          setFailure({ message: noSpeechMessage(what), canRetry: false })
          return
        }
        setText((prev) => mergeTranscript(prev, undefined, text).slice(0, MAX_TEXT))
        setUsedVoice(true)
        setDetectedLanguage(out.detectedLanguage || (hint !== AUTO ? (serverLanguage(hint) ?? undefined) : undefined) || undefined)
        const requested = out.requestedLanguage || hint
        const suggested = out.suggestedLanguage && serverLanguage(out.suggestedLanguage) !== serverLanguage(out.detectedLanguage || requested) ? out.suggestedLanguage : undefined
        setNotice({ detected: out.detectedLanguage, uncertain: !!out.languageUncertain, suggested, incomplete: !!out.possiblyIncomplete })
        setAnnounce('Audio converted to text. Review the transcript before capture.')
      } catch (error) {
        failWith(error)
      } finally {
        setTranscribing(false)
        pendingUpload.current = undefined
      }
    },
    [setText, failWith, what],
  )

  const transcribeUpload = useCallback(
    async (file: File) => {
      if (!connectivity.isOnline()) {
        setFailure({ message: offlineTranscribeMessage(what), canRetry: true })
        return
      }
      if (plan.mode === 'consent-needed') {
        pendingUpload.current = file
        lastHint.current = voiceLanguage
        setConsentOpen('upload')
        return
      }
      if (plan.mode !== 'server') {
        setFailure({ message: consentDeclinedMessage(what), canRetry: false })
        return
      }
      lastHint.current = voiceLanguage
      await transcribeUploadedFile(file, voiceLanguage)
    },
    [plan.mode, voiceLanguage, transcribeUploadedFile, what],
  )

  const begin = useCallback(
    async (cm: Capture) => {
      setCaptureMode(cm)
      lastHint.current = voiceLanguage
      setFailure(undefined)
      setNotice(undefined)
      setInfo(undefined)
      setInterim('')
      if (cm === 'server') {
        try {
          await recorder.start()
        } catch {
          return // recorder.error says why (permission denied, no device, ...)
        }
        // 120 s hard cap (contract §2): stop automatically and say so.
        clearLimit()
        limitTimer.current = window.setTimeout(() => void stopRef.current('limit'), MAX_RECORDING_MS)
        setAnnounce(voiceLanguage === AUTO ? 'Recording. The text appears after you stop.' : 'Recording. Press Escape to stop.')
      } else if (speech.start()) {
        setUsedVoice(true)
        setAnnounce(what === 'the expense' ? 'Listening — say what you spent' : 'Listening — go ahead')
      }
    },
    [recorder, speech, voiceLanguage],
  )

  const pause = useCallback(() => {
    clearLimit()
    if (captureMode === 'server' && recorder.state === 'recording') {
      recorder.pause()
      setAnnounce('Paused')
    } else if (captureMode === 'on-device' && speech.listening) {
      speech.stop()
      setDictatingPaused(true)
      setAnnounce('Paused')
    }
  }, [captureMode, recorder, speech])

  const resume = useCallback(() => {
    if (captureMode === 'server' && recorder.state === 'paused') {
      recorder.resume()
      clearLimit()
      limitTimer.current = window.setTimeout(() => void stopRef.current('limit'), Math.max(1000, MAX_RECORDING_MS - recorder.elapsedMs))
      setAnnounce('Recording resumed')
    } else if (captureMode === 'on-device' && dictatingPaused) {
      setDictatingPaused(false)
      speech.start()
      setAnnounce('Listening resumed')
    }
  }, [captureMode, recorder, speech, dictatingPaused])

  const stop = useCallback(async (reason?: 'limit') => {
    if (stopping.current) return
    stopping.current = true
    clearLimit()
    setDictatingPaused(false)
    if (reason === 'limit') setInfo(TOO_LONG_INFO)
    try {
      if (captureMode === 'on-device') {
        speech.stop()
        setInterim('')
        setAnnounce('Stopped listening')
        return
      }
      const res = await recorder.stop()
      if (!res) {
        setFailure({ message: nothingRecordedMessage(what), canRetry: false })
        return
      }
      retained.current = { blob: res.blob, durationMs: res.durationMs }
      setHasRecording(true)
      await transcribeRecording(lastHint.current)
    } finally {
      stopping.current = false
    }
  }, [captureMode, recorder, speech, transcribeRecording])

  useEffect(() => {
    stopRef.current = stop
  }, [stop])
  useEffect(() => clearLimit, [])

  // Esc stops an active capture.
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void stop()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, stop])

  const onMicClick = () => {
    if (transcribing) return
    if (paused) resume()
    else if (active) void stop()
    else if (plan.mode === 'consent-needed') setConsentOpen('start')
    else if (plan.mode === 'server') void begin('server')
    else if (plan.mode === 'on-device') void begin('on-device')
  }

  const allowConsent = async () => {
    await voice().setConsent(true)
    const intent = consentOpen
    setConsentOpen(null)
    if (intent === 'retry') void transcribeRecording(lastHint.current)
    else if (intent === 'upload' && pendingUpload.current) void transcribeUploadedFile(pendingUpload.current, lastHint.current)
    else void begin('server')
  }

  const declineConsent = () => {
    const intent = consentOpen
    setConsentOpen(null)
    pendingUpload.current = undefined
    voice().setConsentDeclined(true)
    if (intent === 'retry' || intent === 'upload') setFailure({ message: consentDeclinedMessage(what), canRetry: false })
    setAnnounce('Voice transcription is off. You can dictate on this device by choosing a language.')
  }

  /** Forget the current capture (after saving or cancelling) so the next one starts clean. */
  const reset = () => {
    recorder.reset()
    retained.current = undefined
    pendingUpload.current = undefined
    setHasRecording(false)
    setDictatingPaused(false)
    setUsedVoice(false)
    setDetectedLanguage(undefined)
    setNotice(undefined)
    setFailure(undefined)
    setInfo(undefined)
    setInterim('')
  }

  return {
    voiceLanguage,
    setVoiceLanguage: (l: string) => useVoiceStore.getState().setVoiceLanguage(l),
    speechConfig,
    plan,
    micBlock,
    active,
    recording,
    paused,
    dictating,
    transcribing,
    elapsedMs: recorder.elapsedMs,
    interim,
    failure,
    notice,
    info,
    announce,
    recorderError: recorder.error,
    speechError: speech.error,
    consentOpen,
    usedVoice,
    /** Language to send with /ai/parse-expense. */
    parseLanguage: parseLanguage({ usedVoice, detectedLanguage, selected: voiceLanguage, profile: profileLanguage }),
    onMicClick,
    pause,
    resume,
    stop,
    transcribeUpload,
    allowConsent,
    declineConsent,
    retry: () => void transcribeRecording(lastHint.current),
    transcribeAs: (code: string) => void transcribeRecording(code),
    canRetry: hasRecording,
    reset,
  }
}
