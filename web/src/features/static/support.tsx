import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, Clock, Mail, MessageSquare, Phone, Search } from 'lucide-react'
import { Badge, Button, Card, EmptyState, Input } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { COMPANY, docHref, type DocProps } from './common'

interface Faq {
  q: string
  a: string
  topic: string
}

export const FAQS: Faq[] = [
  {
    topic: 'Voice capture',
    q: 'How do I add a task by voice?',
    a: 'Open the Voice assistant, tap the microphone and speak naturally — for example “Remind me to send the GST invoice to Mehta Traders by Friday 5pm and follow up on Monday”. Tap stop when you’re done. The assistant transcribes your speech and suggests one or more tasks for you to review. Continuous mode lets you dictate several tasks in one recording.',
  },
  {
    topic: 'Voice capture',
    q: 'Which languages can I speak in?',
    a: 'English (India and US), Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali, Spanish and French. Set your default in Settings → Preferences; you can switch language for a single recording on the capture screen.',
  },
  {
    topic: 'AI',
    q: 'How accurate is the AI, and can it save something wrong?',
    a: 'Each extracted field — action, deadline, category, priority, follow-up — shows a confidence score. Nothing is saved until you confirm it on the review screen, and ambiguous dates such as “next Friday” always ask you to pick the intended date. Your corrections are recorded (anonymously) to improve accuracy.',
  },
  {
    topic: 'Offline',
    q: 'Does the app work offline?',
    a: 'Yes. You can capture voice notes, create and update tasks without a connection. They’re queued on your device and sync automatically when you’re back online. If the same task was changed elsewhere in the meantime, it appears in Offline & sync as a conflict so you can choose which version to keep.',
  },
  {
    topic: 'Deadlines',
    q: 'How do deadline extensions work?',
    a: 'On a business account, if a task assigned to you can’t be finished in time, open it and choose “Request extension” with a new date and reason. Your manager or an approver can accept, reject or grant a different date. Individual users can simply edit their own deadlines.',
  },
  {
    topic: 'Deadlines',
    q: 'What is snooze?',
    a: 'Snooze pushes a reminder (or, for your own tasks, the deadline) to a later time — later today, tomorrow morning, next week or a custom time. Snoozes are logged in the task’s activity so managers can see history on assigned work.',
  },
  {
    topic: 'Follow-ups',
    q: 'What is carry-forward?',
    a: 'Unfinished tasks automatically roll over to the next day (or week, if your organisation prefers) instead of disappearing from view. Each task shows how many times it has been carried forward, and tasks that age past your organisation’s threshold are flagged on the admin dashboard.',
  },
  {
    topic: 'Follow-ups',
    q: 'How are follow-ups created?',
    a: 'If you say something like “and check back with them on Monday”, the AI suggests a follow-up with a date and urgency. You can also add one manually on any task. Due follow-ups appear on your dashboard and in Follow-ups, where you can mark them done or reschedule.',
  },
  {
    topic: 'Teams',
    q: 'What can admins, managers and employees do?',
    a: 'Administrators manage the organisation, employees, roles, categories, branding and notification rules. Managers typically assign tasks, approve extensions and view reports. Employees work on tasks assigned to them and their own tasks. Admins can create custom roles with exactly the permissions they need.',
  },
  {
    topic: 'Teams',
    q: 'Can I upload many tasks at once?',
    a: 'Yes. In the admin portal go to Tasks → Bulk upload and use the CSV/Excel template (title, description, category, priority, due date, assignee emails, tags). You’ll see a validation preview with row-level errors before anything is created.',
  },
  {
    topic: 'Reports',
    q: 'How do I export reports?',
    a: 'Open Reports in the admin portal, choose a date range and filters, then export to CSV or Excel. Exports include task numbers, assignees, status, due and completion dates. You need the “Export reports” permission.',
  },
  {
    topic: 'Integrations',
    q: 'Can I sync with Google Calendar or Outlook?',
    a: 'Calendar sync is configured in Settings → Integrations. Once connected, tasks with deadlines appear as calendar events and changes to the deadline update the event. You can disconnect at any time; existing events are removed.',
  },
  {
    topic: 'Account',
    q: 'How are task numbers like HR-0042 generated?',
    a: 'Each category has a 2–5 letter prefix and its own sequence. When you save a task in that category it gets the next number. Administrators can manage prefixes and, if needed, override a number on a task.',
  },
  {
    topic: 'Account',
    q: 'I forgot my password. What now?',
    a: 'On the sign-in page choose “Forgot password?”, enter your email and we’ll send a 6-digit code. Enter the code, then choose a new password. Codes expire after 10 minutes; you can request a new one after 30 seconds.',
  },
]

