import { useCallback, useEffect, useRef, useState } from 'react'
import { aiApi } from '@/api/services'
import type { AudienceInfo } from '@/components/tasks/AudienceControl'
import { applyMode, lacksPeople, modeOf, sameIds, type AudienceMode } from '@/lib/audience'

const DEBOUNCE_MS = 900
const MIN_TITLE = 4

interface Options {
  /** Let the AI choose by itself while the task is being written (new organizational tasks). */
  auto: boolean
  online: boolean
  meId: string
  language?: string
  title: string
  description: string
  /** What was said, when the title was filled in from speech. */
  sourceText?: string
  value: string[]
  onChange: (ids: string[]) => void
}

/**
 * Chooses who a task is for while it is being written. The AI keeps the choice up to date until the person decides:
 * picking a mode fixes the mode (the AI still finds the people), picking people switches the AI off.
 */
export function useAudience(o: Options) {
  const latest = useRef(o)
  latest.current = o
  const [info, setInfo] = useState<AudienceInfo>({ status: 'idle' })
  const [fixedMode, setFixedMode] = useState<AudienceMode>()
  /** The AI wants other people but found nobody, so the mode cannot be read from the assignees. */
  const [wantedMode, setWantedMode] = useState<AudienceMode>()
  const [handPicked, setHandPicked] = useState(false)
  const seq = useRef(0)
  const askedFor = useRef('')
  const inFlight = useRef<Promise<boolean> | null>(null)

  const mode = fixedMode ?? wantedMode ?? modeOf(o.value, o.meId)
  const askMode = fixedMode === 'me' ? undefined : fixedMode
  const keyOf = (m?: AudienceMode) => {
    const { title, description, sourceText } = latest.current
    return JSON.stringify([title.trim(), description.trim(), sourceText ?? '', m ?? ''])
  }
  const ready = o.online && o.title.trim().length >= MIN_TITLE

  /** Resolves to true when the assignees changed. */
  const ask = useCallback((m?: 'others' | 'me_and_others'): Promise<boolean> => {
    const id = ++seq.current
    const { title, description, sourceText, language } = latest.current
    askedFor.current = keyOf(m)
    setInfo({ status: 'thinking' })
    const run = aiApi
      .suggestAssignees({ tasks: [{ key: 'form', title: title.trim(), description: description.trim().slice(0, 5000) || undefined, sourceText: sourceText?.slice(0, 2000) }], mode: m, language })
      .then((r) => {
        if (id !== seq.current) return false // the person decided, or the text moved on
        const s = r.suggestions[0]
        const before = latest.current.value
        setInfo({ status: 'suggested', group: s.group, needsPeople: s.needsPeople, confidence: s.confidence })
        if (!m) setFixedMode(undefined)
        // "Me and others" with nobody found is still that choice, not "only me".
        setWantedMode(s.needsPeople ? s.mode : undefined)
        latest.current.onChange(s.assigneeIds)
        return !sameIds(before, s.assigneeIds)
      })
      .catch(() => {
        if (id === seq.current) setInfo({ status: 'failed' })
        return false
      })
    inFlight.current = run
    return run
  }, [])

  const wanted = o.auto && !handPicked && fixedMode !== 'me'
  const key = keyOf(askMode)
  useEffect(() => {
    if (!wanted || !ready || key === askedFor.current) return
    const timer = window.setTimeout(() => void ask(askMode), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [wanted, ready, key, askMode, ask])

  const stop = () => {
    seq.current++
    inFlight.current = null
    setWantedMode(undefined)
    setInfo({ status: 'idle' })
  }

  const chooseMode = (m: AudienceMode) => {
    stop()
    setFixedMode(m)
    const next = applyMode(o.value, m, o.meId)
    o.onChange(next)
    if (m === 'me') return
    askedFor.current = keyOf(m)
    if (lacksPeople(next, m, o.meId) && ready) void ask(m)
  }

  const choosePeople = (ids: string[]) => {
    stop()
    setHandPicked(true)
    setFixedMode(undefined)
    o.onChange(ids)
  }

  const suggest = () => {
    setHandPicked(false)
    const m = fixedMode === 'me' ? undefined : fixedMode
    if (fixedMode === 'me') setFixedMode(undefined)
    void ask(m)
  }

  /** Before saving: finishes a suggestion that is due, so nobody is notified by surprise. True when the assignees just changed. */
  const settle = async (): Promise<boolean> => {
    if (!wanted || !ready) return false
    if (keyOf(askMode) !== askedFor.current) return ask(askMode)
    return info.status === 'thinking' && inFlight.current ? inFlight.current : false
  }

  const reset = () => {
    stop()
    setFixedMode(undefined)
    setHandPicked(false)
    askedFor.current = ''
  }

  return { mode, info, ready, incomplete: lacksPeople(o.value, mode, o.meId), chooseMode, choosePeople, suggest, settle, reset }
}
