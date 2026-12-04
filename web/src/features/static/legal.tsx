import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CalendarDays } from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { COMPANY, docHref, type DocProps } from './common'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'
import { fmtPattern } from '@/lib/format'

export const LEGAL_LAST_UPDATED = '1 October 2026'

interface LegalSection {
  id: string
  title: string
  body: ReactNode
}

const P = ({ children }: { children: ReactNode }) => <p className="text-sm leading-relaxed text-muted">{children}</p>
const UL = ({ items }: { items: ReactNode[] }) => (
  <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted marker:text-subtle">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
)
const Strong = ({ children }: { children: ReactNode }) => <strong className="font-medium text-fg">{children}</strong>

function LegalDoc({ sections, intro, kind }: { sections: LegalSection[]; intro: ReactNode; kind: 'terms' | 'privacy' }) {
  const { t } = useT()
  return (
    <div className="grid gap-8 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={kind === 'terms' ? t('Terms of Use contents') : t('Privacy Policy contents')} className="lg:sticky lg:top-24 lg:self-start">
        <Card className="p-4">
          <p className="mb-2 text-xs font-semibold tracking-wider text-subtle uppercase">{t('On this page')}</p>
          <ol className="space-y-1 text-sm">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded px-1.5 py-1 text-muted hover:bg-surface-2 hover:text-fg">
                  <span className="mr-1.5 text-subtle tabular-nums">{i + 1}.</span>
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </Card>
      </nav>

      <article className="min-w-0 space-y-8">
        <div className="space-y-4">
          <p className="inline-flex items-center gap-1.5 text-xs text-subtle">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden />{' '}
            {rich(t('Last updated: {date}'), { date: <time dateTime="2026-10-01">{fmtPattern(new Date(2026, 9, 1), 'd MMMM yyyy', { day: 'numeric', month: 'long', year: 'numeric' })}</time> })}
          </p>
          <div role="note" className="flex gap-2.5 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>
              <span className="font-semibold">{t('Template — pending legal review.')}</span>{' '}
              {kind === 'terms' ? t('This terms of use is a working draft provided for product development and is not yet legally binding. Final wording will be published after review by counsel.') : t('This privacy policy is a working draft provided for product development and is not yet legally binding. Final wording will be published after review by counsel.')}
            </p>
          </div>
          <P>{intro}</P>
        </div>
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-24 space-y-3 border-t border-border pt-6">
            <h2 id={`${s.id}-h`} className="text-base font-semibold text-fg">
              {i + 1}. {s.title}
            </h2>
            {s.body}
          </section>
        ))}
      </article>
    </div>
  )
}

// ---------------------------------------------------------------------------

