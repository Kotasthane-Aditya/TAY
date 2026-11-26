import { useState } from 'react'
import { DatabaseZap, FlaskConical, WifiOff } from 'lucide-react'
import { Button, Card, CardHeader, Switch } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useAuthStore } from '@/store/authStore'
import { useSyncStore } from '@/store/syncStore'
import { useT } from '@/i18n'

/** Only rendered when env.useMock — tools for demoing offline mode and resetting seed data. */
export function DeveloperTab() {
  const { t } = useT()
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
        <p>{t('These tools are visible because the app is running against the in-browser mock API. They are hidden when a backend is configured.')}</p>
      </div>

      <Card>
        <CardHeader title={t('Connectivity')} subtitle={t('Exercise the offline queue without disconnecting your network.')} />
        <div className="px-5 py-5">
          <Switch
            label={
              <span className="inline-flex items-center gap-2">
                <WifiOff className="h-4 w-4 text-subtle" aria-hidden /> {t('Simulate offline')}
              </span>
            }
            description={simulatedOffline ? t('All API calls fail as offline. New tasks are queued and sync when you turn this off.') : t('Requests go to the mock API normally.')}
            checked={simulatedOffline}
            onChange={setSimulatedOffline}
          />
          <p className="sr-only" aria-live="polite">
            {simulatedOffline ? t('Offline simulation on') : t('Offline simulation off')}
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('Demo data')} subtitle={t('Stored in this browser’s local storage.')} />
        <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">{t('Restore the original demo organisation, users, tasks and notifications. You’ll be signed out.')}</p>
          <Button variant="danger" className="shrink-0" icon={<DatabaseZap className="h-4 w-4" aria-hidden />} onClick={() => setConfirm(true)}>
            {t('Reset demo data')}</Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => void reset()}
        loading={busy}
        danger
        title={t('Reset all demo data?')}
        confirmLabel={t('Reset and sign out')}
        body={t('Every change made in this browser — tasks, users, categories, settings — will be replaced with the original seed data. This can’t be undone.')}
      />
    </div>
  )
}
