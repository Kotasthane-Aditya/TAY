import { useEffect, useState } from 'react'
import { Mic } from 'lucide-react'
import type { ApiError } from '@/api/http'
import { Badge, Button, Card, CardHeader, Select, Spinner } from '@/components/ui/primitives'
import { AUTO, isServerCapable } from '@/lib/voice/languages'
import { fmtDate } from '@/lib/format'
import { toast } from '@/store/uiStore'
import { useVoiceStore, VOICE_LANGUAGE_SELECT_OPTIONS } from '@/store/voiceStore'
import { useSyncStore } from '@/store/syncStore'

const REASON_TEXT: Record<string, string> = {
  disabled: 'Server transcription is switched off for this service.',
  not_configured: 'Server transcription isn’t set up yet.',
  consent_storage_unavailable: 'Server transcription is temporarily unavailable.',
}

/** Voice-input preferences: device language and speech-transcription consent. */
export function VoiceInputCard() {
  const voiceLanguage = useVoiceStore((s) => s.voiceLanguage)
  const config = useVoiceStore((s) => s.config)
  const configState = useVoiceStore((s) => s.configState)
  const online = useSyncStore((s) => s.online)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (online) void useVoiceStore.getState().loadConfig(useVoiceStore.getState().configState === 'failed')
  }, [online])

  const change = async (granted: boolean) => {
    setBusy(true)
    setError(undefined)
    try {
      await useVoiceStore.getState().setConsent(granted)
      toast({ kind: 'success', title: granted ? 'Voice transcription allowed' : 'Voice transcription withdrawn' })
    } catch (e) {
      const ae = e as ApiError
      setError(ae?.code === 'OFFLINE' || ae?.code === 'NETWORK' ? 'You’re offline. This change needs a connection.' : ae?.message || 'Could not save your choice.')
    } finally {
      setBusy(false)
    }
  }

  const consent = config?.consent
  const granted = consent?.status === 'granted'

  return (
    <Card>
      <CardHeader title="Voice input" subtitle="Applies to this device. Choose the language you speak, or let the app detect it." />
      <div className="space-y-5 px-5 py-5">
        <Select
          label="Voice language"
          wrapperClassName="sm:w-72"
          value={voiceLanguage}
          onChange={(e) => useVoiceStore.getState().setVoiceLanguage(e.target.value)}
          options={VOICE_LANGUAGE_SELECT_OPTIONS}
          hint={
            voiceLanguage === AUTO
              ? 'Auto detects English, हिन्दी and मराठी after you stop recording. It needs server transcription.'
              : isServerCapable(voiceLanguage)
                ? 'Your recording is transcribed by the server when voice transcription is allowed.'
                : 'This language is dictated on this device only, using your browser’s speech recognition.'
          }
        />

        <div className="space-y-2 border-t border-border pt-4" aria-live="polite">
          <h3 className="text-sm font-medium text-fg">Speech transcription</h3>
          {configState === 'loading' && <Spinner label="Loading transcription settings" />}
          {configState === 'failed' && <p className="text-sm text-muted">{online ? 'Couldn’t load transcription settings. Dictation on this device still works.' : 'You’re offline. Connect to review transcription settings.'}</p>}
          {config && !config.enabled && <p className="text-sm text-muted">{(config.reason && REASON_TEXT[config.reason]) ?? 'Server transcription isn’t available.'} Dictation uses your browser on this device.</p>}
          {config && config.enabled && consent && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={granted ? 'success' : 'neutral'}>{granted ? 'Allowed' : consent.status === 'withdrawn' ? 'Withdrawn' : 'Not allowed'}</Badge>
                {granted && consent.grantedAt && <span className="text-xs text-subtle">since {fmtDate(consent.grantedAt)}</span>}
              </div>
              <p className="text-sm text-muted">{consent.disclosure.body}</p>
              {consent.disclosure.bullets.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                  {consent.disclosure.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {granted ? (
                  <Button variant="secondary" onClick={() => void change(false)} loading={busy}>
                    Withdraw
                  </Button>
                ) : (
                  <Button onClick={() => void change(true)} loading={busy} icon={<Mic className="h-4 w-4" aria-hidden />}>
                    Allow voice transcription
                  </Button>
                )}
                {error && (
                  <p role="alert" className="text-sm text-danger">
                    {error}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </Card>
  )
}
