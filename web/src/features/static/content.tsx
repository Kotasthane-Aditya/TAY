import type { ComponentType } from 'react'
import { Link } from 'react-router'
import {
  BarChart3,
  Bot,
  Building2,
  CalendarClock,
  Compass,
  FileText,
  Globe,
  Hash,
  Languages,
  LifeBuoy,
  Mail,
  MapPin,
  Mic,
  ShieldCheck,
  User as UserIcon,
  Users,
  WifiOff,
} from 'lucide-react'
import { Button, Card } from '@/components/ui/primitives'
import { COMPANY, docHref, Section, type DocKey, type DocProps } from './common'
import { ContactContent } from './contact'
import { PrivacyContent, TermsContent } from './legal'
import { SupportContent } from './support'

// ---------- About ----------

const CAPABILITIES = [
  { icon: Mic, title: 'Voice & form intake', body: 'Speak naturally or type into a structured form. Continuous dictation can capture several tasks in one go.' },
  { icon: Bot, title: 'AI extraction', body: 'The assistant identifies the action item, deadline, category, priority and any follow-up — and shows its confidence for each.' },
  { icon: CalendarClock, title: 'Follow-ups & carry-forward', body: 'Follow-ups are scheduled automatically, and unfinished work carries forward so nothing silently drops off.' },
  { icon: Hash, title: 'Team assignment & numbering', body: 'Assign to people or teams, with category-based numbers such as HR-0042 for easy reference.' },
  { icon: BarChart3, title: 'Reports & insights', body: 'Completion rates, turnaround times, overdue trends and workload by employee or category, exportable.' },
  { icon: WifiOff, title: 'Works offline', body: 'Capture and update tasks without a connection. Changes sync automatically and conflicts are surfaced for review.' },
  { icon: Languages, title: 'Multilingual', body: 'Dictate in English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali and more.' },
  { icon: ShieldCheck, title: 'You stay in control', body: 'Nothing the AI suggests is saved until you confirm it. Ambiguous dates always ask before saving.' },
]

export function AboutContent({ inApp }: DocProps) {
  return (
    <div className="space-y-12">
      <Card className="overflow-hidden">
        <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <p className="text-xs font-semibold tracking-wider text-brand-strong uppercase">Our mission</p>
            <p className="mt-2 text-xl leading-relaxed font-medium text-fg">
              Turn the things people say — in meetings, on calls, on the move — into clear, tracked work, so commitments are kept without the overhead of manual task entry.
            </p>
          </div>
          <span className="hidden h-20 w-20 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong md:flex" aria-hidden>
            <Compass className="h-10 w-10" />
          </span>
        </div>
      </Card>

      <Section title="What it does">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-xl border border-border bg-surface p-4">
              <span className="mb-3 inline-flex rounded-lg bg-brand-soft p-2 text-brand-strong">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <h3 className="font-medium text-fg">{title}</h3>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Who it’s for">
        <div className="grid gap-4 md:grid-cols-2">
          <AudienceCard
            icon={UserIcon}
            title="Individuals"
            body="Professionals, freelancers and anyone juggling commitments. Capture tasks by voice, get reminders, snooze sensibly and see your own productivity trends."
            points={['Personal categories & numbering', 'Reminders, snooze and follow-ups', 'Calendar sync (Google, Outlook)']}
          />
          <AudienceCard
            icon={Building2}
            title="Businesses"
            body="Teams that need accountability. Administrators assign and track work, approve deadline extensions, configure escalation rules and report on performance."
            points={['Roles & permissions', 'Bulk upload and exports', 'Organisation branding and notification rules']}
          />
        </div>
      </Section>

      <Section title="The company">
        <Card className="p-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-xl">
              <h3 className="font-semibold text-fg">{COMPANY.name}</h3>
              <p className="mt-2 text-sm text-muted">
                {COMPANY.product} is built by {COMPANY.name}, a software company based in {COMPANY.city}. We build practical AI products for small and growing businesses, with a focus on Indian languages, low-connectivity
                environments and privacy by design.
              </p>
            </div>
            <ul className="space-y-2 text-sm">
              <li className="flex items-center gap-2 text-muted">
                <MapPin className="h-4 w-4 text-subtle" aria-hidden /> {COMPANY.city}
              </li>
              <li className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-subtle" aria-hidden />
                <a href={COMPANY.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-brand-strong hover:underline">
                  {COMPANY.website}
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-subtle" aria-hidden />
                <a href={`mailto:${COMPANY.supportEmail}`} className="text-brand-strong hover:underline">
                  {COMPANY.supportEmail}
                </a>
              </li>
            </ul>
          </div>
          <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-5">
            <Link to={docHref('contact', inApp)}>
              <Button variant="secondary" size="sm" icon={<Mail className="h-4 w-4" aria-hidden />}>
                Contact us
              </Button>
            </Link>
            <Link to={docHref('support', inApp)}>
              <Button variant="ghost" size="sm" icon={<LifeBuoy className="h-4 w-4" aria-hidden />}>
                Support center
              </Button>
            </Link>
          </div>
        </Card>
      </Section>
    </div>
  )
}

function AudienceCard({ icon: Icon, title, body, points }: { icon: typeof Users; title: string; body: string; points: string[] }) {
  return (
    <Card className="p-6">
      <div className="flex items-center gap-3">
        <span className="rounded-lg bg-surface-2 p-2 text-brand-strong">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <h3 className="text-base font-semibold text-fg">{title}</h3>
      </div>
      <p className="mt-3 text-sm text-muted">{body}</p>
      <ul className="mt-4 space-y-1.5 text-sm text-fg">
        {points.map((p) => (
          <li key={p} className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
            {p}
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ---------- Not found ----------

export function NotFoundContent({ homeTo = '/', homeLabel = 'Go home' }: { homeTo?: string; homeLabel?: string }) {
  return (
    <div className="flex flex-col items-center px-4 py-20 text-center">
      <p className="text-6xl font-bold tracking-tight text-brand-strong tabular-nums">404</p>
      <h1 className="mt-4 text-xl font-semibold text-fg">We couldn’t find that page</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">The link may be broken, or the page may have moved. Check the address, or head back to somewhere familiar.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link to={homeTo}>
          <Button>{homeLabel}</Button>
        </Link>
        <Link to="/app/help/support">
          <Button variant="ghost" icon={<LifeBuoy className="h-4 w-4" aria-hidden />}>
            Get help
          </Button>
        </Link>
      </div>
    </div>
  )
}

// ---------- Registry ----------

export const DOCS: Record<DocKey, { title: string; subtitle: string; icon: typeof FileText; Component: ComponentType<DocProps> }> = {
  about: { title: 'About tay.co.in', subtitle: 'An AI task manager that turns what you say into tracked, followed-up work.', icon: Compass, Component: AboutContent },
  support: { title: 'Support center', subtitle: 'Answers to common questions and ways to reach us.', icon: LifeBuoy, Component: SupportContent },
  contact: { title: 'Contact us', subtitle: 'Questions, feedback or a problem? We usually reply within one business day.', icon: Mail, Component: ContactContent },
  terms: { title: 'Terms of Use', subtitle: 'The rules for using tay.co.in.', icon: FileText, Component: TermsContent },
  privacy: { title: 'Privacy Policy', subtitle: 'What we collect, why, and the choices you have.', icon: ShieldCheck, Component: PrivacyContent },
}

export const isDocKey = (v?: string): v is DocKey => !!v && v in DOCS

