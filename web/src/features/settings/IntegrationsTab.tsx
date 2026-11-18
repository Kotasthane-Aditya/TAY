import { useState } from 'react'
import { CalendarDays, Check, ExternalLink, Link2 } from 'lucide-react'
import { Badge, Button, Card } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { env } from '@/config/env'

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
    scopes: ['Create events for tasks with deadlines', 'Update events when a deadline moves', 'Show follow-ups as reminders', 'Remove events when a task is deleted'],
  },
  {
    id: 'outlook',
    name: 'Outlook Calendar',
    vendor: 'Microsoft',
    ticket: 'TM-053',
    accent: '#0f6cbd',
    scopes: ['Create events for tasks with deadlines', 'Update events when a deadline moves', 'Show follow-ups as reminders', 'Works with Microsoft 365 and Outlook.com'],
  },
]

export function IntegrationsTab() {
  const [connecting, setConnecting] = useState<Provider | null>(null)
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Sync task deadlines and follow-ups to your calendar. We only access the calendar you choose, and you can disconnect at any time.</p>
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
                  <p className="text-xs text-subtle">by {p.vendor}</p>
                </div>
              </div>
              <Badge>Not connected</Badge>
            </div>
            <ul className="mt-4 flex-1 space-y-1.5">
              {p.scopes.map((s) => (
                <li key={s} className="flex gap-2 text-sm text-muted">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                  {s}
                </li>
              ))}
            </ul>
            <Button className="mt-5 w-full" variant="secondary" icon={<Link2 className="h-4 w-4" aria-hidden />} onClick={() => setConnecting(p)}>
              Connect {p.name}
            </Button>
          </Card>
        ))}
      </div>

      <Modal
        open={!!connecting}
        onClose={() => setConnecting(null)}
        title={connecting ? `Connect ${connecting.name}` : ''}
        footer={
          <Button variant="secondary" onClick={() => setConnecting(null)}>
            Got it
          </Button>
        }
      >
        {connecting && (
          <div className="space-y-4 text-sm text-muted">
            <p>
              Connecting opens {connecting.vendor}’s secure sign-in page. After you approve access, you’re redirected back here and we start syncing tasks with deadlines to your calendar.
            </p>
            <div className="rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-warning" role="note">
              <p className="font-medium">Not available yet in this environment</p>
              <p className="mt-1">
                The OAuth redirect will happen once the backend calendar integration ({connecting.ticket}) is configured
                {env.useMock ? '. You are currently using demo data with no backend.' : ' on the server.'}
              </p>
            </div>
            <div>
              <p className="mb-1.5 font-medium text-fg">What will be requested</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>Read your calendar list so you can pick one</li>
                <li>Create, update and delete events that tay.co.in creates</li>
              </ul>
              <p className="mt-2 inline-flex items-center gap-1 text-xs text-subtle">
                <ExternalLink className="h-3 w-3" aria-hidden /> We never read or modify events you created yourself.
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