export function TermsContent({ inApp }: DocProps) {
  const { t } = useT()
  const sections: LegalSection[] = [
    {
      id: 'acceptance',
      title: t('Acceptance of terms'),
      body: (
        <P>
          {rich(t('By creating an account or using {product} (the “Service”), you agree to these Terms of Use and to our {privacy}. If you use the Service on behalf of an organisation, you confirm you are authorised to accept these terms for it, and “you” includes that organisation.', { product: COMPANY.product }), {
            privacy: (
              <Link to={docHref('privacy', inApp)} className="text-brand-strong underline">
                {t('Privacy Policy')}
              </Link>
            ),
          })}
        </P>
      ),
    },
    {
      id: 'service',
      title: t('The Service'),
      body: (
        <>
          <P>
            {t('The Service is provided by {company}, {city} (“Tablabs”, “we”, “us”). It lets you capture tasks by voice or form, uses artificial intelligence to suggest task details, and helps you and your team track, assign, follow up on and report on work.', { company: COMPANY.name, city: COMPANY.city })}
          </P>
          <P>{t('We may add, change or remove features over time. Where a change materially reduces functionality you rely on, we will give reasonable notice.')}</P>
        </>
      ),
    },
    {
      id: 'accounts',
      title: t('Accounts and security'),
      body: (
        <UL
          items={[
            t('You must provide accurate registration details and verify your email or phone with a one-time code.'),
            t('You are responsible for keeping your password confidential and for all activity under your account.'),
            t('Tell us immediately at {email} if you suspect unauthorised access.', { email: COMPANY.supportEmail }),
            t('You must be at least 18 years old, or the age of majority where you live, to create an account.'),
          ]}
        />
      ),
    },
    {
      id: 'business',
      title: t('Business accounts and roles'),
      body: (
        <>
          <P>
            {t('The person who creates a business organisation becomes its first administrator. Administrators control who can join, which roles and permissions they hold, organisation branding, notification and escalation rules, and may deactivate employee accounts.')}</P>
          <P>{t('Task data created within an organisation belongs to that organisation. When an employee is deactivated, their organisation tasks remain available to the organisation’s administrators.')}</P>
        </>
      ),
    },
    {
      id: 'voice-ai',
      title: t('Voice capture and AI suggestions'),
      body: (
        <>
          <P>
            {rich(t('Voice recordings you make are converted to text and analysed to suggest an action item, deadline, category, priority and follow-up. {warning} You must review each suggestion before saving it; the Service requires explicit confirmation of ambiguous dates.'), {
              warning: <Strong>{t('AI suggestions can be wrong.')}</Strong>,
            })}
          </P>
          <P>{t('You are responsible for the tasks you save, including their deadlines and assignees. Do not rely on the Service as the sole record for safety-critical, legal or medical deadlines.')}</P>
        </>
      ),
    },
    {
      id: 'acceptable-use',
      title: t('Acceptable use'),
      body: (
        <>
          <P>{t('You agree not to:')}</P>
          <UL
            items={[
              t('record other people without any consent required by applicable law;'),
              t('upload unlawful, infringing or malicious content, including malware in attachments;'),
              t('attempt to access another user’s or organisation’s data, or probe, scan or disrupt the Service;'),
              t('reverse-engineer the Service or use it to build a competing product;'),
              t('use automated means to create accounts or send excessive requests.'),
            ]}
          />
        </>
      ),
    },
    {
      id: 'content',
      title: t('Your content'),
      body: (
        <P>
          {t('You retain ownership of the tasks, recordings, transcripts and attachments you submit (“Your Content”). You grant us a limited licence to host, process and display Your Content only to operate, secure and improve the Service as described in the Privacy Policy. We do not sell Your Content.')}</P>
      ),
    },
    {
      id: 'integrations',
      title: t('Third-party integrations'),
      body: (
        <P>
          {t('If you connect Google Calendar, Microsoft Outlook or another service, your use of that service is governed by its own terms. You authorise us to exchange the data needed for the integration (such as task titles and deadlines) and can disconnect at any time from Settings.')}</P>
      ),
    },
    {
      id: 'availability',
      title: t('Availability and offline use'),
      body: (
        <P>
          {t('We aim for high availability but do not guarantee uninterrupted service. Tasks captured offline are stored on your device until they sync; data that never syncs (for example, if you clear your browser storage) cannot be recovered by us.')}</P>
      ),
    },
    {
      id: 'fees',
      title: t('Plans and fees'),
      body: <P>{t('Some features may require a paid plan. Prices, billing cycles and taxes (including GST) will be shown before you subscribe. Fees are non-refundable except where required by law or stated otherwise.')}</P>,
    },
    {
      id: 'termination',
      title: t('Suspension and termination'),
      body: (
        <P>
          {t('You may stop using the Service and request deletion of your account at any time. We may suspend or terminate access for material breach of these terms, non-payment, or where required by law. On termination you may export your data for 30 days, after which it is deleted per our retention schedule.')}</P>
      ),
    },
    {
      id: 'liability',
      title: t('Disclaimers and limitation of liability'),
      body: (
        <P>
          {t('The Service is provided “as is”. To the maximum extent permitted by law, Tablabs is not liable for indirect or consequential losses, or for missed deadlines arising from inaccurate AI suggestions you confirmed. Our total liability for any claim is limited to the fees you paid in the 12 months before the claim.')}</P>
      ),
    },
    {
      id: 'law',
      title: t('Governing law'),
      body: <P>{t('These terms are governed by the laws of India. Courts at Ahmednagar, Maharashtra have exclusive jurisdiction, subject to any mandatory consumer protections where you live.')}</P>,
    },
    {
      id: 'contact',
      title: t('Changes and contact'),
      body: (
        <P>
          {rich(t('We will post updates here and change the “Last updated” date; material changes will be notified in-app or by email. Questions about these terms: {email}, {company}, {city}.', { company: COMPANY.name, city: COMPANY.city }), {
            email: (
              <a href={`mailto:${COMPANY.legalEmail}`} className="text-brand-strong underline">
                {COMPANY.legalEmail}
              </a>
            ),
          })}
        </P>
      ),
    },
  ]
  return <LegalDoc kind="terms" sections={sections} intro={t('These Terms of Use govern your access to and use of {product}, including the web app, mobile apps and related services.', { product: COMPANY.product })} />
}

