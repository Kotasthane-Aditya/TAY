import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { AlertCircle, Check, Eye, EyeOff, X } from 'lucide-react'
import { Field } from '@/components/ui/primitives'
import { ApiError } from '@/api/http'
import { cn } from '@/lib/format'
import { TayMark } from '@/components/brand/TayLogo'
import { t, useT, tx } from '@/i18n'

/** Compact brand header used on every auth screen (the left panel is hidden on small screens). */
export function AuthHeader({ title, subtitle, icon }: { title: ReactNode; subtitle?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-8">
      {icon ? (
        <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-brand-fg shadow-sm">{icon}</span>
      ) : (
        <TayMark size={44} className="mb-5 hidden shadow-sm lg:block" />
      )}
      <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
    </div>
  )
}

/** General (non-field) error. Rendered inside an aria-live region by callers. */
export function FormAlert({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'info' | 'success' }) {
  const toneCls = {
    danger: 'border-danger/30 bg-danger-soft text-danger',
    info: 'border-info/30 bg-info-soft text-info',
    success: 'border-success/30 bg-success-soft text-success',
  }[tone]
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm', toneCls)}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** Splits an unknown error into field errors + a general message. */
export function splitError(e: unknown): { fields: Record<string, string>; message?: string; code?: string; original?: string } {
  if (e instanceof ApiError) {
    const fields = e.fields ?? {}
    const hasFields = Object.keys(fields).length > 0
    return { fields, message: hasFields && e.code === 'VALIDATION_FAILED' ? undefined : e.message, code: e.code, original: e.original ?? e.message }
  }
  return { fields: {}, message: t((e as Error)?.message || 'Something went wrong. Please try again.') }
}

type PasswordInputProps = InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode; error?: string }

/** Password input with a show/hide toggle. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput({ label, hint, error, required, className, ...rest }, ref) {
  const { t } = useT()
  const [show, setShow] = useState(false)
  return (
    <Field label={label} hint={hint} error={error} required={required}>
      {(id, describedBy) => (
        <div className="relative">
          <input
            ref={ref}
            id={id}
            type={show ? 'text' : 'password'}
            required={required}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            className={cn(
              'h-10 w-full rounded-lg border bg-surface pr-11 pl-3 text-sm text-fg placeholder:text-subtle transition-colors focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none',
              error ? 'border-danger' : 'border-border',
              className,
            )}
            {...rest}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-e-lg text-subtle hover:text-fg"
            aria-label={show ? t('Hide password') : t('Show password')}
            aria-pressed={show}
          >
            {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
          </button>
        </div>
      )}
    </Field>
  )
})

// ---------- Password rules (mirror the server: 8+ chars, upper, lower, number) ----------

export const PASSWORD_RULES = [
  { id: 'len', label: tx('At least 8 characters'), test: (p: string) => p.length >= 8 },
  { id: 'upper', label: tx('An uppercase letter'), test: (p: string) => /[A-Z]/.test(p) },
  { id: 'lower', label: tx('A lowercase letter'), test: (p: string) => /[a-z]/.test(p) },
  { id: 'num', label: tx('A number'), test: (p: string) => /\d/.test(p) },
]

export function passwordValid(p: string) {
  return PASSWORD_RULES.every((r) => r.test(p))
}

export function PasswordStrength({ password }: { password: string }) {
  const { t } = useT()
  const passed = PASSWORD_RULES.filter((r) => r.test(password)).length
  const bonus = password.length >= 12 || /[^A-Za-z0-9]/.test(password) ? 1 : 0
  const score = password ? Math.min(passed + (passed === 4 ? bonus : 0), 5) : 0
  const label = !password ? t('Enter a password') : score <= 2 ? t('Weak') : score === 3 ? t('Fair') : score === 4 ? t('Good') : t('Strong')
  const barTone = score <= 2 ? 'bg-danger' : score === 3 ? 'bg-warning' : 'bg-success'
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className={cn('h-1.5 flex-1 rounded-full transition-colors', i < score ? barTone : 'bg-surface-3')} />
          ))}
        </div>
        <span className="w-16 text-right text-xs font-medium text-muted" aria-live="polite">
          <span className="sr-only">{t('Password strength:')}</span>
          {label}
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        {PASSWORD_RULES.map((r) => {
          const ok = r.test(password)
          return (
            <li key={r.id} className={cn('flex items-center gap-1.5 text-xs', ok ? 'text-success' : 'text-subtle')}>
              {ok ? <Check className="h-3.5 w-3.5" aria-hidden /> : <X className="h-3.5 w-3.5" aria-hidden />}
              <span>
                <span aria-hidden>{t(r.label)}</span>
                <span className="sr-only">{ok ? t('{rule} (met)', { rule: t(r.label) }) : t('{rule} (not met)', { rule: t(r.label) })}</span>
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
