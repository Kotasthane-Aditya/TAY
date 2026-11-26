import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft, ArrowRight, BarChart3, Bell, Building2, Check, Hash, Languages, LayoutDashboard, Link2, LogOut, Mic, Palette, User as UserIcon, Users } from 'lucide-react'
import { Button, Card, Input, Select } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import type { AccountType } from '@/types/models'
import { SUPPORTED_LANGUAGES } from '@/config/env'
import { homePathFor, useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { useVoiceStore, VOICE_LANGUAGE_SELECT_OPTIONS } from '@/store/voiceStore'
import { cn } from '@/lib/format'
import { extractJoinToken } from '@/lib/hierarchy'
import { FormAlert, splitError } from './shared'
import { browserTimezone, timezoneOptions } from './timezones'
import { useT, tx } from '@/i18n'

const SIZES = ['1-10', '11-50', '51-200', '201-1000', '1000+']
// The English name is what is stored with the organisation; it is translated only where it is shown.
const INDUSTRIES = [tx('Professional services'), tx('Information technology'), tx('Manufacturing'), tx('Healthcare'), tx('Education'), tx('Retail & e-commerce'), tx('Finance & insurance'), tx('Real estate & construction'), tx('Logistics'), tx('Non-profit'), tx('Government'), tx('Other')]

const TYPES: { value: AccountType; title: string; tagline: string; icon: typeof UserIcon; features: { icon: typeof Mic; text: string }[] }[] = [
  {
    value: 'individual',
    title: tx('Individual'),
    tagline: tx('For your personal and professional tasks'),
    icon: UserIcon,
    features: [
      { icon: Mic, text: tx('Voice & form task capture') },
      { icon: Bell, text: tx('Reminders, snooze & follow-ups') },
      { icon: BarChart3, text: tx('Personal productivity insights') },
    ],
  },
  {
    value: 'business',
    title: tx('Business'),
    tagline: tx('Everything in Individual, plus team tools'),
    icon: Building2,
    features: [
      { icon: LayoutDashboard, text: tx('Admin dashboard & reports') },
      { icon: Users, text: tx('Assign tasks to employees & teams') },
      { icon: Hash, text: tx('Category-based task numbering') },
      { icon: Palette, text: tx('Your organisation’s branding') },
    ],
  },
]

export default function OnboardingPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const [step, setStep] = useState(0)
  const [accountType, setAccountType] = useState<AccountType>(user?.accountType ?? 'individual')
  const [language, setLanguage] = useState(user?.language ?? 'en-IN')
  const voiceLanguage = useVoiceStore((s) => s.voiceLanguage)
  const [timezone, setTimezone] = useState(browserTimezone())
  const [org, setOrg] = useState({ name: '', industry: '', size: '' })
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const [joining, setJoining] = useState(false)
  const [joinInput, setJoinInput] = useState('')
  const [joinError, setJoinError] = useState<string>()
  const steps = joining ? [t('Account type')] : accountType === 'business' ? [t('Account type'), t('Preferences'), t('Organisation')] : [t('Account type'), t('Preferences')]
  const last = step === steps.length - 1

  const finish = async () => {
    if (accountType === 'business' && !org.name.trim()) {
      setFields({ 'organization.name': t('Organisation name is required') })
      return
    }
    setBusy(true)
    setError(undefined)
    setFields({})
    try {
      const res = await authApi.onboard({
        accountType,
        language,
        timezone,
        organization: accountType === 'business' ? { name: org.name.trim(), industry: org.industry || undefined, size: org.size || undefined } : undefined,
      })
      // New companies go straight to the join link so the admin can invite employees.
      // Set before the session update: that update triggers the onboarding guard's redirect.
      const destination = accountType === 'business' ? '/admin/hierarchy?tab=link&welcome=1' : homePathFor(res.user)
      useAuthStore.setState({ afterOnboardingPath: destination })
      // The real API returns a new session scoped to the newly created workspace.
      if (res.session) useAuthStore.getState().acceptSession(res.session)
      else useAuthStore.getState().setUser(res.user, res.organization)
      toast({ kind: 'success', title: t('You’re all set'), body: accountType === 'business' ? t('{org} is ready. Share your join link so employees can join.', { org: org.name.trim() }) : t('Try capturing your first task by voice.') })
      navigate(destination, { replace: true })
    } catch (e) {
      const { fields: f, message } = splitError(e)
      setFields(f)
      setError(message)
      if (f['organization.name']) setStep(2)
      setBusy(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (joining) {
      const token = extractJoinToken(joinInput)
      if (!token) return setJoinError(t('Paste the full link (…/join/…) or the code your administrator shared'))
      navigate(`/join/${token}`)
      return
    }
    if (last) void finish()
    else setStep((s) => s + 1)
  }

  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{user?.name ? t('Welcome, {name}', { name: user.name.split(' ')[0] }) : t('Welcome')}</p>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">{t('Set up your workspace')}</h1>
        </div>
        <Button variant="ghost" size="sm" icon={<LogOut className="h-4 w-4" aria-hidden />} onClick={() => void useAuthStore.getState().logout().then(() => navigate('/login'))}>
          {t('Sign out')}</Button>
      </div>

      <ol className="mb-6 flex items-center gap-2" aria-label={t('Onboarding progress')}>
        {steps.map((label, i) => (
          <li key={label} className="flex flex-1 items-center gap-2" aria-current={i === step ? 'step' : undefined}>
            <span
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                i < step ? 'bg-brand text-brand-fg' : i === step ? 'border-2 border-brand text-brand-strong' : 'border border-border text-subtle',
              )}
            >
              {i < step ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn('hidden text-sm sm:inline', i === step ? 'font-medium text-fg' : 'text-muted')}>{label}</span>
            <span className="sr-only">{i < step ? t('(completed)') : i === step ? t('(current)') : ''}</span>
            {i < steps.length - 1 && <span className={cn('h-px flex-1', i < step ? 'bg-brand' : 'bg-border')} aria-hidden />}
          </li>
        ))}
      </ol>

      <form onSubmit={onSubmit} noValidate>
        <Card className="p-5 sm:p-6">
          {step === 0 && (
            <StepSection title={t('How will you use tay.co.in?')} subtitle={t('Pick what fits best today. Business accounts create an organisation with you as its administrator.')}>
              <div role="radiogroup" aria-label={t('Account type')} className="grid gap-3 sm:grid-cols-2">
                {TYPES.map((ty) => {
                  const selected = !joining && accountType === ty.value
                  const Icon = ty.icon
                  return (
                    <button
                      key={ty.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setAccountType(ty.value)
                        setJoining(false)
                      }}
                      className={cn(
                        'relative flex flex-col rounded-xl border-2 p-4 text-left transition-colors',
                        selected ? 'border-brand bg-brand-soft' : 'border-border bg-surface hover:border-border-strong',
                      )}
                    >
                      {selected && (
                        <span className="absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-brand text-brand-fg">
                          <Check className="h-3 w-3" aria-hidden />
                        </span>
                      )}
                      <span className={cn('mb-3 flex h-10 w-10 items-center justify-center rounded-lg', selected ? 'bg-brand text-brand-fg' : 'bg-surface-2 text-muted')}>
                        <Icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="text-base font-semibold text-fg">{t(ty.title)}</span>
                      <span className="mt-0.5 text-sm text-muted">{t(ty.tagline)}</span>
                      <ul className="mt-4 space-y-2">
                        {ty.features.map(({ icon: FIcon, text }) => (
                          <li key={text} className="flex items-center gap-2 text-sm text-fg">
                            <FIcon className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
                            {t(text)}
                          </li>
                        ))}
                      </ul>
                    </button>
                  )
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={joining}
                  onClick={() => setJoining(true)}
                  className={cn(
                    'relative flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-colors sm:col-span-2',
                    joining ? 'border-brand bg-brand-soft' : 'border-border bg-surface hover:border-border-strong',
                  )}
                >
                  <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', joining ? 'bg-brand text-brand-fg' : 'bg-surface-2 text-muted')}>
                    <Link2 className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-fg">{t('Join my company')}</span>
                    <span className="block text-sm text-muted">{t('Your employer already uses tay.co.in and shared a join link with you')}</span>
                  </span>
                  {joining && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg">
                      <Check className="h-3 w-3" aria-hidden />
                    </span>
                  )}
                </button>
              </div>
              {joining && (
                <Input
                  label={t('Paste your company join link or code')}
                  wrapperClassName="mt-4"
                  placeholder={t('{origin}/join/…', { origin: window.location.origin })}
                  value={joinInput}
                  onChange={(e) => {
                    setJoinInput(e.target.value)
                    setJoinError(undefined)
                  }}
                  error={joinError}
                  hint={t('Your administrator shares this link by email, chat or in person.')}
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                />
              )}
            </StepSection>
          )}

          {step === 1 && (
            <StepSection title={t('Language & time zone')} subtitle={t('Your language is used when reading your tasks. Deadlines like “tomorrow 5pm” are resolved in your time zone.')}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  label={t('Preferred language')}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  options={SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
                  hint={<span className="inline-flex items-center gap-1"><Languages className="h-3 w-3" aria-hidden /> {t('Changeable any time in Settings')}</span>}
                />
                <Select label={t('Time zone')} value={timezone} onChange={(e) => setTimezone(e.target.value)} options={timezoneOptions(timezone)} hint={t('Detected: {browserTimezone}', { browserTimezone: browserTimezone() })} />
                <Select
                  label={t('Voice input language')}
                  value={voiceLanguage}
                  onChange={(e) => useVoiceStore.getState().setVoiceLanguage(e.target.value)}
                  options={VOICE_LANGUAGE_SELECT_OPTIONS}
                  hint={t('Auto detects English, हिन्दी and मराठी from your speech. Saved on this device only.')}
                />
              </div>
            </StepSection>
          )}

          {step === 2 && accountType === 'business' && (
            <StepSection title={t('About your organisation')} subtitle={t('You’ll become the administrator. You can invite employees and customise branding next.')}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label={t('Organisation name')}
                  required
                  wrapperClassName="sm:col-span-2"
                  autoComplete="organization"
                  value={org.name}
                  onChange={(e) => setOrg((o) => ({ ...o, name: e.target.value }))}
                  error={fields['organization.name']}
                  autoFocus
                />
                <Select label={t('Industry')} placeholder={t('Select industry')} value={org.industry} onChange={(e) => setOrg((o) => ({ ...o, industry: e.target.value }))} options={INDUSTRIES.map((i) => ({ value: i, label: t(i) }))} />
                <Select label={t('Company size')} placeholder={t('Select size')} value={org.size} onChange={(e) => setOrg((o) => ({ ...o, size: e.target.value }))} options={SIZES.map((s) => ({ value: s, label: t('{size} employees', { size: s }) }))} />
              </div>
            </StepSection>
          )}

          <div aria-live="assertive" className={cn(error && 'mt-4')}>
            {error && <FormAlert>{error}</FormAlert>}
          </div>
        </Card>

        <div className="mt-5 flex items-center justify-between gap-3">
          <Button type="button" variant="ghost" onClick={() => setStep((s) => s - 1)} disabled={step === 0 || busy} icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
            {t('Back')}</Button>
          <Button type="submit" loading={busy}>
            {joining ? t('Open join page') : last ? t('Finish setup') : t('Continue')}
            {!last && <ArrowRight className="h-4 w-4" aria-hidden />}
          </Button>
        </div>
      </form>
    </div>
  )
}

function StepSection({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-fg">{title}</h2>
      {subtitle && <p className="mt-1 mb-5 text-sm text-muted">{subtitle}</p>}
      {children}
    </section>
  )
}
