import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { KeyRound, LockKeyhole } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import { toast } from '@/store/uiStore'
import { AuthHeader, FormAlert, PasswordInput, PasswordStrength, passwordValid, splitError } from './shared'
import { useT } from '@/i18n'

export default function ResetPasswordPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const resetToken = (useLocation().state as { resetToken?: string } | null)?.resetToken
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  if (!resetToken) {
    return (
      <EmptyState
        icon={<KeyRound className="h-6 w-6" />}
        title={t('Your reset session has expired')}
        body={t('For security, password reset links work once and only right after verifying your code. Request a new code to continue.')}
        action={
          <Link to="/forgot-password">
            <Button>{t('Request a new code')}</Button>
          </Link>
        }
      />
    )
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    const f: Record<string, string> = {}
    if (!passwordValid(password)) f.newPassword = t('Password does not meet all the requirements below')
    if (confirm !== password) f.confirm = t('Passwords do not match')
    setFields(f)
    if (Object.keys(f).length) return
    setBusy(true)
    try {
      await authApi.resetPassword({ resetToken, newPassword: password })
      toast({ kind: 'success', title: t('Password updated'), body: t('Sign in with your new password.') })
      navigate('/login', { replace: true })
    } catch (err) {
      const { fields: ff, message } = splitError(err)
      setFields(ff)
      setError(message)
      setBusy(false)
    }
  }

  return (
    <div>
      <AuthHeader icon={<LockKeyhole className="h-5 w-5" aria-hidden />} title={t('Choose a new password')} subtitle={t('Your identity is verified. Pick a strong password you don’t use elsewhere.')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">
          {error && (
            <FormAlert>
              {error}{' '}
              <Link to="/forgot-password" className="font-medium underline">
                {t('Start again')}</Link>
            </FormAlert>
          )}
        </div>
        <div className="space-y-2">
          <PasswordInput label={t('New password')} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fields.newPassword} autoFocus />
          <PasswordStrength password={password} />
        </div>
        <PasswordInput label={t('Confirm new password')} required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fields.confirm} />
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('Update password')}</Button>
      </form>
    </div>
  )
}
