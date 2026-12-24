import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { FileText, Info, KeyRound, LifeBuoy, LogOut, Monitor, Moon, Save, ShieldCheck, Sun } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Input, Segmented, Select, Switch } from '@/components/ui/primitives'
import { ReportsToField } from '@/components/ui/ReportsToField'
import { authApi } from '@/api/services'
import { ApiError } from '@/api/http'
import type { UpdateProfileRequest } from '@/api/contracts'
import type { NotificationPrefs } from '@/types/models'
import { env, SUPPORTED_LANGUAGES } from '@/config/env'
import { useAuthStore } from '@/store/authStore'
import { toast, useUiStore, type ThemePref } from '@/store/uiStore'
import { fmtDate, fmtPattern } from '@/lib/format'
import { format, parseISO } from 'date-fns'
import { timezoneOptions } from '@/features/auth/timezones'
import { VoiceInputCard } from './VoiceInputCard'
import { LanguagePreferenceCard } from './LanguagePreferenceCard'
import { t, useT, tx } from '@/i18n'
import { rich } from '@/lib/rich'
import { contactOf } from '@/lib/loginIdentifier'

const ROLE_LABEL = { admin: tx('Administrator'), manager: tx('Manager'), employee: tx('Employee'), individual: tx('Individual') } as const

/** Saves a profile patch and pushes the result into the auth store. */
async function saveProfile(patch: UpdateProfileRequest) {
  const updated = await authApi.updateProfile(patch)
  useAuthStore.getState().setUser(updated, useAuthStore.getState().organization)
  return updated
}

function errorText(e: unknown) {
  const ae = e as ApiError
  return t(ae?.code === 'OFFLINE' ? 'You’re offline. Changes to settings need a connection.' : ae?.message || 'Could not save changes')
}

export function SettingsCard({ title, subtitle, children, footer }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <div className="px-5 py-5">{children}</div>
      {footer && <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-5 py-3">{footer}</div>}
    </Card>
  )
}

function ErrorLine({ error }: { error?: string }) {
  return (
    <div aria-live="assertive" className="mr-auto">
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

// ---------- Profile ----------

export function ProfileTab() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)!
  const org = useAuthStore((s) => s.organization)
  const [name, setName] = useState(user.name)
  const [phone, setPhone] = useState(user.phone ?? '')
  const [dob, setDob] = useState(user.dateOfBirth ?? '')
  const [jobRole, setJobRole] = useState(user.jobRole ?? '')
  const [reportsTo, setReportsTo] = useState(user.reportsTo ?? '')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const dirty =
    name !== user.name ||
    phone !== (user.phone ?? '') ||
    dob !== (user.dateOfBirth ?? '') ||
    jobRole !== (user.jobRole ?? '') ||
    reportsTo !== (user.reportsTo ?? '')
  const today = format(new Date(), 'yyyy-MM-dd')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    if (!name.trim()) return setFields({ name: t('Name is required') })
    if (dob && dob > today) return setFields({ dateOfBirth: t('Date of birth can’t be in the future') })
    setFields({})
    setBusy(true)
    try {
      await saveProfile({
        name: name.trim(),
        phone: phone.trim() || undefined,
        ...(dob !== (user.dateOfBirth ?? '') ? { dateOfBirth: dob || null } : {}),
        ...(jobRole !== (user.jobRole ?? '') ? { jobRole: jobRole.trim() || null } : {}),
        ...(reportsTo !== (user.reportsTo ?? '') ? { reportsTo: reportsTo.trim() || null } : {}),
      })
      toast({ kind: 'success', title: t('Profile updated') })
    } catch (err) {
      setFields((err as ApiError).fields ?? {})
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <SettingsCard
        title={t('Profile')}
        subtitle={t('How you appear to teammates and in assignments.')}
        footer={
          <>
            <ErrorLine error={error} />
            <Button type="submit" loading={busy} disabled={!dirty} icon={<Save className="h-4 w-4" aria-hidden />}>
              {t('Save changes')}</Button>
          </>
        }
      >
        <div className="mb-6 flex flex-wrap items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-semibold text-white" style={{ background: user.avatarColor }} aria-hidden>
            {user.name
              .split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase())
              .join('')}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-fg">{user.name}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge tone="brand">{t(ROLE_LABEL[user.role])}</Badge>
              <Badge>{user.accountType === 'business' ? t('Business account') : t('Individual account')}</Badge>
              {org && <Badge tone="info">{org.name}</Badge>}
              {user.designationName && <Badge>{user.designationName}</Badge>}
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('Full name')} required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={fields.name} />
          <Input label={t('Phone')} type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={fields.phone} hint={t('Used for SMS notifications.')} />
          <Input label={t('Email')} type="email" value={user.email} placeholder="—" readOnly disabled hint={t('Contact support to change your sign-in email.')} />
          <Input label={t('Organisation')} value={org?.name ?? '—'} readOnly disabled hint={org ? t('Managed by your administrator.') : t('Individual accounts have no organisation.')} />
          {user.accountType === 'business' && (
            <Input label={t('Post')} value={user.designationName ?? t('Not assigned')} readOnly disabled hint={t('Your position in the organisation hierarchy. Ask your administrator to change it.')} />
          )}
          <Input
            label={t('Your role / position')}
            value={jobRole}
            onChange={(e) => setJobRole(e.target.value)}
            placeholder={t('e.g. Junior Developer')}
            maxLength={120}
          />
          <ReportsToField
            label={t('Reports to')}
            value={reportsTo}
            onChange={setReportsTo}
            placeholder={t('Select or type role (e.g. Senior Developer)')}
            maxLength={160}
          />
          <Input
            label={t('Date of birth')}
            type="date"
            autoComplete="bday"
            max={today}
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            error={fields.dateOfBirth}
            hint={user.accountType === 'business' ? t('Optional. Only the day and month are shown to colleagues.') : t('Optional.')}
          />
        </div>
        <p className="mt-4 text-xs text-subtle">
          {t('Member since {date}', { date: fmtDate(user.createdAt) })}
          {user.joinedOn && org && <> · {t('Joined {org} on {date}', { org: org.name, date: fmtPattern(parseISO(user.joinedOn), 'd MMM yyyy', { day: 'numeric', month: 'short', year: 'numeric' }) })}</>}
        </p>
      </SettingsCard>
    </form>
  )
}

