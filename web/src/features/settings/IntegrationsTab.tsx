import { useState } from 'react'
import { CalendarDays, Check, ExternalLink, Link2 } from 'lucide-react'
import { Badge, Button, Card } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { env } from '@/config/env'
import { useT, tx } from '@/i18n'

interface Provider {
  id: 'google' | 'outlook'
  name: string
  vendor: string
  ticket: string
  accent: string
  scopes: string[]
}

const PROVIDERS: Provider[] = [
  {
    id: 'google',
    name: 'Google Calendar',
    vendor: 'Google',
    ticket: 'TM-052',
    accent: '#1a73e8',
    scopes: [tx('Create events for tasks with deadlines'), tx('Update events when a deadline moves'), tx('Show follow-ups as reminders'), tx('Remove events when a task is deleted')],
  },
  {
    id: 'outlook',
    name: 'Outlook Calendar',
    vendor: 'Microsoft',
    ticket: 'TM-053',
    accent: '#0f6cbd',
    scopes: [tx('Create events for tasks with deadlines'), tx('Update events when a deadline moves'), tx('Show follow-ups as reminders'), tx('Works with Microsoft 365 and Outlook.com')],
  },
]

export function IntegrationsTab() {
  const { t } = useT()
  const [connecting, setConnecting] = useState<Provider | null>(null)
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t('Sync task deadlines and follow-ups to your calendar. We only access the calendar you choose, and you can disconnect at any time.')}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {PROVIDERS.map((p) => (
          <Card key={p.id} className="flex flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg text-white" style={{ background: p.accent }} aria-hidden>
                  <CalendarDays className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-fg">{p.name}</h3>
                  <p className="text-xs text-subtle">{t('by {vendor}', { vendor: p.vendor })}</p>
                </div>
              </div>
              <Badge>{t('Not connected')}</Badge>
            </div>
            <ul className="mt-4 flex-1 space-y-1.5">
              {p.scopes.map((s) => (
                <li key={s} className="flex gap-2 text-sm text-muted">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                  {t(s)}
                </li>
              ))}
            </ul>
            <Button className="mt-5 w-full" variant="secondary" icon={<Link2 className="h-4 w-4" aria-hidden />} onClick={() => setConnecting(p)}>
              {t('Connect {name}', { name: p.name })}
            </Button>
          </Card>
        ))}
      </div>

      <Modal
        open={!!connecting}
        onClose={() => setConnecting(null)}
        title={connecting ? t('Connect {name}', { name: connecting.name }) : ''}
        footer={
          <Button variant="secondary" onClick={() => setConnecting(null)}>
            {t('Got it')}</Button>
        }
      >
        {connecting && (
          <div className="space-y-4 text-sm text-muted">
            <p>
              {t('Connecting opens {vendor}’s secure sign-in page. After you approve access, you’re redirected back here and we start syncing tasks with deadlines to your calendar.', { vendor: connecting.vendor })}
            </p>
            <div className="rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-warning" role="note">
              <p className="font-medium">{t('Not available yet in this environment')}</p>
              <p className="mt-1">
                {env.useMock
                  ? t('The OAuth redirect will happen once the backend calendar integration ({ticket}) is configured. You are currently using demo data with no backend.', { ticket: connecting.ticket })
                  : t('The OAuth redirect will happen once the backend calendar integration ({ticket}) is configured on the server.', { ticket: connecting.ticket })}
              </p>
            </div>
            <div>
              <p className="mb-1.5 font-medium text-fg">{t('What will be requested')}</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>{t('Read your calendar list so you can pick one')}</li>
                <li>{t('Create, update and delete events that tay.co.in creates')}</li>
              </ul>
              <p className="mt-2 inline-flex items-center gap-1 text-xs text-subtle">
                <ExternalLink className="h-3 w-3" aria-hidden /> {t('We never read or modify events you created yourself.')}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
