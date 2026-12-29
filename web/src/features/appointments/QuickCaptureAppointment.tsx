import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Keyboard, Mic, Pause, PencilLine, Play, Sparkles, Square } from 'lucide-react'
import { appointmentsApi, type ParsedAppointment } from '@/api/services'
import { SpeechConsentDialog } from '@/components/intake/SpeechConsentDialog'
import { Button, Card, Segmented, Spinner, Textarea } from '@/components/ui/primitives'
import { CelebrationVoiceNotices } from '@/features/celebrations/CelebrationVoiceNotices'
import { useQuickVoice } from '@/features/expenses/useQuickVoice'
import { cn } from '@/lib/format'
import { AUTO, DEVICE_ONLY_GROUP_LABEL, DEVICE_ONLY_LANGUAGE_OPTIONS, SERVER_LANGUAGE_OPTIONS } from '@/lib/voice/languages'
import { AUTO_NEEDS_SERVER_MESSAGE } from '@/lib/voice/plan'
import { useAuthStore } from '@/store/authStore'
import { useSyncStore } from '@/store/syncStore'
import { useT } from '@/i18n'

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function QuickCaptureAppointment({
  onFillForm,
  onManual,
  initialText,
  onInitialConsumed,
}: {
  onFillForm: (prefill: ParsedAppointment) => void
  onManual: () => void
  initialText?: string
  onInitialConsumed?: () => void
}) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const online = useSyncStore((s) => s.online)
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'voice' | 'type'>('voice')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const v = useQuickVoice({ setText, profileLanguage: user?.language })
  const { voiceLanguage } = v
  const micTitle = v.micBlock === 'checking' ? 'Checking voice input…' : v.micBlock === 'auto' ? AUTO_NEEDS_SERVER_MESSAGE : v.micBlock ? t('Voice input isn’t available here') : undefined
  const micDisabled = !v.active && (!!v.micBlock || v.transcribing)

  const handledInitialRef = useRef<string | undefined>(undefined)

  async function parse(override?: string) {
    const input = (override ?? text).trim()
    if (input.length < 2) {
      setMessage(t('Type or speak the appointment details first, e.g. “Appointment with Praja tomorrow at 5pm”.'))
      inputRef.current?.focus()
      return
    }
    if (v.active) v.onMicClick()
    setBusy(true)
    setMessage(undefined)
    try {
      const res = await appointmentsApi.parse({
        text: input,
        language: v.parseLanguage,
        timezone: user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
        referenceTime: new Date().toISOString(),
        source: override ? 'voice' : v.usedVoice ? 'voice' : 'text',
      })
      v.reset()
      setText('')
      onFillForm(res.appointment)
    } catch (e) {
      setMessage((e as Error).message || t('Could not understand the appointment details. Try editing or book manually.'))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const clean = initialText?.trim()
    if (!clean || handledInitialRef.current === clean) return
    handledInitialRef.current = clean
    setText(clean)
    onInitialConsumed?.()
    void parse(clean)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText])

  return (
    <Card className="p-4 sm:p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void parse()
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented<'voice' | 'type'>
            label={t('Input mode')}
            value={mode}
            onChange={(m) => {
              if (v.active) v.onMicClick()
              setMode(m)
            }}
            options={[
              { value: 'voice', label: t('Voice'), icon: <Mic className="h-4 w-4" aria-hidden /> },
              { value: 'type', label: t('Type'), icon: <Keyboard className="h-4 w-4" aria-hidden /> },
            ]}
          />
          <select
            aria-label={t('Voice language')}
            value={voiceLanguage}
            disabled={v.active || v.transcribing}
            onChange={(e) => v.setVoiceLanguage(e.target.value)}
            className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none disabled:opacity-50"
          >
            {SERVER_LANGUAGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.value === AUTO ? t('Auto') : o.label}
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
        </div>

        {mode === 'voice' && (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="relative flex h-28 w-28 items-center justify-center">
              {v.active && <span className="animate-pulse-ring absolute inset-2 rounded-full bg-brand" aria-hidden />}
              <button
                type="button"
                onClick={v.onMicClick}
                disabled={micDisabled}
                aria-pressed={v.active}
                aria-label={v.recording ? t('Stop recording') : v.dictating ? t('Stop dictation') : v.transcribing ? t('Transcribing') : t('Speak appointment details')}
                title={micTitle}
                className={cn(
                  'relative flex h-24 w-24 items-center justify-center rounded-full shadow-lg transition-transform focus-visible:ring-4 focus-visible:ring-brand-soft focus-visible:outline-none active:scale-95 disabled:opacity-50',
                  v.active ? 'bg-danger text-white' : 'bg-brand text-brand-fg hover:bg-brand-strong',
                )}
              >
                {v.transcribing ? <Spinner label={t('Transcribing your recording')} /> : v.active ? <Square className="h-8 w-8" fill="currentColor" aria-hidden /> : <Mic className="h-9 w-9" aria-hidden />}
              </button>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className={cn('inline-flex items-center gap-1.5 font-medium', v.recording || v.dictating ? 'text-danger' : 'text-muted')}>
                <span className={cn('h-2 w-2 rounded-full', v.recording || v.dictating ? 'animate-pulse bg-danger' : v.paused ? 'bg-warning' : 'bg-surface-3')} aria-hidden />
                {v.recording ? t('Recording') : v.dictating ? t('Listening') : v.paused ? t('Paused') : v.transcribing ? t('Transcribing') : t('Tap to speak')}
              </span>
              <span className="font-mono text-fg tabular-nums" aria-label={t('Recording {time}', { time: mmss(v.elapsedMs) })}>
                {mmss(v.elapsedMs)}
              </span>
            </div>
            {v.active && (
              <div className="flex items-center gap-2">
                {v.paused ? (
                  <Button type="button" size="sm" variant="secondary" icon={<Play className="h-4 w-4" aria-hidden />} onClick={v.resume}>
                    {t('Resume')}
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="secondary" icon={<Pause className="h-4 w-4" aria-hidden />} onClick={v.pause}>
                    {t('Pause')}
                  </Button>
                )}
                <Button type="button" size="sm" variant="danger" icon={<Square className="h-4 w-4" aria-hidden />} onClick={() => void v.stop()}>
                  {t('Stop')}
                </Button>
              </div>
            )}
          </div>
        )}

        <div>
          <label htmlFor="quick-appointment" className="mb-1.5 block text-sm font-medium text-fg">
            {mode === 'voice' ? t('Transcript') : t('Describe your appointment')}
          </label>
          <Textarea
            ref={inputRef}
            id="quick-appointment"
            rows={3}
            value={v.dictating && v.interim ? `${text} ${v.interim}`.trim() : text}
            onChange={(e) => {
              setText(e.target.value)
              setMessage(undefined)
            }}
            placeholder={mode === 'voice' ? t('Your words will appear here…') : t('e.g. I want an appointment with Praja tomorrow at 5pm at Indiranagar clinic for 45 minutes')}
            maxLength={500}
            disabled={v.active || v.transcribing}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="flex-1 sm:flex-none" loading={busy} disabled={busy || v.active || v.transcribing} icon={<Sparkles className="h-4 w-4" aria-hidden />}>
            {t('Fill form')}
          </Button>
          <Button type="button" variant="secondary" className="flex-1 sm:flex-none" icon={<PencilLine className="h-4 w-4" aria-hidden />} onClick={onManual} disabled={busy}>
            {t('Book manually')}
          </Button>
        </div>
      </form>

      {!online && (
        <p className="mt-2 text-xs text-subtle">
          {t('You’re offline. Connect to parse by AI, or use Book manually.')}
        </p>
      )}

      <CelebrationVoiceNotices v={v} setVoiceLanguage={v.setVoiceLanguage} />
      {message && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{message}</span>
        </div>
      )}

      {v.speechConfig && <SpeechConsentDialog open={!!v.consentOpen} disclosure={v.speechConfig.consent.disclosure} onAllow={v.allowConsent} onDecline={v.declineConsent} />}
    </Card>
  )
}
