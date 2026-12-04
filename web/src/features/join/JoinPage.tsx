import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Building2, Info, LinkIcon, LogOut, Mail, Phone, PlusCircle, Send, ShieldCheck, User as UserIcon, UserPlus } from 'lucide-react'
import { ApiError } from '@/api/http'
import { joinApi } from '@/api/services'
import type { JoinInfoResponse, JoinRequest } from '@/api/contracts'
import { Avatar, Button, Card, Checkbox, EmptyState, ErrorState, Input, Select, Skeleton } from '@/components/ui/primitives'
import { DesignationPicker } from '@/components/hierarchy/DesignationPicker'
import { useAsync } from '@/hooks/useAsync'
import { indentedOptions } from '@/lib/hierarchy'
import { homePathFor, useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { FormAlert, PasswordInput, PasswordStrength, splitError } from '@/features/auth/shared'
import { JoinShell, type JoinBranding } from './JoinShell'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'
import { contactOf } from '@/lib/loginIdentifier'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NEW_POST = '__new_post__'

export default function JoinPage() {
  const { t } = useT()
  const { token = '' } = useParams()
  const status = useAuthStore((s) => s.status)
  const { data, error, reload } = useAsync(() => joinApi.info(token), [token])

  if (error && !data) {
    const invalid = error instanceof ApiError && error.status === 404
    return (
      <JoinShell>
        <Card>
          {invalid ? (
            <EmptyState
              className="py-16"
              icon={<LinkIcon className="h-6 w-6" />}
              title={t('This join link isn’t valid')}
              body={t('It may have been mistyped, turned off or replaced with a new link. Ask your administrator to share the current link.')}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/login">
                    <Button variant="secondary">{t('Go to sign in')}</Button>
                  </Link>
                  <Link to="/support">
                    <Button variant="ghost">{t('Get help')}</Button>
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="p-6">
              <ErrorState error={error} onRetry={reload} />
            </div>
          )}
        </Card>
      </JoinShell>
    )
  }

  if (!data || status === 'booting') {
    return (
      <JoinShell>
        <Card className="space-y-4 p-6" aria-busy="true">
          <span className="sr-only" role="status">
            {t('Loading join page')}</span>
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-40" />
          <Skeleton className="h-10" />
        </Card>
      </JoinShell>
    )
  }

  const branding: JoinBranding = { ...data.organization }
  return (
    <JoinShell branding={branding}>
      <JoinForm token={token} info={data} branding={branding} />
    </JoinShell>
  )
}

interface FormState {
  name: string
  email: string
  phone: string
  password: string
  confirm: string
  post?: string
  newName: string
  newParentId: string
  departmentId: string
  dateOfBirth: string
  joinedOn: string
}

const todayYmd = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function JoinForm({ token, info, branding }: { token: string; info: JoinInfoResponse; branding: JoinBranding }) {
  const { t } = useT()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const signedIn = !!user
  const org = info.organization.name
  const [f, setF] = useState<FormState>({ name: '', email: '', phone: '', password: '', confirm: '', newName: '', newParentId: '', departmentId: '', dateOfBirth: '', joinedOn: '' })
  const [accepted, setAccepted] = useState(false)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [existingAccount, setExistingAccount] = useState(false)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const noPosts = info.designations.length === 0
  const blocked = noPosts && !info.allowNewDesignations
  const parentOptions = useMemo(() => indentedOptions(info.designations), [info.designations])

  const upd = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((s) => ({ ...s, [k]: v }))
    setFields((e) => ({ ...e, [k]: '' }))
    if (k === 'password' || k === 'email') setExistingAccount(false)
  }

  const validate = () => {
    const e: Record<string, string> = {}
    if (!signedIn) {
      if (!f.name.trim()) e.name = t('Name is required')
      if (!EMAIL_RE.test(f.email.trim())) e.email = t('Enter a valid email')
      if (f.phone && !/^[+\d][\d\s-]{6,}$/.test(f.phone.trim())) e.phone = t('Enter a valid phone number')
      if (!f.password) e.password = t('Password is required')
      if (f.confirm !== f.password) e.confirm = t('Passwords do not match')
      if (!accepted) e.terms = t('Please accept the Terms of Use and Privacy Policy')
    }
    if (!f.post) e.post = t('Choose your post')
    else if (f.post === NEW_POST && !f.newName.trim()) e.newName = t('Enter the name of your post')
    if (f.dateOfBirth && f.dateOfBirth > todayYmd()) e.dateOfBirth = t('Date of birth can’t be in the future')
    if (f.joinedOn && f.joinedOn > todayYmd()) e.joinedOn = t('Joining date can’t be in the future')
    else if (f.joinedOn && f.dateOfBirth && f.joinedOn <= f.dateOfBirth) e.joinedOn = t('Joining date must be after your date of birth')
    return e
  }

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    setError(undefined)
    const e = validate()
    setFields(e)
    if (Object.keys(e).length) {
      setError(t('Please fix the highlighted fields.'))
      return
    }
    const body: JoinRequest = {
      ...(signedIn ? {} : { name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim() || undefined, password: f.password }),
      ...(f.post === NEW_POST ? { newDesignation: { name: f.newName.trim(), parentId: f.newParentId || undefined } } : { designationId: f.post }),
      departmentId: f.departmentId || undefined,
      dateOfBirth: f.dateOfBirth || undefined,
      joinedOn: f.joinedOn || undefined,
    }
    setBusy(true)
    try {
      const res = await joinApi.join(token, body)
      if (res.kind === 'otp') {
        const { kind: _kind, ...challenge } = res
        navigate('/verify-otp', { state: { challenge, purpose: 'register', email: f.email.trim(), joinOrg: org, joinToken: token } })
      } else if (res.kind === 'session') {
        useAuthStore.getState().acceptSession(res.session)
        toast({ kind: 'success', title: t('Welcome to {org}', { org }), body: t('You’ve joined the workspace.') })
        navigate(homePathFor(res.session.user), { replace: true })
      } else {
        // Pending accounts have no access until approved, so drop any local session.
        if (signedIn) await useAuthStore.getState().logout()
        navigate('/join/submitted', { replace: true, state: { organizationName: res.organizationName, branding } })
      }
    } catch (err) {
      const { fields: ff, message } = splitError(err)
      const next: Record<string, string> = { ...ff }
      if (ff['newDesignation.name']) next.newName = ff['newDesignation.name']
      if (ff['newDesignation.parentId']) next.newParentId = ff['newDesignation.parentId']
      if (ff.designationId) next.post = ff.designationId
      if (err instanceof ApiError && err.status === 401 && !signedIn) {
        // Existing email: the password must match that account.
        next.password = err.message || t('Incorrect password for this email.')
        setExistingAccount(true)
        setError(undefined)
      } else {
        setError(message ?? t('Please fix the highlighted fields.'))
      }
      setFields(next)
      setBusy(false)
    }
  }

  const signOut = async () => {
    setSigningOut(true)
    await useAuthStore.getState().logout()
    setSigningOut(false)
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div>
        <p className="text-sm font-medium text-brand-strong">{t('You’re invited')}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg">{t('You’re joining {org}', { org })}</h1>
        <p className="mt-1.5 text-sm text-muted">{t('Create your account and tell us your post so the right people can assign you work.')}</p>
      </div>

      {signedIn ? (
        <Card className="flex flex-wrap items-center gap-3 p-4">
          <Avatar name={user.name} color={user.avatarColor} size={40} />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">{t('Joining as')}</p>
            <p className="truncate text-sm font-medium text-fg">
              {user.name} <span className="font-normal text-subtle">({contactOf(user)})</span>
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" loading={signingOut} icon={<LogOut className="h-4 w-4" aria-hidden />} onClick={signOut}>
            {t('Use a different account')}</Button>
          {user.orgId && <p className="w-full text-xs text-warning">{t('This account already belongs to an organisation. Sign out and use a different email to join {org}.', { org })}</p>}
        </Card>
      ) : (
        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-fg">{t('Your account')}</h2>
          <Input label={t('Full name')} required autoComplete="name" leading={<UserIcon className="h-4 w-4" />} value={f.name} onChange={(e) => upd('name', e.target.value)} error={fields.name} />
          <Input
            label={t('Work email')}
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            leading={<Mail className="h-4 w-4" />}
            value={f.email}
            onChange={(e) => upd('email', e.target.value)}
            error={fields.email}
          />
          <Input
            label={t('Phone (optional)')}
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="+91 98765 43210"
            leading={<Phone className="h-4 w-4" />}
            value={f.phone}
            onChange={(e) => upd('phone', e.target.value)}
            error={fields.phone}
          />
          <div className="space-y-2">
            <PasswordInput
              label={t('Password')}
              required
              autoComplete="new-password"
              value={f.password}
              onChange={(e) => upd('password', e.target.value)}
              error={fields.password}
              hint={t('Already have an account with this email? Enter that account’s password.')}
            />
            {existingAccount && (
              <p className="text-xs text-muted" aria-live="polite">
                {t('This email already has an account — use that account’s password.')}{' '}
                <Link to="/forgot-password" className="font-medium text-brand-strong underline">
                  {t('Forgot it?')}</Link>
              </p>
            )}
            <PasswordStrength password={f.password} />
          </div>
          <PasswordInput label={t('Confirm password')} required autoComplete="new-password" value={f.confirm} onChange={(e) => upd('confirm', e.target.value)} error={fields.confirm} />
        </Card>
      )}

      <Card className="space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-base font-semibold text-fg">{t('Your post')}</h2>
          <p className="mt-0.5 text-sm text-muted">{t('Pick the position you hold at {org}. Posts are shown in reporting order.', { org })}</p>
        </div>
        {blocked ? (
          <FormAlert>{t('{org} hasn’t set up its posts yet. Ask your administrator to add them, then open this link again.', { org })}</FormAlert>
        ) : (
          <DesignationPicker
            label={t('Post')}
            required
            posts={info.designations}
            value={f.post}
            onChange={(v) => upd('post', v)}
            error={fields.post}
            extraOption={
              info.allowNewDesignations
                ? {
                    id: NEW_POST,
                    label: t('My post isn’t listed'),
                    description: t('Add it — your administrator will review it'),
                    icon: <PlusCircle className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden />,
                  }
                : undefined
            }
          />
        )}
        {f.post === NEW_POST && (
          <div className="grid gap-4 rounded-lg border border-dashed border-border-strong bg-surface-2 p-4 sm:grid-cols-2">
            <Input
              label={t('New post name')}
              required
              placeholder={t('e.g. Procurement Executive')}
              value={f.newName}
              onChange={(e) => upd('newName', e.target.value)}
              error={fields.newName}
              maxLength={80}
              autoFocus
            />
            <Select label={t('Reports to')} value={f.newParentId} onChange={(e) => upd('newParentId', e.target.value)} error={fields.newParentId} placeholder={t('Not sure')} options={parentOptions} />
            <p className="flex items-start gap-1.5 text-xs text-subtle sm:col-span-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {t('Your administrator will review new posts.')}
            </p>
          </div>
        )}
        {info.departments.length > 0 && (
          <Select
            label={t('Department (optional)')}
            value={f.departmentId}
            onChange={(e) => upd('departmentId', e.target.value)}
            error={fields.departmentId}
            placeholder={t('Select department')}
            options={info.departments.map((d) => ({ value: d.id, label: d.name }))}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={t('Date of birth (optional)')}
            type="date"
            autoComplete="bday"
            max={todayYmd()}
            value={f.dateOfBirth}
            onChange={(e) => upd('dateOfBirth', e.target.value)}
            error={fields.dateOfBirth}
            hint={t('Only the day and month are shown to colleagues.')}
          />
          <Input
            label={t('Date of joining (optional)')}
            type="date"
            max={todayYmd()}
            value={f.joinedOn}
            onChange={(e) => upd('joinedOn', e.target.value)}
            error={fields.joinedOn}
            hint={t('When you started at {org}.', { org: org })}
          />
        </div>
      </Card>

      {info.requiresApproval && (
        <FormAlert tone="info">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <ShieldCheck className="h-4 w-4" aria-hidden /> {t('Approval required')}
          </span>
          <span className="block">{t('Your administrator will approve your request before you can sign in.')}</span>
        </FormAlert>
      )}

      {!signedIn && (
        <div>
          <Checkbox
            checked={accepted}
            onChange={(e) => {
              setAccepted(e.target.checked)
              setFields((x) => ({ ...x, terms: '' }))
            }}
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
      )}

      <div aria-live="assertive">{error && <FormAlert>{error}</FormAlert>}</div>

      <Button
        type="submit"
        size="lg"
        className="w-full"
        loading={busy}
        disabled={blocked}
        icon={info.requiresApproval ? <Send className="h-4 w-4" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
      >
        {info.requiresApproval ? t('Send join request') : t('Join {org}', { org: org })}
      </Button>

      {!signedIn && (
        <p className="text-center text-sm text-muted">
          <Building2 className="mr-1 inline h-4 w-4 align-[-3px] text-subtle" aria-hidden />
          {rich(t('Already a member of {org}? {signin}', { org }), {
            signin: (
              <Link to="/login" className="font-medium text-brand-strong hover:underline">
                {t('Sign in')}
              </Link>
            ),
          })}
        </p>
      )}
    </form>
  )
}
