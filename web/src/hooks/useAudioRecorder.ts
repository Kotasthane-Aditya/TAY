// Microphone capture: MediaRecorder for the audio blob + an AnalyserNode for live visualisation.
import { useCallback, useEffect, useRef, useState } from 'react'

export type RecorderState = 'idle' | 'recording' | 'paused' | 'stopped'
export type RecorderErrorKind = 'permission' | 'no-device' | 'unsupported' | 'unknown'

export interface RecorderError {
  kind: RecorderErrorKind
  message: string
}

export interface RecordingResult {
  blob: Blob
  durationMs: number
  mimeType: string
}

const PREFERRED_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return ''
  return PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
}

function toRecorderError(e: unknown): RecorderError {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return { kind: 'permission', message: 'Microphone access was blocked. Allow microphone access in your browser settings, or type your tasks instead.' }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { kind: 'no-device', message: 'No microphone was found. Connect a microphone or type your tasks instead.' }
  if (name === 'NotReadableError') return { kind: 'no-device', message: 'Your microphone is in use by another application.' }
  return { kind: 'unknown', message: (e as Error)?.message || 'Could not start recording.' }
}

export function useAudioRecorder() {
  const [state, setState] = useState<RecorderState>('idle')
  const [error, setError] = useState<RecorderError>()
  const [elapsedMs, setElapsedMs] = useState(0)
  const [result, setResult] = useState<RecordingResult>()

  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const bufRef = useRef<Uint8Array<ArrayBuffer> | null>(null)
  // Elapsed time accounting that survives pause/resume.
  const accumulatedRef = useRef(0)
  const segmentStartRef = useRef<number | null>(null)
  const timerRef = useRef<number | null>(null)
  const stopResolveRef = useRef<((r: RecordingResult | undefined) => void) | null>(null)

  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

  const currentElapsed = () => accumulatedRef.current + (segmentStartRef.current !== null ? performance.now() - segmentStartRef.current : 0)

  const stopTimer = () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    timerRef.current = null
  }
  const startTimer = () => {
    stopTimer()
    timerRef.current = window.setInterval(() => setElapsedMs(currentElapsed()), 200)
  }

  const teardown = useCallback(() => {
    stopTimer()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    analyserRef.current = null
    const ctx = ctxRef.current
    ctxRef.current = null
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {})
  }, [])

  const start = useCallback(async () => {
    setError(undefined)
    if (!supported) {
      const err: RecorderError = { kind: 'unsupported', message: 'Audio recording is not supported in this browser. Type your tasks instead.' }
      setError(err)
      throw err
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      streamRef.current = stream

      const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AC) {
        const ctx = new AC()
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 128
        analyser.smoothingTimeConstant = 0.75
        source.connect(analyser)
        ctxRef.current = ctx
        analyserRef.current = analyser
        bufRef.current = new Uint8Array(analyser.frequencyBinCount)
      }

      const mimeType = pickMimeType()
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
      }
      rec.onstop = () => {
        const type = rec.mimeType || mimeType || 'audio/webm'
        const r: RecordingResult = { blob: new Blob(chunksRef.current, { type }), durationMs: Math.round(currentElapsed()), mimeType: type }
        segmentStartRef.current = null
        accumulatedRef.current = r.durationMs
        setElapsedMs(r.durationMs)
        setResult(r)
        setState('stopped')
        teardown()
        stopResolveRef.current?.(r)
        stopResolveRef.current = null
      }
      recorderRef.current = rec
      rec.start(250)

      accumulatedRef.current = 0
      segmentStartRef.current = performance.now()
      setElapsedMs(0)
      setResult(undefined)
      setState('recording')
      startTimer()
    } catch (e) {
      teardown()
      const err = toRecorderError(e)
      setError(err)
      setState('idle')
      throw err
    }
  }, [supported, teardown])

  const pause = useCallback(() => {
    const rec = recorderRef.current
    if (!rec || rec.state !== 'recording') return
    rec.pause()
    accumulatedRef.current = currentElapsed()
    segmentStartRef.current = null
    stopTimer()
    setElapsedMs(accumulatedRef.current)
    void ctxRef.current?.suspend().catch(() => {})
    setState('paused')
  }, [])

  const resume = useCallback(() => {
    const rec = recorderRef.current
    if (!rec || rec.state !== 'paused') return
    rec.resume()
    segmentStartRef.current = performance.now()
    void ctxRef.current?.resume().catch(() => {})
    startTimer()
    setState('recording')
  }, [])

  const stop = useCallback((): Promise<RecordingResult | undefined> => {
    const rec = recorderRef.current
    if (!rec || rec.state === 'inactive') {
      teardown()
      return Promise.resolve(undefined)
    }
    return new Promise((resolve) => {
      stopResolveRef.current = resolve
      rec.stop()
    })
  }, [teardown])

  const reset = useCallback(() => {
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null
      rec.stop()
    }
    recorderRef.current = null
    teardown()
    accumulatedRef.current = 0
    segmentStartRef.current = null
    setElapsedMs(0)
    setResult(undefined)
    setError(undefined)
    setState('idle')
  }, [teardown])

  /** Latest frequency data (0..255 per bin), or null when not recording. Call from requestAnimationFrame. */
  const getLevels = useCallback((): Uint8Array | null => {
    const a = analyserRef.current
    const buf = bufRef.current
    if (!a || !buf) return null
    a.getByteFrequencyData(buf)
    return buf
  }, [])

  // Release the microphone if the component unmounts mid-recording.
  useEffect(
    () => () => {
      const rec = recorderRef.current
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null
        try {
          rec.stop()
        } catch {
          /* ignore */
        }
      }
      teardown()
    },
    [teardown],
  )

  return { supported, state, error, elapsedMs, result, start, pause, resume, stop, reset, getLevels }
}