// ---------- Preferences ----------

export function PreferencesTab() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)!
  const theme = useUiStore((s) => s.theme)
  const setTheme = useUiStore((s) => s.setTheme)
  const [language, setLanguage] = useState(user.language)
  const [timezone, setTimezone] = useState(user.timezone)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const dirty = language !== user.language || timezone !== user.timezone

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    setBusy(true)
    try {
      await saveProfile({ language, timezone })
      toast({ kind: 'success', title: t('Preferences saved') })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <LanguagePreferenceCard />

      <form onSubmit={onSubmit} noValidate>
        <SettingsCard
          title={t('Language & region')}
          subtitle={t('Your profile language is the fallback when extracting tasks. Relative dates like “tomorrow” resolve in your time zone.')}
          footer={
            <>
              <ErrorLine error={error} />
              <Button type="submit" loading={busy} disabled={!dirty} icon={<Save className="h-4 w-4" aria-hidden />}>
                {t('Save preferences')}</Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={t('Profile language')} value={language} onChange={(e) => setLanguage(e.target.value)} options={SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
            <Select label={t('Time zone')} value={timezone} onChange={(e) => setTimezone(e.target.value)} options={timezoneOptions(user.timezone, timezone)} />
          </div>
        </SettingsCard>
      </form>

      <VoiceInputCard />

      <SettingsCard title={t('Appearance')} subtitle={t('Applies immediately on this device.')}>
        <Segmented<ThemePref>
          label={t('Theme')}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: t('Light'), icon: <Sun className="h-4 w-4" aria-hidden /> },
            { value: 'dark', label: t('Dark'), icon: <Moon className="h-4 w-4" aria-hidden /> },
            { value: 'system', label: t('System'), icon: <Monitor className="h-4 w-4" aria-hidden /> },
          ]}
        />
        <p className="mt-2 text-xs text-subtle">{t('“System” follows your operating system’s light or dark setting.')}</p>
      </SettingsCard>
    </div>
  )
}

// ---------- Notifications ----------

const PREF_ROWS: { key: keyof NotificationPrefs; label: string; description: string }[] = [
  { key: 'push', label: tx('Push notifications'), description: tx('Assignments, approaching deadlines and follow-ups on this device.') },
  { key: 'email', label: tx('Email'), description: tx('Important updates and extension decisions by email.') },
  { key: 'sms', label: tx('SMS'), description: tx('Urgent reminders by text message. Requires a phone number on your profile.') },
  { key: 'dailyDigest', label: tx('Daily digest'), description: tx('A morning summary of today’s tasks, overdue items and follow-ups.') },
]

