import { useState } from 'react'
import { Mic } from 'lucide-react'
import type { SpeechConsent } from '@/api/contracts'
import type { ApiError } from '@/api/http'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/primitives'

/** Shows the server-provided disclosure text. Allow runs `onAllow` (PUT consent); errors stay inside the dialog. */
export function SpeechConsentDialog({ open, disclosure, onAllow, onDecline }: { open: boolean; disclosure: SpeechConsent['disclosure']; onAllow: () => Promise<void>; onDecline: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const allow = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await onAllow()
    } catch (e) {
      const ae = e as ApiError
      setError(ae?.code === 'OFFLINE' || ae?.code === 'NETWORK' ? 'You’re offline. Try again when you’re connected.' : ae?.message || 'Could not save your choice. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onDecline()
      }}
      title={disclosure.title}
      footer={
        <>
          <Button variant="ghost" onClick={onDecline} disabled={busy}>
            Not now
          </Button>
          <Button onClick={() => void allow()} loading={busy} icon={<Mic className="h-4 w-4" aria-hidden />}>
            Allow
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-muted">
        <p>{disclosure.body}</p>
        {disclosure.bullets.length > 0 && (
          <ul className="list-disc space-y-1 pl-5">
            {disclosure.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        )}
        <p className="text-xs text-subtle">You can change this any time in Settings. “Not now” keeps dictation on this device.</p>
        <div aria-live="assertive">
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
