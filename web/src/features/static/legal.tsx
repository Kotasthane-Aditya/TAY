import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CalendarDays } from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { COMPANY, docHref, type DocProps } from './common'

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

function LegalDoc({ sections, intro, kind }: { sections: LegalSection[]; intro: ReactNode; kind: string }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={`${kind} contents`} className="lg:sticky lg:top-24 lg:self-start">
        <Card className="p-4">
          <p className="mb-2 text-xs font-semibold tracking-wider text-subtle uppercase">On this page</p>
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
            <CalendarDays className="h-3.5 w-3.5" aria-hidden /> Last updated: <time dateTime="2026-10-01">{LEGAL_LAST_UPDATED}</time>
          </p>
          <div role="note" className="flex gap-2.5 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>
              <span className="font-semibold">Template — pending legal review.</span> This {kind.toLowerCase()} is a working draft provided for product development and is not yet legally binding. Final wording will be
              published after review by counsel.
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
  const sections: LegalSection[] = [
    {
      id: 'acceptance',
      title: 'Acceptance of terms',
      body: (
        <P>
          By creating an account or using {COMPANY.product} (the “Service”), you agree to these Terms of Use and to our{' '}
          <Link to={docHref('privacy', inApp)} className="text-brand-strong underline">
            Privacy Policy
          </Link>
          . If you use the Service on behalf of an organisation, you confirm you are authorised to accept these terms for it, and “you” includes that organisation.
        </P>
      ),
    },
    {
      id: 'service',
      title: 'The Service',
      body: (
        <>
          <P>
            The Service is provided by {COMPANY.name}, {COMPANY.city} (“Tablabs”, “we”, “us”). It lets you capture tasks by voice or form, uses artificial intelligence to suggest task details, and helps you and your team track,
            assign, follow up on and report on work.
          </P>
          <P>We may add, change or remove features over time. Where a change materially reduces functionality you rely on, we will give reasonable notice.</P>
        </>
      ),
    },
    {
      id: 'accounts',
      title: 'Accounts and security',
      body: (
        <UL
          items={[
            'You must provide accurate registration details and verify your email or phone with a one-time code.',
            'You are responsible for keeping your password confidential and for all activity under your account.',
            'Tell us immediately at ' + COMPANY.supportEmail + ' if you suspect unauthorised access.',
            'You must be at least 18 years old, or the age of majority where you live, to create an account.',
          ]}
        />
      ),
    },
    {
      id: 'business',
      title: 'Business accounts and roles',
      body: (
        <>
          <P>
            The person who creates a business organisation becomes its first administrator. Administrators control who can join, which roles and permissions they hold, organisation branding, notification and escalation rules,
            and may deactivate employee accounts.
          </P>
          <P>Task data created within an organisation belongs to that organisation. When an employee is deactivated, their organisation tasks remain available to the organisation’s administrators.</P>
        </>
      ),
    },
    {
      id: 'voice-ai',
      title: 'Voice capture and AI suggestions',
      body: (
        <>
          <P>
            Voice recordings you make are converted to text and analysed to suggest an action item, deadline, category, priority and follow-up. <Strong>AI suggestions can be wrong.</Strong> You must review each suggestion before
            saving it; the Service requires explicit confirmation of ambiguous dates.
          </P>
          <P>You are responsible for the tasks you save, including their deadlines and assignees. Do not rely on the Service as the sole record for safety-critical, legal or medical deadlines.</P>
        </>
      ),
    },
    {
      id: 'acceptable-use',
      title: 'Acceptable use',
      body: (
        <>
          <P>You agree not to:</P>
          <UL
            items={[
              'record other people without any consent required by applicable law;',
              'upload unlawful, infringing or malicious content, including malware in attachments;',
              'attempt to access another user’s or organisation’s data, or probe, scan or disrupt the Service;',
              'reverse-engineer the Service or use it to build a competing product;',
              'use automated means to create accounts or send excessive requests.',
            ]}
          />
        </>
      ),
    },
    {
      id: 'content',
      title: 'Your content',
      body: (
        <P>
          You retain ownership of the tasks, recordings, transcripts and attachments you submit (“Your Content”). You grant us a limited licence to host, process and display Your Content only to operate, secure and improve the
          Service as described in the Privacy Policy. We do not sell Your Content.
        </P>
      ),
    },
    {
      id: 'integrations',
      title: 'Third-party integrations',
      body: (
        <P>
          If you connect Google Calendar, Microsoft Outlook or another service, your use of that service is governed by its own terms. You authorise us to exchange the data needed for the integration (such as task titles and
          deadlines) and can disconnect at any time from Settings.
        </P>
      ),
    },
    {
      id: 'availability',
      title: 'Availability and offline use',
      body: (
        <P>
          We aim for high availability but do not guarantee uninterrupted service. Tasks captured offline are stored on your device until they sync; data that never syncs (for example, if you clear your browser storage) cannot be
          recovered by us.
        </P>
      ),
    },
    {
      id: 'fees',
      title: 'Plans and fees',
      body: <P>Some features may require a paid plan. Prices, billing cycles and taxes (including GST) will be shown before you subscribe. Fees are non-refundable except where required by law or stated otherwise.</P>,
    },
    {
      id: 'termination',
      title: 'Suspension and termination',
      body: (
        <P>
          You may stop using the Service and request deletion of your account at any time. We may suspend or terminate access for material breach of these terms, non-payment, or where required by law. On termination you may
          export your data for 30 days, after which it is deleted per our retention schedule.
        </P>
      ),
    },
    {
      id: 'liability',
      title: 'Disclaimers and limitation of liability',
      body: (
        <P>
          The Service is provided “as is”. To the maximum extent permitted by law, Tablabs is not liable for indirect or consequential losses, or for missed deadlines arising from inaccurate AI suggestions you confirmed. Our total
          liability for any claim is limited to the fees you paid in the 12 months before the claim.
        </P>
      ),
    },
    {
      id: 'law',
      title: 'Governing law',
      body: <P>These terms are governed by the laws of India. Courts at Ahmednagar, Maharashtra have exclusive jurisdiction, subject to any mandatory consumer protections where you live.</P>,
    },
    {
      id: 'contact',
      title: 'Changes and contact',
      body: (
        <P>
          We will post updates here and change the “Last updated” date; material changes will be notified in-app or by email. Questions about these terms:{' '}
          <a href={`mailto:${COMPANY.legalEmail}`} className="text-brand-strong underline">
            {COMPANY.legalEmail}
          </a>
          , {COMPANY.name}, {COMPANY.city}.
        </P>
      ),
    },
  ]
  return <LegalDoc kind="Terms of Use" sections={sections} intro={`These Terms of Use govern your access to and use of ${COMPANY.product}, including the web app, mobile apps and related services.`} />
}

