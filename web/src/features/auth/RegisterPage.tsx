import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Mail, Phone, User as UserIcon, UserPlus } from 'lucide-react'
import { Button, Checkbox, Input } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { AuthHeader, FormAlert, PasswordInput, PasswordStrength, passwordValid, splitError } from './shared'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'
import { classifyLoginIdentifier } from '@/lib/loginIdentifier'
import { emailsMatch, phonesMatch } from '@/lib/signupConfirm'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function RegisterPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', email: '', confirmEmail: '', phone: '', confirmPhone: '', password: '', confirmPassword: '' })
  const [accepted, setAccepted] = useState(false)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const validate = () => {
    const f: Record<string, string> = {}
    if (!form.name.trim()) f.name = t('Name is required')
    // The phone number is the required contact; the email is optional.
    if (!form.phone.trim()) f.phone = t('Phone number is required')
    else if (classifyLoginIdentifier(form.phone).kind !== 'phone' || form.phone.includes('@')) f.phone = t('Enter a valid phone number')
    if (!f.phone && !phonesMatch(form.phone, form.confirmPhone)) f.confirmPhone = form.confirmPhone.trim() ? t('Phone numbers do not match') : t('Enter your phone number again')
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) f.email = t('Enter a valid email')
    // Everything typed twice must match, so a typo cannot lock someone out of their own account.
    if (form.email.trim() && !f.email && !emailsMatch(form.email, form.confirmEmail)) f.confirmEmail = form.confirmEmail.trim() ? t('Emails do not match') : t('Enter your email again')
    if (!passwordValid(form.password)) f.password = t('Password does not meet all the requirements below')
    else if (form.password !== form.confirmPassword) f.confirmPassword = form.confirmPassword ? t('Passwords do not match') : t('Enter your password again')
    if (!accepted) f.terms = t('Please accept the Terms of Use and Privacy Policy')
    return f
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    const f = validate()
    setFields(f)
    if (Object.keys(f).length) return
    setBusy(true)
    try {
      const email = form.email.trim()
      const res = await authApi.register({ name: form.name.trim(), phone: form.phone.trim(), email: email || undefined, password: form.password })
      if ('kind' in res && res.kind === 'session') {
        // Instant sign-up: the account is active and signed in, so go straight to setting up the workspace.
        useAuthStore.getState().acceptSession(res.session)
        toast({ kind: 'success', title: t('Welcome'), body: t('Let’s set up your workspace.') })
        navigate('/onboarding', { replace: true })
      } else {
        // Creating an account never asks for a code. A server that still does is older than this app: say so instead of
        // sending the person to a code screen (the account on that server cannot be finished from here).
        setError(t('This server still asks for a verification code when creating an account. Ask your TAY admin to update the server, then try again.'))
        setBusy(false)
      }
    } catch (err) {
      const { fields: ff, message } = splitError(err)
      setFields(ff)
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div>
      <AuthHeader title={t('Create your account')} subtitle={t('Start capturing tasks by voice or form. It takes less than a minute.')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">{error && <FormAlert>{error}</FormAlert>}</div>
        <Input label={t('Full name')} required autoComplete="name" leading={<UserIcon className="h-4 w-4" />} value={form.name} onChange={set('name')} error={fields.name} autoFocus />
        <Input
          label={t('Phone')}
          type="tel"
          required
          autoComplete="tel"
          inputMode="tel"
          placeholder="+91 98765 43210"
          leading={<Phone className="h-4 w-4" />}
          value={form.phone}
          onChange={set('phone')}
          error={fields.phone}
        />
        <Input
          label={t('Confirm phone number')}
          type="tel"
          required
          autoComplete="off"
          inputMode="tel"
          placeholder={t('Type the same number again')}
          leading={<Phone className="h-4 w-4" />}
          value={form.confirmPhone}
          onChange={set('confirmPhone')}
          error={fields.confirmPhone}
        />
        <Input
          label={t('Email (optional)')}
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@company.com"
          leading={<Mail className="h-4 w-4" />}
          value={form.email}
          onChange={set('email')}
          error={fields.email}
          hint={t('Add an email to also reset your password by email.')}
        />
        {form.email.trim() && (
          <Input
            label={t('Confirm email')}
            type="email"
            required
            autoComplete="off"
            inputMode="email"
            placeholder={t('Type the same email again')}
            leading={<Mail className="h-4 w-4" />}
            value={form.confirmEmail}
            onChange={set('confirmEmail')}
            error={fields.confirmEmail}
          />
        )}
        <div className="space-y-2">
          <PasswordInput label={t('Password')} required autoComplete="new-password" value={form.password} onChange={set('password')} error={fields.password} />
          <PasswordStrength password={form.password} />
        </div>
        <PasswordInput label={t('Confirm password')} required autoComplete="new-password" value={form.confirmPassword} onChange={set('confirmPassword')} error={fields.confirmPassword} />

        <div>
          <Checkbox
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            aria-invalid={!!fields.terms || undefined}
            label={
              rich(t('I agree to the {terms} and {privacy}'), {
                terms: (
                  <a href="/terms" target="_blank" rel="noopener" className="font-medium text-brand-strong underline">
                    {t('Terms of Use')}
                  </a>
                ),
                privacy: (
                  <a href="/privacy" target="_blank" rel="noopener" className="font-medium text-brand-strong underline">
                    {t('Privacy Policy')}
                  </a>
                ),
              })
            }
          />
          {fields.terms && (
            <p className="mt-1 text-xs text-danger" role="alert">
              {fields.terms}
            </p>
          )}
        </div>

        <Button type="submit" size="lg" className="w-full" loading={busy} icon={<UserPlus className="h-4 w-4" aria-hidden />}>
          {t('Create account')}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        {rich(t('Already have an account? {signin}'), {
          signin: (
            <Link to="/login" className="font-medium text-brand-strong hover:underline">
              {t('Sign in')}
            </Link>
          ),
        })}
      </p>
    </div>
  )
}
