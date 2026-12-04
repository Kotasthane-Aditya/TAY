import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowLeft, KeyRound, Mail } from 'lucide-react'
import { Button, Input } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import { AuthHeader, FormAlert, splitError } from './shared'
import { useT } from '@/i18n'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ForgotPasswordPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    const value = email.trim()
    if (!EMAIL_RE.test(value)) return setFieldError(t('Enter a valid email'))
    setFieldError(undefined)
    setBusy(true)
    try {
      const challenge = await authApi.forgotPassword({ email: value })
      navigate('/verify-otp', { state: { challenge, purpose: 'reset', email: value } })
    } catch (err) {
      const { fields, message } = splitError(err)
      setFieldError(fields.email)
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div>
      <AuthHeader icon={<KeyRound className="h-5 w-5" aria-hidden />} title={t('Reset your password')} subtitle={t('Enter the email you sign in with. If it matches an account, we’ll send a one-time code to verify it’s you.')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">{error && <FormAlert>{error}</FormAlert>}</div>
        <Input
          label={t('Email')}
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          leading={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldError}
          autoFocus
        />
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('Send code')}</Button>
      </form>
      <p className="mt-4 text-xs text-subtle">{t('For your security we show the same message whether or not an account exists for this address.')}</p>
      <Link to="/login" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand-strong hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {t('Back to sign in')}
      </Link>
    </div>
  )
}