export function NotificationsTab() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)!
  const [prefs, setPrefs] = useState<NotificationPrefs>(user.notificationPrefs)
  const [saving, setSaving] = useState<keyof NotificationPrefs | null>(null)

  const toggle = async (key: keyof NotificationPrefs, value: boolean) => {
    const prev = prefs
    const next = { ...prefs, [key]: value }
    setPrefs(next)
    setSaving(key)
    try {
      await saveProfile({ notificationPrefs: next })
      toast({ kind: 'success', title: t('Notification preferences saved') })
    } catch (err) {
      setPrefs(prev)
      toast({ kind: 'error', title: t('Could not save'), body: errorText(err) })
    } finally {
      setSaving(null)
    }
  }

  return (
    <SettingsCard title={t('Notifications')} subtitle={t('Choose how we reach you. Your organisation may also set rules for escalations.')}>
      <div className="divide-y divide-border">
        {PREF_ROWS.map((r) => (
          <div key={r.key} className="py-3.5 first:pt-0 last:pb-0">
            <Switch
              label={t(r.label)}
              description={r.key === 'sms' && !user.phone ? t('{description} Add one under Profile.', { description: t(r.description) }) : t(r.description)}
              checked={prefs[r.key]}
              disabled={saving !== null}
              onChange={(v) => void toggle(r.key, v)}
            />
          </div>
        ))}
      </div>
    </SettingsCard>
  )
}

// ---------- Security ----------

function describeDevice() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : t('Browser')
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : t('Unknown OS')
  return t('{browser} on {os}', { browser, os })
}

export function SecurityTab() {
  const { t } = useT()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)!
  const [busy, setBusy] = useState<'reset' | 'logout' | null>(null)

  const signOut = async (then: string) => {
    setBusy(then === '/forgot-password' ? 'reset' : 'logout')
    await useAuthStore.getState().logout()
    navigate(then, { replace: true })
  }

  return (
    <div className="space-y-6">
      <SettingsCard title={t('Password')} subtitle={t('Passwords are changed with a one-time code sent to your phone or email, so only you can do it.')}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <span className="h-fit rounded-lg bg-surface-2 p-2 text-muted">
              <KeyRound className="h-5 w-5" aria-hidden />
            </span>
            <p className="text-sm text-muted">
              {rich(t('To change your password you’ll be signed out, then we’ll send a code to {email}. Enter it and choose a new password.'), { email: <span className="font-medium text-fg">{contactOf(user)}</span> })}
            </p>
          </div>
          <Button variant="secondary" loading={busy === 'reset'} disabled={!!busy} onClick={() => void signOut('/forgot-password')} className="shrink-0">
            {t('Sign out and reset password')}</Button>
        </div>
      </SettingsCard>

      <SettingsCard title={t('Active session')} subtitle={t('Where you’re signed in right now.')}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <span className="h-fit rounded-lg bg-success-soft p-2 text-success">
              <Monitor className="h-5 w-5" aria-hidden />
            </span>
            <div className="text-sm">
              <p className="font-medium text-fg">
                {describeDevice()} <Badge tone="success" className="ml-1 align-middle">{t('This device')}</Badge>
              </p>
              <p className="text-muted">{t('Signed in as {email}', { email: contactOf(user) })}</p>
              <p className="text-xs text-subtle">{t('Time zone {timezone}', { timezone: user.timezone })}</p>
            </div>
          </div>
          <Button variant="outline" loading={busy === 'logout'} disabled={!!busy} icon={<LogOut className="h-4 w-4" aria-hidden />} onClick={() => void signOut('/login')} className="shrink-0">
            {t('Sign out')}</Button>
        </div>
        <p className="mt-4 flex items-center gap-1.5 text-xs text-subtle">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {t('Signing out clears tasks cached for offline use on this device. Unsynced changes are lost.')}
        </p>
      </SettingsCard>
    </div>
  )
}

// ---------- About ----------

export function AboutTab() {
  const { t } = useT()
  const rows: [string, ReactNode][] = [
    [t('App'), <span className="font-display font-semibold">tay.co.in</span>],
    [t('App version'), <span className="font-mono">{env.appVersion}</span>],
    [t('API mode'), env.useMock ? <Badge tone="warning">{t('Mock (in-browser demo data)')}</Badge> : <span className="font-mono break-all">{env.apiBaseUrl}</span>],
    [t('Publisher'), 'Tablabs Technology Pvt. Ltd., Ahmednagar, Maharashtra, India'],
  ]
  const links = [
    { to: '/app/help/about', label: t('About tay.co.in'), icon: Info },
    { to: '/app/help/support', label: t('Support center'), icon: LifeBuoy },
    { to: '/app/help/terms', label: t('Terms of Use'), icon: FileText },
    { to: '/app/help/privacy', label: t('Privacy Policy'), icon: ShieldCheck },
  ]
  return (
    <div className="space-y-6">
      <SettingsCard title={t('About this app')}>
        <dl className="divide-y divide-border">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-sm text-fg sm:text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </SettingsCard>
      <SettingsCard title={t('Help & legal')}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {links.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="flex items-center gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm text-fg transition-colors hover:border-border-strong hover:bg-surface-2">
                <Icon className="h-4 w-4 text-subtle" aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </SettingsCard>
    </div>
  )
}
