import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Building2, LogIn, User as UserIcon } from 'lucide-react'
import { Button, Input } from '@/components/ui/primitives'
import { homePathFor, useAuthStore } from '@/store/authStore'
import type { User } from '@/types/models'
import { classifyLoginIdentifier } from '@/lib/loginIdentifier'
import { AuthHeader, FormAlert, PasswordInput, splitError } from './shared'
import { useT } from '@/i18n'

/** Only allow in-app relative redirects (prevents open-redirects via ?next=). */
function safeNext(next: string | null) {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return undefined
  return next
}

export default function LoginPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const login = useAuthStore((s) => s.login)
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<{ message: string; kind: 'failed' | 'deactivated' | 'pending' | 'declined' } | null>(null)

  // The sign-in field takes an email address or a phone number; the server accepts either with the password.
  const signIn = async (creds: { identifier: string; password: string }, key: string) => {
    setBusy(key)
    setError(null)
    setFields({})
    try {
      const id = classifyLoginIdentifier(creds.identifier)
      const user: User = await login(id.kind === 'phone' ? { phone: id.phone, password: creds.password } : { email: creds.identifier.trim(), password: creds.password })
      navigate(safeNext(params.get('next')) ?? homePathFor(user), { replace: true })
    } catch (e) {
      const { fields: f, message, code, original } = splitError(e)
      setFields(f)
      if (message) setError({ message, kind: code !== 'FORBIDDEN' ? 'failed' : /waiting for approval|verify your email/i.test(original ?? message) ? 'pending' : /declined/i.test(original ?? message) ? 'declined' : 'deactivated' })
      setBusy(null)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const f: Record<string, string> = {}
    const id = classifyLoginIdentifier(identifier)
    if (id.kind === 'invalid') f.identifier = id.reason === 'empty' ? t('Email or phone number is required') : t('Enter a valid email or phone number')
    if (!password) f.password = t('Password is required')
    if (Object.keys(f).length) return setFields(f)
    void signIn({ identifier, password }, 'form')
  }

  return (
    <div>
      <AuthHeader title={t('Welcome back')} subtitle={t('Sign in to capture, track and follow up on your tasks.')} />

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">
          {error && (
            <FormAlert tone={error.kind === 'pending' ? 'info' : 'danger'}>
              <p className="font-medium">{{ failed: t('Sign-in failed'), deactivated: t('Account deactivated'), pending: t('Waiting for approval'), declined: t('Join request declined') }[error.kind]}</p>
              <p className="mt-0.5 opacity-90">{error.message}</p>
              {error.kind === 'failed' && (
                <p className="mt-1 text-xs opacity-90">
                  <Link to="/forgot-password" className="font-medium underline">
                    {t('Forgot it? Reset your password')}</Link>
                </p>
              )}
            </FormAlert>
          )}
        </div>

        <Input
          label={t('Email or phone number')}
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          leading={<UserIcon className="h-4 w-4" />}
          placeholder="98765 43210 or you@company.com"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          error={fields.identifier ?? fields.email ?? fields.phone}
          autoFocus
        />
        <div>
          <PasswordInput
            label={t('Password')}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            // Copying a password from a table or doc often drags a trailing space/newline along, which the server
            // (correctly) treats as part of the password. Strip surrounding whitespace from pasted text only.
            onPaste={(e) => {
              const text = e.clipboardData.getData('text')
              if (text === text.trim()) return
              e.preventDefault()
              const el = e.currentTarget
              el.setRangeText(text.trim(), el.selectionStart ?? 0, el.selectionEnd ?? 0, 'end')
              setPassword(el.value)
            }}
            error={fields.password}
          />
          <div className="mt-1.5 text-right">
            <Link to="/forgot-password" className="text-xs font-medium text-brand-strong hover:underline">
              {t('Forgot password?')}</Link>
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full" loading={busy === 'form'} disabled={!!busy} icon={<LogIn className="h-4 w-4" aria-hidden />}>
          {t('Sign in')}</Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        <Link to="/register" className="font-medium text-brand-strong hover:underline">
          {t('New here? Create an account')}</Link>
      </p>
      <p className="mt-2 flex items-start justify-center gap-1.5 text-center text-xs text-subtle">
        <Building2 className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{t('Joining your company? Open the link your administrator shared.')}</span>
      </p>
    </div>
  )
}
