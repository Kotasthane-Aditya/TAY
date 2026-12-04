import { Link, useLocation } from 'react-router'
import { Clock, LogIn, MailCheck, ShieldCheck, UserCheck } from 'lucide-react'
import { Button, Card } from '@/components/ui/primitives'
import { JoinShell, type JoinBranding } from './JoinShell'
import { useT } from '@/i18n'

interface SubmittedState {
  organizationName?: string
  branding?: JoinBranding
}

/** Shown after a join request that needs admin approval (public: the joiner has no session yet). */
export default function JoinSubmittedPage() {
  const { t } = useT()
  const state = (useLocation().state ?? {}) as SubmittedState
  const org = state.organizationName ?? state.branding?.name
  const steps = [
    { icon: ShieldCheck, text: org ? t('An administrator at {org} reviews your request and confirms your post.', { org }) : t('An administrator reviews your request and confirms your post.') },
    { icon: UserCheck, text: t('Once approved, your access is set up automatically.') },
    { icon: LogIn, text: t('Sign in with the email and password you used to join.') },
  ]
  return (
    <JoinShell branding={state.branding}>
      <Card className="p-6 text-center sm:p-8">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand-strong">
          <MailCheck className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl" tabIndex={-1}>
          {org ? t('Request sent to {org}', { org }) : t('Request sent')}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted" role="status">
          {t('You’ll be able to sign in once an administrator approves it.')}</p>
        <ol className="mx-auto mt-6 max-w-md space-y-3 text-left">
          {steps.map(({ icon: Icon, text }, i) => (
            <li key={i} className="flex items-start gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-fg">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-brand-strong" aria-hidden>
                {i + 1}
              </span>
              <span className="flex-1">{text}</span>
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
            </li>
          ))}
        </ol>
        <div className="mt-6 flex flex-col items-center gap-3">
          <Link to="/login">
            <Button icon={<LogIn className="h-4 w-4" aria-hidden />}>{t('Go to sign in')}</Button>
          </Link>
          <p className="inline-flex items-center gap-1.5 text-xs text-subtle">
            <Clock className="h-3.5 w-3.5" aria-hidden /> {t('Approval usually takes a working day. Contact your administrator if it’s urgent.')}
          </p>
        </div>
      </Card>
    </JoinShell>
  )
}