// ---------------------------------------------------------------------------

export function PrivacyContent({ inApp }: DocProps) {
  const sections: LegalSection[] = [
    {
      id: 'scope',
      title: 'Who we are and scope',
      body: (
        <P>
          {COMPANY.name} (“Tablabs”) operates {COMPANY.product}. For individual accounts we are the data fiduciary / controller of your personal data. For business accounts the organisation is the controller of its workspace data
          and we process it on the organisation’s instructions. This policy is intended to align with India’s Digital Personal Data Protection Act, 2023 and, where applicable, the GDPR.
        </P>
      ),
    },
    {
      id: 'collect',
      title: 'Information we collect',
      body: (
        <UL
          items={[
            <><Strong>Account data:</Strong> name, email, optional phone number, password (stored only as a salted hash), language and time-zone preferences.</>,
            <><Strong>Task data:</Strong> titles, descriptions, deadlines, categories, tags, follow-ups, comments, attachments and completion proofs.</>,
            <><Strong>Voice data:</Strong> audio you record for task capture and the resulting transcripts.</>,
            <><Strong>Organisation data:</Strong> organisation name, industry, size, branding, roles, teams and notification rules.</>,
            <><Strong>Usage & device data:</Strong> log events, approximate location derived from IP, browser and device type, crash reports.</>,
          ]}
        />
      ),
    },
    {
      id: 'voice',
      title: 'Voice data handling',
      body: (
        <>
          <UL
            items={[
              'Recording only starts when you press the microphone button and stops when you press stop; we never listen in the background.',
              'Audio is sent over an encrypted connection for speech-to-text. By default the raw audio is deleted within 24 hours of a successful transcription; the transcript is kept with the task.',
              'If you choose to attach a voice note to a task, that recording is stored as an attachment until you or your organisation delete it.',
              'When you allow voice transcription, your recordings are sent to Google’s Gemini service to be transcribed; the app does not store the recordings, and you can withdraw your consent at any time in Settings.',
              'Voice recordings are not used to identify you biometrically.',
            ]}
          />
          <P>Recordings made while offline stay on your device until they are uploaded, and are removed from the device after successful sync.</P>
        </>
      ),
    },
    {
      id: 'ai',
      title: 'AI processing',
      body: (
        <>
          <P>
            Transcripts and typed text are analysed by language models to suggest action items, deadlines, categories, priorities and follow-ups. Suggestions are never saved without your confirmation. We record which suggested
            fields you corrected so we can measure and improve accuracy.
          </P>
          <P>
            We may use trusted AI sub-processors under contracts that prohibit them from using your content to train their general models. We do not use your content to train models made available to other customers without your
            explicit opt-in.
          </P>
        </>
      ),
    },
    {
      id: 'use',
      title: 'How we use information',
      body: (
        <UL
          items={[
            'to provide the Service: storing tasks, sending reminders and notifications, syncing calendars and generating reports;',
            'to secure accounts: one-time codes, fraud and abuse detection, audit logs;',
            'to support you when you contact us;',
            'to improve the Service using aggregated and de-identified analytics;',
            'to comply with legal obligations.',
          ]}
        />
      ),
    },
    {
      id: 'sharing',
      title: 'Sharing',
      body: (
        <P>
          We do not sell personal data. We share it only with your organisation (for business accounts), with sub-processors that host, transcribe, send email/SMS or provide support tooling for us, with integrations you connect, or
          when required by law. A current list of sub-processors is available on request.
        </P>
      ),
    },
    {
      id: 'retention',
      title: 'Data retention',
      body: (
        <UL
          items={[
            'Raw voice audio: up to 24 hours after transcription, unless saved as an attachment.',
            'Tasks, transcripts and attachments: for the life of your account or as configured by your organisation.',
            'Deleted tasks: purged from backups within 35 days.',
            'Closed accounts: data deleted within 30 days after the export window, except records we must keep by law (e.g. invoices for 8 years).',
            'Security logs: 12 months.',
          ]}
        />
      ),
    },
    {
      id: 'security',
      title: 'Encryption and security',
      body: (
        <P>
          Data is encrypted in transit with TLS 1.2+ and at rest with AES-256. Access to production systems is restricted, logged and protected with multi-factor authentication. Offline data on your device is stored in your
          browser’s storage; protect your device with a screen lock. No system is perfectly secure — if we become aware of a breach affecting you, we will notify you and the relevant authority as required by law.
        </P>
      ),
    },
    {
      id: 'rights',
      title: 'Your rights',
      body: (
        <>
          <P>Depending on where you live, you may have the right to:</P>
          <UL
            items={[
              'access a copy of your personal data and export your tasks;',
              'correct inaccurate data (most fields are editable in Settings);',
              'erase your data or close your account;',
              'withdraw consent, for example disconnecting integrations or disabling SMS and email notifications;',
              'nominate another person to exercise your rights in case of death or incapacity (DPDP Act);',
              'lodge a complaint with the Data Protection Board of India or your local authority.',
            ]}
          />
          <P>Employees of a business organisation should first contact their administrator, who controls workspace data.</P>
        </>
      ),
    },
    {
      id: 'children',
      title: 'Children',
      body: <P>The Service is not intended for anyone under 18, and we do not knowingly collect their personal data.</P>,
    },
    {
      id: 'contact',
      title: 'Grievance officer and contact',
      body: (
        <P>
          Questions, requests or complaints:{' '}
          <a href={`mailto:${COMPANY.privacyEmail}`} className="text-brand-strong underline">
            {COMPANY.privacyEmail}
          </a>{' '}
          — Grievance Officer, {COMPANY.name}, {COMPANY.city}. We respond within 30 days. You can also use our{' '}
          <Link to={docHref('contact', inApp)} className="text-brand-strong underline">
            contact form
          </Link>{' '}
          and choose “Privacy or data request”.
        </P>
      ),
    },
  ]
  return <LegalDoc kind="Privacy Policy" sections={sections} intro={`This Privacy Policy explains how ${COMPANY.product} collects, uses, protects and shares personal data, including voice recordings, and the choices you have.`} />
}
