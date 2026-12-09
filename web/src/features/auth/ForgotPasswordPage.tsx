import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowLeft, KeyRound, User as UserIcon } from 'lucide-react'
import { Button, Input } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import { AuthHeader, FormAlert, splitError } from './shared'
import { useT } from '@/i18n'
import { classifyLoginIdentifier } from '@/lib/loginIdentifier'

export default function ForgotPasswordPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [fieldError, setFieldError] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    // Email gets its code by email, a phone number gets it by SMS.
    const id = classifyLoginIdentifier(identifier)
    if (id.kind === 'invalid') return setFieldError(id.reason === 'empty' ? t('Email or phone number is required') : t('Enter a valid email or phone number'))
    setFieldError(undefined)
    setBusy(true)
    try {
      const challenge = await authApi.forgotPassword(id.kind === 'phone' ? { phone: id.phone } : { email: id.email })
      navigate('/verify-otp', { state: { challenge, purpose: 'reset', email: id.kind === 'email' ? id.email : undefined } })
    } catch (err) {
      const { fields, message } = splitError(err)
      setFieldError(fields.identifier ?? fields.email ?? fields.phone)
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div>
      <AuthHeader icon={<KeyRound className="h-5 w-5" aria-hidden />} title={t('Reset your password')} subtitle={t('Enter the email or phone number you sign in with. If it matches an account, we’ll send a one-time code to verify it’s you.')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">{error && <FormAlert>{error}</FormAlert>}</div>
        <Input
          label={t('Email or phone number')}
          type="text"
          required
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="98765 43210 or you@company.com"
          leading={<UserIcon className="h-4 w-4" />}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          error={fieldError}
          autoFocus
        />
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('Send code')}</Button>
      </form>
      <p className="mt-4 text-xs text-subtle">{t('For your security we show the same message whether or not an account exists for this email or phone number.')}</p>
      <Link to="/login" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand-strong hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {t('Back to sign in')}
      </Link>
    </div>
  )
}
