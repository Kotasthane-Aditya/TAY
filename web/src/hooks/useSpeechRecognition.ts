// Browser speech-to-text (Web Speech API) with continuous dictation.
// Browsers end a recognition session after a pause in speech; while the caller still wants to
// listen we transparently start a new session so dictation feels continuous.
import { useCallback, useEffect, useRef, useState } from 'react'

// ---- Minimal Web Speech API typings (no @types package available) ----
interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}
interface SpeechRecognitionResultLike {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: SpeechRecognitionAlternativeLike
}
interface SpeechRecognitionResultListLike {
  readonly length: number
  [index: number]: SpeechRecognitionResultLike
}
interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number
  readonly results: SpeechRecognitionResultListLike
}
interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string
  readonly message?: string
}
interface SpeechRecognitionLike extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: SpeechRecognitionEventLike) => void) | null
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getCtor(): SpeechRecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export interface SpeechRecognitionOptions {
  lang: string
  onFinal?: (text: string) => void
  onInterim?: (text: string) => void
}

const FATAL: Record<string, string> = {
  'not-allowed': 'Microphone permission was denied for speech recognition.',
  'service-not-allowed': 'Speech recognition is not allowed in this browser.',
  'audio-capture': 'No microphone was found for speech recognition.',
  network: 'Speech recognition needs a network connection. Your audio is still being recorded.',
  'language-not-supported': 'This language is not supported by your browser’s speech recognition.',
}

export function useSpeechRecognition({ lang, onFinal, onInterim }: SpeechRecognitionOptions) {
  const supported = !!getCtor()
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string>()

  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const wantRef = useRef(false)
  const restartTimer = useRef<number | null>(null)
  const cb = useRef({ onFinal, onInterim })
  cb.current = { onFinal, onInterim }
  const langRef = useRef(lang)
  langRef.current = lang

  const clearRestart = () => {
    if (restartTimer.current !== null) window.clearTimeout(restartTimer.current)
    restartTimer.current = null
  }

  const spawn = useCallback(() => {
    const Ctor = getCtor()
    if (!Ctor) return
    const rec = new Ctor()
    rec.lang = langRef.current
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1
    rec.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        const text = r[0]?.transcript ?? ''
        if (r.isFinal) {
          const t = text.trim()
          if (t) cb.current.onFinal?.(t)
        } else interim += text
      }
      cb.current.onInterim?.(interim.trim())
    }
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return
      const fatal = FATAL[e.error]
      setError(fatal ?? `Speech recognition error: ${e.error}`)
      if (fatal) wantRef.current = false
    }
    rec.onend = () => {
      cb.current.onInterim?.('')
      if (wantRef.current && recRef.current === rec) {
        // Browsers stop after silence; keep dictation going.
        clearRestart()
        restartTimer.current = window.setTimeout(() => {
          if (!wantRef.current) return
          try {
            spawn()
          } catch {
            wantRef.current = false
            setListening(false)
          }
        }, 150)
      } else if (recRef.current === rec) {
        recRef.current = null
        setListening(false)
      }
    }
    recRef.current = rec
    rec.start()
  }, [])

  const start = useCallback(() => {
    if (!getCtor()) return false
    setError(undefined)
    wantRef.current = true
    clearRestart()
    try {
      recRef.current?.abort()
    } catch {
      /* ignore */
    }
    try {
      spawn()
      setListening(true)
      return true
    } catch (e) {
      wantRef.current = false
      setError((e as Error).message || 'Could not start speech recognition.')
      setListening(false)
      return false
    }
  }, [spawn])

  const stop = useCallback(() => {
    wantRef.current = false
    clearRestart()
    const rec = recRef.current
    if (rec) {
      try {
        rec.stop()
      } catch {
        /* ignore */
      }
    }
    setListening(false)
  }, [])

  useEffect(
    () => () => {
      wantRef.current = false
      clearRestart()
      const rec = recRef.current
      recRef.current = null
      if (rec) {
        rec.onend = null
        rec.onresult = null
        try {
          rec.abort()
        } catch {
          /* ignore */
        }
      }
    },
    [],
  )

  return { supported, listening, error, start, stop }
}
