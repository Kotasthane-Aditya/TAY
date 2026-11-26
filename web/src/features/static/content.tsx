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
import { useT, tx } from '@/i18n'

// ---------- About ----------

const CAPABILITIES = [
  { icon: Mic, title: tx('Voice & form intake'), body: tx('Speak naturally or type into a structured form. Continuous dictation can capture several tasks in one go.') },
  { icon: Bot, title: tx('AI extraction'), body: tx('The assistant identifies the action item, deadline, category, priority and any follow-up — and shows its confidence for each.') },
  { icon: CalendarClock, title: tx('Follow-ups & carry-forward'), body: tx('Follow-ups are scheduled automatically, and unfinished work carries forward so nothing silently drops off.') },
  { icon: Hash, title: tx('Team assignment & numbering'), body: tx('Assign to people or teams, with category-based numbers such as HR-0042 for easy reference.') },
  { icon: BarChart3, title: tx('Reports & insights'), body: tx('Completion rates, turnaround times, overdue trends and workload by employee or category, exportable.') },
  { icon: WifiOff, title: tx('Works offline'), body: tx('Capture and update tasks without a connection. Changes sync automatically and conflicts are surfaced for review.') },
  { icon: Languages, title: tx('Multilingual'), body: tx('Dictate in English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali and more.') },
  { icon: ShieldCheck, title: tx('You stay in control'), body: tx('Nothing the AI suggests is saved until you confirm it. Ambiguous dates always ask before saving.') },
]

export function AboutContent({ inApp }: DocProps) {
  const { t } = useT()
  return (
    <div className="space-y-12">
      <Card className="overflow-hidden">
        <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <p className="text-xs font-semibold tracking-wider text-brand-strong uppercase">{t('Our mission')}</p>
            <p className="mt-2 text-xl leading-relaxed font-medium text-fg">
              {t('Turn the things people say — in meetings, on calls, on the move — into clear, tracked work, so commitments are kept without the overhead of manual task entry.')}</p>
          </div>
          <span className="hidden h-20 w-20 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong md:flex" aria-hidden>
            <Compass className="h-10 w-10" />
          </span>
        </div>
      </Card>

      <Section title={t('What it does')}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-xl border border-border bg-surface p-4">
              <span className="mb-3 inline-flex rounded-lg bg-brand-soft p-2 text-brand-strong">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <h3 className="font-medium text-fg">{t(title)}</h3>
              <p className="mt-1 text-sm text-muted">{t(body)}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('Who it’s for')}>
        <div className="grid gap-4 md:grid-cols-2">
          <AudienceCard
            icon={UserIcon}
            title={t('Individuals')}
            body={t('Professionals, freelancers and anyone juggling commitments. Capture tasks by voice, get reminders, snooze sensibly and see your own productivity trends.')}
            points={[t('Personal categories & numbering'), t('Reminders, snooze and follow-ups'), t('Calendar sync (Google, Outlook)')]}
          />
          <AudienceCard
            icon={Building2}
            title={t('Businesses')}
            body={t('Teams that need accountability. Administrators assign and track work, approve deadline extensions, configure escalation rules and report on performance.')}
            points={[t('Roles & permissions'), t('Bulk upload and exports'), t('Organisation branding and notification rules')]}
          />
        </div>
      </Section>

      <Section title={t('The company')}>
        <Card className="p-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-xl">
              <h3 className="font-semibold text-fg">{COMPANY.name}</h3>
              <p className="mt-2 text-sm text-muted">
                {t('{product} is built by {company}, a software company based in {city}. We build practical AI products for small and growing businesses, with a focus on Indian languages, low-connectivity environments and privacy by design.', { product: COMPANY.product, company: COMPANY.name, city: COMPANY.city })}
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
                {t('Contact us')}</Button>
            </Link>
            <Link to={docHref('support', inApp)}>
              <Button variant="ghost" size="sm" icon={<LifeBuoy className="h-4 w-4" aria-hidden />}>
                {t('Support center')}</Button>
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

export function NotFoundContent({ homeTo = '/', homeLabel }: { homeTo?: string; homeLabel?: string }) {
  const { t } = useT()
  return (
    <div className="flex flex-col items-center px-4 py-20 text-center">
      <p className="text-6xl font-bold tracking-tight text-brand-strong tabular-nums">404</p>
      <h1 className="mt-4 text-xl font-semibold text-fg">{t('We couldn’t find that page')}</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">{t('The link may be broken, or the page may have moved. Check the address, or head back to somewhere familiar.')}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link to={homeTo}>
          <Button>{homeLabel ?? t('Go home')}</Button>
        </Link>
        <Link to="/app/help/support">
          <Button variant="ghost" icon={<LifeBuoy className="h-4 w-4" aria-hidden />}>
            {t('Get help')}</Button>
        </Link>
      </div>
    </div>
  )
}

// ---------- Registry ----------

// Titles are translation keys: render them with t(title).
export const DOCS: Record<DocKey, { title: string; subtitle: string; icon: typeof FileText; Component: ComponentType<DocProps> }> = {
  about: { title: tx('About tay.co.in'), subtitle: tx('An AI task manager that turns what you say into tracked, followed-up work.'), icon: Compass, Component: AboutContent },
  support: { title: tx('Support center'), subtitle: tx('Answers to common questions and ways to reach us.'), icon: LifeBuoy, Component: SupportContent },
  contact: { title: tx('Contact us'), subtitle: tx('Questions, feedback or a problem? We usually reply within one business day.'), icon: Mail, Component: ContactContent },
  terms: { title: tx('Terms of Use'), subtitle: tx('The rules for using tay.co.in.'), icon: FileText, Component: TermsContent },
  privacy: { title: tx('Privacy Policy'), subtitle: tx('What we collect, why, and the choices you have.'), icon: ShieldCheck, Component: PrivacyContent },
}

export const isDocKey = (v?: string): v is DocKey => !!v && v in DOCS

