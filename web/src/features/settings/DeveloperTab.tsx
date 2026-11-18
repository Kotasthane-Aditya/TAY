import { useState } from 'react'
import { DatabaseZap, FlaskConical, WifiOff } from 'lucide-react'
import { Button, Card, CardHeader, Switch } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useAuthStore } from '@/store/authStore'
import { useSyncStore } from '@/store/syncStore'

/** Only rendered when env.useMock — tools for demoing offline mode and resetting seed data. */
export function DeveloperTab() {
  const simulatedOffline = useSyncStore((s) => s.simulatedOffline)
  const setSimulatedOffline = useSyncStore((s) => s.setSimulatedOffline)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const reset = async () => {
    setBusy(true)
    const { resetDb } = await import('@/api/mock/db')
    // Sign out first (while the session still exists), then reseed and reload cleanly.
    await useAuthStore.getState().logout()
    resetDb()
    window.location.assign('/login')
  }

  return (
    <div className="space-y-4">
      <div role="note" className="flex gap-2.5 rounded-lg border border-info/30 bg-info-soft px-4 py-3 text-sm text-info">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p>These tools are visible because the app is running against the in-browser mock API. They are hidden when a backend is configured.</p>
      </div>

      <Card>
        <CardHeader title="Connectivity" subtitle="Exercise the offline queue without disconnecting your network." />
        <div className="px-5 py-5">
          <Switch
            label={
              <span className="inline-flex items-center gap-2">
                <WifiOff className="h-4 w-4 text-subtle" aria-hidden /> Simulate offline
              </span>
            }
            description={simulatedOffline ? 'All API calls fail as offline. New tasks are queued and sync when you turn this off.' : 'Requests go to the mock API normally.'}
            checked={simulatedOffline}
            onChange={setSimulatedOffline}
          />
          <p className="sr-only" aria-live="polite">
            {simulatedOffline ? 'Offline simulation on' : 'Offline simulation off'}
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Demo data" subtitle="Stored in this browser’s local storage." />
        <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">Restore the original demo organisation, users, tasks and notifications. You’ll be signed out.</p>
          <Button variant="danger" className="shrink-0" icon={<DatabaseZap className="h-4 w-4" aria-hidden />} onClick={() => setConfirm(true)}>
            Reset demo data
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => void reset()}
        loading={busy}
        danger
        title="Reset all demo data?"
        confirmLabel="Reset and sign out"
        body="Every change made in this browser — tasks, users, categories, settings — will be replaced with the original seed data. This can’t be undone."
      />
    </div>
  )
}