// ---------------------------------------------------------------------------

export function PrivacyContent({ inApp }: DocProps) {
  const { t } = useT()
  const sections: LegalSection[] = [
    {
      id: 'scope',
      title: t('Who we are and scope'),
      body: (
        <P>
          {t('{company} (“Tablabs”) operates {product}. For individual accounts we are the data fiduciary / controller of your personal data. For business accounts the organisation is the controller of its workspace data and we process it on the organisation’s instructions. This policy is intended to align with India’s Digital Personal Data Protection Act, 2023 and, where applicable, the GDPR.', { company: COMPANY.name, product: COMPANY.product })}
        </P>
      ),
    },
    {
      id: 'collect',
      title: t('Information we collect'),
      body: (
        <UL
          items={[
            rich(t('{label} name, email, optional phone number, password (stored only as a salted hash), language and time-zone preferences.'), { label: <Strong>{t('Account data:')}</Strong> }),
            rich(t('{label} titles, descriptions, deadlines, categories, tags, follow-ups, comments, attachments and completion proofs.'), { label: <Strong>{t('Task data:')}</Strong> }),
            rich(t('{label} audio you record for task capture and the resulting transcripts.'), { label: <Strong>{t('Voice data:')}</Strong> }),
            rich(t('{label} organisation name, industry, size, branding, roles, teams and notification rules.'), { label: <Strong>{t('Organisation data:')}</Strong> }),
            rich(t('{label} log events, approximate location derived from IP, browser and device type, crash reports.'), { label: <Strong>{t('Usage & device data:')}</Strong> }),
          ]}
        />
      ),
    },
    {
      id: 'voice',
      title: t('Voice data handling'),
      body: (
        <>
          <UL
            items={[
              t('Recording only starts when you press the microphone button and stops when you press stop; we never listen in the background.'),
              t('Audio is sent over an encrypted connection for speech-to-text. By default the raw audio is deleted within 24 hours of a successful transcription; the transcript is kept with the task.'),
              t('If you choose to attach a voice note to a task, that recording is stored as an attachment until you or your organisation delete it.'),
              t('When you allow voice transcription, your recordings are sent to Google’s Gemini service to be transcribed; the app does not store the recordings, and you can withdraw your consent at any time in Settings.'),
              t('Voice recordings are not used to identify you biometrically.'),
            ]}
          />
          <P>{t('Recordings made while offline stay on your device until they are uploaded, and are removed from the device after successful sync.')}</P>
        </>
      ),
    },
    {
      id: 'ai',
      title: t('AI processing'),
      body: (
        <>
          <P>
            {t('Transcripts and typed text are analysed by language models to suggest action items, deadlines, categories, priorities and follow-ups. Suggestions are never saved without your confirmation. We record which suggested fields you corrected so we can measure and improve accuracy.')}</P>
          <P>
            {t('We may use trusted AI sub-processors under contracts that prohibit them from using your content to train their general models. We do not use your content to train models made available to other customers without your explicit opt-in.')}</P>
        </>
      ),
    },
    {
      id: 'use',
      title: t('How we use information'),
      body: (
        <UL
          items={[
            t('to provide the Service: storing tasks, sending reminders and notifications, syncing calendars and generating reports;'),
            t('to secure accounts: one-time codes, fraud and abuse detection, audit logs;'),
            t('to support you when you contact us;'),
            t('to improve the Service using aggregated and de-identified analytics;'),
            t('to comply with legal obligations.'),
          ]}
        />
      ),
    },
    {
      id: 'sharing',
      title: t('Sharing'),
      body: (
        <P>
          {t('We do not sell personal data. We share it only with your organisation (for business accounts), with sub-processors that host, transcribe, send email/SMS or provide support tooling for us, with integrations you connect, or when required by law. A current list of sub-processors is available on request.')}</P>
      ),
    },
    {
      id: 'retention',
      title: t('Data retention'),
      body: (
        <UL
          items={[
            t('Raw voice audio: up to 24 hours after transcription, unless saved as an attachment.'),
            t('Tasks, transcripts and attachments: for the life of your account or as configured by your organisation.'),
            t('Deleted tasks: purged from backups within 35 days.'),
            t('Closed accounts: data deleted within 30 days after the export window, except records we must keep by law (e.g. invoices for 8 years).'),
            t('Security logs: 12 months.'),
          ]}
        />
      ),
    },
    {
      id: 'security',
      title: t('Encryption and security'),
      body: (
        <P>
          {t('Data is encrypted in transit with TLS 1.2+ and at rest with AES-256. Access to production systems is restricted, logged and protected with multi-factor authentication. Offline data on your device is stored in your browser’s storage; protect your device with a screen lock. No system is perfectly secure — if we become aware of a breach affecting you, we will notify you and the relevant authority as required by law.')}</P>
      ),
    },
    {
      id: 'rights',
      title: t('Your rights'),
      body: (
        <>
          <P>{t('Depending on where you live, you may have the right to:')}</P>
          <UL
            items={[
              t('access a copy of your personal data and export your tasks;'),
              t('correct inaccurate data (most fields are editable in Settings);'),
              t('erase your data or close your account;'),
              t('withdraw consent, for example disconnecting integrations or disabling SMS and email notifications;'),
              t('nominate another person to exercise your rights in case of death or incapacity (DPDP Act);'),
              t('lodge a complaint with the Data Protection Board of India or your local authority.'),
            ]}
          />
          <P>{t('Employees of a business organisation should first contact their administrator, who controls workspace data.')}</P>
        </>
      ),
    },
    {
      id: 'children',
      title: t('Children'),
      body: <P>{t('The Service is not intended for anyone under 18, and we do not knowingly collect their personal data.')}</P>,
    },
    {
      id: 'contact',
      title: t('Grievance officer and contact'),
      body: (
        <P>
          {rich(t('Questions, requests or complaints: {email} — Grievance Officer, {company}, {city}. We respond within 30 days. You can also use our {form} and choose “Privacy or data request”.', { company: COMPANY.name, city: COMPANY.city }), {
            email: (
              <a href={`mailto:${COMPANY.privacyEmail}`} className="text-brand-strong underline">
                {COMPANY.privacyEmail}
              </a>
            ),
            form: (
              <Link to={docHref('contact', inApp)} className="text-brand-strong underline">
                {t('contact form')}
              </Link>
            ),
          })}
        </P>
      ),
    },
  ]
  return <LegalDoc kind="privacy" sections={sections} intro={t('This Privacy Policy explains how {product} collects, uses, protects and shares personal data, including voice recordings, and the choices you have.', { product: COMPANY.product })} />
}
