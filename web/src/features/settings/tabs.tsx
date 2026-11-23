import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { FileText, Info, KeyRound, LifeBuoy, LogOut, Monitor, Moon, Save, ShieldCheck, Sun } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Input, Segmented, Select, Switch } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import { ApiError } from '@/api/http'
import type { UpdateProfileRequest } from '@/api/contracts'
import type { NotificationPrefs } from '@/types/models'
import { env, SUPPORTED_LANGUAGES } from '@/config/env'
import { useAuthStore } from '@/store/authStore'
import { toast, useUiStore, type ThemePref } from '@/store/uiStore'
import { fmtDate } from '@/lib/format'
import { format, parseISO } from 'date-fns'
import { timezoneOptions } from '@/features/auth/timezones'
import { VoiceInputCard } from './VoiceInputCard'

const ROLE_LABEL = { admin: 'Administrator', manager: 'Manager', employee: 'Employee', individual: 'Individual' } as const

/** Saves a profile patch and pushes the result into the auth store. */
async function saveProfile(patch: UpdateProfileRequest) {
  const updated = await authApi.updateProfile(patch)
  useAuthStore.getState().setUser(updated, useAuthStore.getState().organization)
  return updated
}

function errorText(e: unknown) {
  const ae = e as ApiError
  return ae?.code === 'OFFLINE' ? 'You’re offline. Changes to settings need a connection.' : ae?.message || 'Could not save changes'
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
  const user = useAuthStore((s) => s.user)!
  const org = useAuthStore((s) => s.organization)
  const [name, setName] = useState(user.name)
  const [phone, setPhone] = useState(user.phone ?? '')
  const [dob, setDob] = useState(user.dateOfBirth ?? '')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const dirty = name !== user.name || phone !== (user.phone ?? '') || dob !== (user.dateOfBirth ?? '')
  const today = format(new Date(), 'yyyy-MM-dd')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    if (!name.trim()) return setFields({ name: 'Name is required' })
    if (dob && dob > today) return setFields({ dateOfBirth: 'Date of birth can’t be in the future' })
    setFields({})
    setBusy(true)
    try {
      await saveProfile({ name: name.trim(), phone: phone.trim() || undefined, ...(dob !== (user.dateOfBirth ?? '') ? { dateOfBirth: dob || null } : {}) })
      toast({ kind: 'success', title: 'Profile updated' })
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
        title="Profile"
        subtitle="How you appear to teammates and in assignments."
        footer={
          <>
            <ErrorLine error={error} />
            <Button type="submit" loading={busy} disabled={!dirty} icon={<Save className="h-4 w-4" aria-hidden />}>
              Save changes
            </Button>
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
              <Badge tone="brand">{ROLE_LABEL[user.role]}</Badge>
              <Badge>{user.accountType === 'business' ? 'Business account' : 'Individual account'}</Badge>
              {org && <Badge tone="info">{org.name}</Badge>}
              {user.designationName && <Badge>{user.designationName}</Badge>}
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={fields.name} />
          <Input label="Phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={fields.phone} hint="Used for SMS notifications." />
          <Input label="Email" type="email" value={user.email} readOnly disabled hint="Contact support to change your sign-in email." />
          <Input label="Organisation" value={org?.name ?? '—'} readOnly disabled hint={org ? 'Managed by your administrator.' : 'Individual accounts have no organisation.'} />
          {user.accountType === 'business' && (
            <Input label="Post" value={user.designationName ?? 'Not assigned'} readOnly disabled hint="Your position in the organisation hierarchy. Ask your administrator to change it." />
          )}
          <Input
            label="Date of birth"
            type="date"
            autoComplete="bday"
            max={today}
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            error={fields.dateOfBirth}
            hint={user.accountType === 'business' ? 'Optional. Only the day and month are shown to colleagues.' : 'Optional.'}
          />
        </div>
        <p className="mt-4 text-xs text-subtle">
          Member since {fmtDate(user.createdAt)}
          {user.joinedOn && org && <> · Joined {org.name} on {format(parseISO(user.joinedOn), 'd MMM yyyy')}</>}
        </p>
      </SettingsCard>
    </form>
  )
}

// ---------- Preferences ----------

export function PreferencesTab() {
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
      toast({ kind: 'success', title: 'Preferences saved' })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} noValidate>
        <SettingsCard
          title="Language & region"
          subtitle="Your profile language is the fallback when extracting tasks. Relative dates like “tomorrow” resolve in your time zone."
          footer={
            <>
              <ErrorLine error={error} />
              <Button type="submit" loading={busy} disabled={!dirty} icon={<Save className="h-4 w-4" aria-hidden />}>
                Save preferences
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Profile language" value={language} onChange={(e) => setLanguage(e.target.value)} options={SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
            <Select label="Time zone" value={timezone} onChange={(e) => setTimezone(e.target.value)} options={timezoneOptions(user.timezone, timezone)} />
          </div>
        </SettingsCard>
      </form>

      <VoiceInputCard />

      <SettingsCard title="Appearance" subtitle="Applies immediately on this device.">
        <Segmented<ThemePref>
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: 'Light', icon: <Sun className="h-4 w-4" aria-hidden /> },
            { value: 'dark', label: 'Dark', icon: <Moon className="h-4 w-4" aria-hidden /> },
            { value: 'system', label: 'System', icon: <Monitor className="h-4 w-4" aria-hidden /> },
          ]}
        />
        <p className="mt-2 text-xs text-subtle">“System” follows your operating system’s light or dark setting.</p>
      </SettingsCard>
    </div>
  )
}

