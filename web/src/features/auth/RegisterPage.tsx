import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Mail, Phone, User as UserIcon, UserPlus } from 'lucide-react'
import { Button, Checkbox, Input } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import { AuthHeader, FormAlert, PasswordInput, PasswordStrength, passwordValid, splitError } from './shared'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function RegisterPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '' })
  const [accepted, setAccepted] = useState(false)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const validate = () => {
    const f: Record<string, string> = {}
    if (!form.name.trim()) f.name = 'Name is required'
    if (!EMAIL_RE.test(form.email.trim())) f.email = 'Enter a valid email'
    if (form.phone && !/^[+\d][\d\s-]{6,}$/.test(form.phone.trim())) f.phone = 'Enter a valid phone number'
    if (!passwordValid(form.password)) f.password = 'Password does not meet all the requirements below'
    if (form.confirm !== form.password) f.confirm = 'Passwords do not match'
    if (!accepted) f.terms = 'Please accept the Terms of Use and Privacy Policy'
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
      const challenge = await authApi.register({ name: form.name.trim(), email, phone: form.phone.trim() || undefined, password: form.password })
      navigate('/verify-otp', { state: { challenge, purpose: 'register', email } })
    } catch (err) {
      const { fields: ff, message } = splitError(err)
      setFields(ff)
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div>
      <AuthHeader title="Create your account" subtitle="Start capturing tasks by voice or form. It takes less than a minute." />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">{error && <FormAlert>{error}</FormAlert>}</div>
        <Input label="Full name" required autoComplete="name" leading={<UserIcon className="h-4 w-4" />} value={form.name} onChange={set('name')} error={fields.name} autoFocus />
        <Input label="Email" type="email" required autoComplete="email" inputMode="email" leading={<Mail className="h-4 w-4" />} value={form.email} onChange={set('email')} error={fields.email} />
        <Input
          label="Phone (optional)"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="+91 98765 43210"
          leading={<Phone className="h-4 w-4" />}
          value={form.phone}
          onChange={set('phone')}
          error={fields.phone}
          hint="Used for SMS reminders if you enable them."
        />
        <div className="space-y-2">
          <PasswordInput label="Password" required autoComplete="new-password" value={form.password} onChange={set('password')} error={fields.password} />
          <PasswordStrength password={form.password} />
        </div>
        <PasswordInput label="Confirm password" required autoComplete="new-password" value={form.confirm} onChange={set('confirm')} error={fields.confirm} />

        <div>
          <Checkbox
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            aria-invalid={!!fields.terms || undefined}
            label={
              <>
                I agree to the{' '}
                <a href="/terms" target="_blank" rel="noopener" className="font-medium text-brand-strong underline">
                  Terms of Use
                </a>{' '}
                and{' '}
                <a href="/privacy" target="_blank" rel="noopener" className="font-medium text-brand-strong underline">
                  Privacy Policy
                </a>
              </>
            }
          />
          {fields.terms && (
            <p className="mt-1 text-xs text-danger" role="alert">
              {fields.terms}
            </p>
          )}
        </div>

        <Button type="submit" size="lg" className="w-full" loading={busy} icon={<UserPlus className="h-4 w-4" aria-hidden />}>
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-brand-strong hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  )
}
