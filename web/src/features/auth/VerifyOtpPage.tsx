import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { MailCheck, RotateCw, ShieldCheck, Smartphone } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui/primitives'
import { authApi } from '@/api/services'
import type { OtpChallenge } from '@/api/contracts'
import { env } from '@/config/env'
import { homePathFor, useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { cn } from '@/lib/format'
import { AuthHeader, FormAlert, splitError } from './shared'
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'

const LENGTH = 6
const RESEND_SECONDS = 30

interface OtpState {
  challenge: OtpChallenge
  purpose: 'register' | 'reset'
  email?: string
  /** Set when the code confirms a company join (from /join/:token). */
  joinOrg?: string
  joinToken?: string
}

export default function VerifyOtpPage() {
  const { t } = useT()
  const location = useLocation()
  const state = location.state as OtpState | null
  if (!state?.challenge) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-6 w-6" />}
        title={t('Verification session not found')}
        body={t('This page is opened after you register or request a password reset. Start again to get a new code.')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/login">
              <Button variant="secondary">{t('Back to sign in')}</Button>
            </Link>
            <Link to="/forgot-password">
              <Button variant="ghost">{t('Reset password')}</Button>
            </Link>
          </div>
        }
      />
    )
  }
  return <OtpForm initial={state} />
}