// ---------- Notifications ----------

const PREF_ROWS: { key: keyof NotificationPrefs; label: string; description: string }[] = [
  { key: 'push', label: 'Push notifications', description: 'Assignments, approaching deadlines and follow-ups on this device.' },
  { key: 'email', label: 'Email', description: 'Important updates and extension decisions by email.' },
  { key: 'sms', label: 'SMS', description: 'Urgent reminders by text message. Requires a phone number on your profile.' },
  { key: 'dailyDigest', label: 'Daily digest', description: 'A morning summary of today’s tasks, overdue items and follow-ups.' },
]

export function NotificationsTab() {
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
      toast({ kind: 'success', title: 'Notification preferences saved' })
    } catch (err) {
      setPrefs(prev)
      toast({ kind: 'error', title: 'Could not save', body: errorText(err) })
    } finally {
      setSaving(null)
    }
  }

  return (
    <SettingsCard title="Notifications" subtitle="Choose how we reach you. Your organisation may also set rules for escalations.">
      <div className="divide-y divide-border">
        {PREF_ROWS.map((r) => (
          <div key={r.key} className="py-3.5 first:pt-0 last:pb-0">
            <Switch
              label={r.label}
              description={r.key === 'sms' && !user.phone ? `${r.description} Add one under Profile.` : r.description}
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
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS'
  return `${browser} on ${os}`
}

export function SecurityTab() {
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
      <SettingsCard title="Password" subtitle="Passwords are changed with a one-time code sent to your email, so only you can do it.">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <span className="h-fit rounded-lg bg-surface-2 p-2 text-muted">
              <KeyRound className="h-5 w-5" aria-hidden />
            </span>
            <p className="text-sm text-muted">
              To change your password you’ll be signed out, then we’ll send a code to <span className="font-medium text-fg">{user.email}</span>. Enter it and choose a new password.
            </p>
          </div>
          <Button variant="secondary" loading={busy === 'reset'} disabled={!!busy} onClick={() => void signOut('/forgot-password')} className="shrink-0">
            Sign out and reset password
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title="Active session" subtitle="Where you’re signed in right now.">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <span className="h-fit rounded-lg bg-success-soft p-2 text-success">
              <Monitor className="h-5 w-5" aria-hidden />
            </span>
            <div className="text-sm">
              <p className="font-medium text-fg">
                {describeDevice()} <Badge tone="success" className="ml-1 align-middle">This device</Badge>
              </p>
              <p className="text-muted">Signed in as {user.email}</p>
              <p className="text-xs text-subtle">Time zone {user.timezone}</p>
            </div>
          </div>
          <Button variant="outline" loading={busy === 'logout'} disabled={!!busy} icon={<LogOut className="h-4 w-4" aria-hidden />} onClick={() => void signOut('/login')} className="shrink-0">
            Sign out
          </Button>
        </div>
        <p className="mt-4 flex items-center gap-1.5 text-xs text-subtle">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Signing out clears tasks cached for offline use on this device. Unsynced changes are lost.
        </p>
      </SettingsCard>
    </div>
  )
}

// ---------- About ----------

export function AboutTab() {
  const rows: [string, ReactNode][] = [
    ['App', <span className="font-display font-semibold">tay.co.in</span>],
    ['App version', <span className="font-mono">{env.appVersion}</span>],
    ['API mode', env.useMock ? <Badge tone="warning">Mock (in-browser demo data)</Badge> : <span className="font-mono break-all">{env.apiBaseUrl}</span>],
    ['Publisher', 'Tablabs Technology Pvt. Ltd., Ahmednagar, Maharashtra, India'],
  ]
  const links = [
    { to: '/app/help/about', label: 'About tay.co.in', icon: Info },
    { to: '/app/help/support', label: 'Support center', icon: LifeBuoy },
    { to: '/app/help/terms', label: 'Terms of Use', icon: FileText },
    { to: '/app/help/privacy', label: 'Privacy Policy', icon: ShieldCheck },
  ]
  return (
    <div className="space-y-6">
      <SettingsCard title="About this app">
        <dl className="divide-y divide-border">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-sm text-fg sm:text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </SettingsCard>
      <SettingsCard title="Help & legal">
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