export function FaqAccordion({ items }: { items: Faq[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const base = useId()
  return (
    <Card className="divide-y divide-border">
      {items.map((f, i) => {
        const isOpen = open === f.q
        const btnId = `${base}-q${i}`
        const panelId = `${base}-a${i}`
        return (
          <div key={f.q}>
            <h3>
              <button
                id={btnId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? null : f.q)}
                className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left hover:bg-surface-2"
              >
                <span className="text-sm font-medium text-fg">{f.q}</span>
                <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-subtle transition-transform', isOpen && 'rotate-180')} aria-hidden />
              </button>
            </h3>
            <div id={panelId} role="region" aria-labelledby={btnId} hidden={!isOpen} className="px-5 pb-4">
              <Badge className="mb-2">{f.topic}</Badge>
              <p className="text-sm leading-relaxed text-muted">{f.a}</p>
            </div>
          </div>
        )
      })}
    </Card>
  )
}

export function SupportContent({ inApp }: DocProps) {
  const [q, setQ] = useState('')
  const [topic, setTopic] = useState<string>('All')
  const topics = useMemo(() => ['All', ...Array.from(new Set(FAQS.map((f) => f.topic)))], [])
  const results = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
    return FAQS.filter((f) => (topic === 'All' || f.topic === topic) && terms.every((t) => `${f.q} ${f.a} ${f.topic}`.toLowerCase().includes(t)))
  }, [q, topic])

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
      <div className="min-w-0 space-y-4">
        <Input
          type="search"
          aria-label="Search frequently asked questions"
          placeholder="Search questions — e.g. offline, snooze, export"
          leading={<Search className="h-4 w-4" />}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by topic">
          {topics.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={topic === t}
              onClick={() => setTopic(t)}
              className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', topic === t ? 'border-brand bg-brand-soft text-brand-strong' : 'border-border text-muted hover:text-fg')}
            >
              {t}
            </button>
          ))}
        </div>
        <p className="text-xs text-subtle" aria-live="polite">
          {results.length} {results.length === 1 ? 'question' : 'questions'}
        </p>
        {results.length ? (
          <FaqAccordion items={results} />
        ) : (
          <Card>
            <EmptyState
              icon={<Search className="h-6 w-6" />}
              title="No matching questions"
              body="Try different words, or send us a message and we’ll help."
              action={
                <Link to={docHref('contact', inApp)}>
                  <Button variant="secondary">Contact support</Button>
                </Link>
              }
            />
          </Card>
        )}
      </div>

      <aside className="space-y-4">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-fg">Support channels</h2>
          <ul className="mt-4 space-y-4 text-sm">
            <li className="flex gap-3">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
              <span>
                <span className="block text-xs text-subtle">Email</span>
                <a href={`mailto:${COMPANY.supportEmail}`} className="text-brand-strong hover:underline">
                  {COMPANY.supportEmail}
                </a>
              </span>
            </li>
            <li className="flex gap-3">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
              <span>
                <span className="block text-xs text-subtle">Phone</span>
                <a href={`tel:${COMPANY.phone.replace(/\s/g, '')}`} className="text-brand-strong hover:underline">
                  {COMPANY.phone}
                </a>
              </span>
            </li>
            <li className="flex gap-3">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
              <span>
                <span className="block text-xs text-subtle">Hours</span>
                <span className="text-fg">{COMPANY.hours}</span>
              </span>
            </li>
          </ul>
        </Card>
        <Card className="p-5">
          <span className="inline-flex rounded-lg bg-brand-soft p-2 text-brand-strong">
            <MessageSquare className="h-5 w-5" aria-hidden />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-fg">Still need help?</h2>
          <p className="mt-1 text-sm text-muted">Send a message and we’ll get back within one business day with a ticket reference.</p>
          <Link to={docHref('contact', inApp)} className="mt-4 block">
            <Button className="w-full">Contact us</Button>
          </Link>
        </Card>
      </aside>
    </div>
  )
}