function OtpForm({ initial }: { initial: OtpState }) {
  const { t } = useT()
  const navigate = useNavigate()
  const [challenge, setChallenge] = useState(initial.challenge)
  const [digits, setDigits] = useState<string[]>(Array(LENGTH).fill(''))
  const [error, setError] = useState<string>()
  const [info, setInfo] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldown, setCooldown] = useState(RESEND_SECONDS)
  const refs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  useEffect(() => {
    refs.current[0]?.focus()
  }, [])

  const focus = (i: number) => refs.current[Math.max(0, Math.min(LENGTH - 1, i))]?.focus()

  const submit = async (code: string) => {
    if (code.length !== LENGTH || busy) return
    setBusy(true)
    setError(undefined)
    setInfo(undefined)
    try {
      const res = await authApi.verifyOtp({ challengeId: challenge.challengeId, code })
      if (res.kind === 'session') {
        useAuthStore.getState().acceptSession(res.session)
        if (initial.joinOrg) {
          toast({ kind: 'success', title: t('Welcome to {org}', { org: initial.joinOrg }), body: t('Your email is verified and you’ve joined the workspace.') })
          navigate(homePathFor(res.session.user), { replace: true })
        } else {
          toast({ kind: 'success', title: challenge.channel === 'sms' ? t('Phone number verified') : t('Email verified'), body: t('Let’s set up your workspace.') })
          navigate('/onboarding', { replace: true })
        }
      } else if (res.kind === 'pending') {
        navigate('/join/submitted', { replace: true, state: { organizationName: res.organizationName } })
      } else {
        navigate('/reset-password', { replace: true, state: { resetToken: res.resetToken } })
      }
    } catch (e) {
      const { fields, message } = splitError(e)
      setError(fields.code ?? message ?? t('Verification failed'))
      setDigits(Array(LENGTH).fill(''))
      setBusy(false)
      setTimeout(() => focus(0), 0)
    }
  }

  const setAt = (i: number, value: string) => {
    const next = [...digits]
    next[i] = value
    setDigits(next)
    return next
  }

  const onChange = (i: number, raw: string) => {
    const clean = raw.replace(/\D/g, '')
    if (!clean) return setAt(i, '')
    if (clean.length > 1) return fillFrom(i, clean)
    const next = setAt(i, clean)
    if (i < LENGTH - 1) focus(i + 1)
    if (next.every(Boolean)) void submit(next.join(''))
  }

  const fillFrom = (start: number, text: string) => {
    const next = [...digits]
    const chars = text.replace(/\D/g, '').slice(0, LENGTH - start).split('')
    chars.forEach((c, k) => (next[start + k] = c))
    setDigits(next)
    focus(start + chars.length)
    if (next.every(Boolean)) void submit(next.join(''))
  }

  const onKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      e.preventDefault()
      setAt(i - 1, '')
      focus(i - 1)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      focus(i - 1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      focus(i + 1)
    }
  }

  const onPaste = (i: number, e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!/\d/.test(text)) return
    e.preventDefault()
    fillFrom(text.replace(/\D/g, '').length >= LENGTH ? 0 : i, text)
  }

  const resend = async () => {
    setResending(true)
    setError(undefined)
    setInfo(undefined)
    try {
      const c = await authApi.resendOtp(challenge.challengeId)
      setChallenge(c)
      setCooldown(RESEND_SECONDS)
      setInfo(t('A new code was sent to {destination}.', { destination: c.destinationMasked }))
    } catch (e) {
      setError(splitError(e).message)
    } finally {
      setResending(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const code = digits.join('')
    if (code.length !== LENGTH) return setError(t('Enter all 6 digits'))
    void submit(code)
  }

  const isReset = initial.purpose === 'reset'
  const bySms = challenge.channel === 'sms'
  const title = bySms ? (isReset ? t('Check your messages') : t('Verify your phone number')) : isReset ? t('Check your inbox') : t('Verify your email')
  const sentTo = bySms
    ? isReset
      ? t('If an account exists for that number, we sent a 6-digit code by SMS to {destination}. It expires in 10 minutes.')
      : t('We sent a 6-digit code by SMS to {destination}. It expires in 10 minutes.')
    : isReset
      ? t('If an account exists for that address, we sent a 6-digit code to {destination}. It expires in 10 minutes.')
      : t('We sent a 6-digit code to {destination}. It expires in 10 minutes.')

  return (
    <div>
      <AuthHeader
        icon={bySms ? <Smartphone className="h-5 w-5" aria-hidden /> : <MailCheck className="h-5 w-5" aria-hidden />}
        title={title}
        subtitle={
          <>
            {rich(sentTo, {
              destination: <span className="font-medium text-fg">{challenge.destinationMasked}</span>,
            })}
            {initial.joinOrg && <> {t('Verifying your email completes your request to join {org}.', { org: initial.joinOrg })}</>}
          </>
        }
      />
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-fg">{t('Verification code')}</legend>
          <div className="flex justify-between gap-2 sm:gap-3">
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => {
                  refs.current[i] = el
                }}
                value={d}
                onChange={(e) => onChange(i, e.target.value)}
                onKeyDown={(e) => onKeyDown(i, e)}
                onPaste={(e) => onPaste(i, e)}
                onFocus={(e) => e.target.select()}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={i === 0 ? 'one-time-code' : 'off'}
                maxLength={i === 0 ? LENGTH : 1}
                disabled={busy}
                aria-label={t('Digit {n} of {total}', { n: i + 1, total: LENGTH })}
                aria-invalid={!!error || undefined}
                className={cn(
                  'h-12 w-full min-w-0 rounded-lg border bg-surface text-center text-xl font-semibold text-fg tabular-nums transition-colors focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none sm:h-14',
                  error ? 'border-danger' : d ? 'border-border-strong' : 'border-border',
                )}
              />
            ))}
          </div>
        </fieldset>

        <div aria-live="polite" className="space-y-2">
          {error && <FormAlert>{error}</FormAlert>}
          {info && <FormAlert tone="success">{info}</FormAlert>}
          {(env.useMock || challenge.devCode) && (
            <p className="text-xs text-subtle">
              {rich(env.useMock ? t('Demo code: {code}') : t('Development code: {code}'), {
                code: <span className="font-mono font-semibold text-muted">{challenge.devCode ?? '123456'}</span>,
              })}
            </p>
          )}
        </div>

        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {isReset ? t('Continue') : t('Verify and continue')}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted">{t('Didn’t get it?')}</span>
          <Button type="button" variant="ghost" size="sm" onClick={resend} disabled={cooldown > 0} loading={resending} icon={<RotateCw className="h-3.5 w-3.5" aria-hidden />}>
            {cooldown > 0 ? t('Resend in {cooldown}s', { cooldown: cooldown }) : t('Resend code')}
          </Button>
        </div>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        {rich(t('Wrong address? {restart}'), {
          restart: (
            <Link to={isReset ? '/forgot-password' : initial.joinToken ? `/join/${initial.joinToken}` : '/register'} className="font-medium text-brand-strong hover:underline">
              {t('Start again')}
            </Link>
          ),
        })}
      </p>
    </div>
  )
}
