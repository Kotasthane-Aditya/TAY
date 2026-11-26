import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, Clock, Globe, LifeBuoy, Mail, MapPin, Phone, Send } from 'lucide-react'
import { Button, Card, CardHeader, Input, Select, Textarea } from '@/components/ui/primitives'
import { supportApi } from '@/api/services'
import { ApiError } from '@/api/http'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { COMPANY, docHref, type DocProps } from './common'
import { useT, tx } from '@/i18n'
import { rich } from '@/lib/rich'

// The English subject is what is sent to support; it is translated only where shown.
const SUBJECTS = [tx('General question'), tx('Technical support'), tx('Billing & plans'), tx('Voice / AI accuracy'), tx('Business account & onboarding'), tx('Privacy or data request'), tx('Feedback or feature request'), tx('Partnership')]
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function ContactDetails({ inApp }: DocProps) {
  const { t } = useT()
  const rows = [
    { icon: Mail, label: t('Email'), value: <a href={`mailto:${COMPANY.supportEmail}`} className="text-brand-strong hover:underline">{COMPANY.supportEmail}</a> },
    { icon: Phone, label: t('Phone'), value: <a href={`tel:${COMPANY.phone.replace(/\s/g, '')}`} className="text-brand-strong hover:underline">{COMPANY.phone}</a> },
    { icon: Clock, label: t('Hours'), value: t(COMPANY.hours) },
    { icon: MapPin, label: t('Office'), value: <>{COMPANY.name}<br />{COMPANY.city}</> },
    { icon: Globe, label: t('Website'), value: <a href={COMPANY.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-brand-strong hover:underline">{COMPANY.website}</a> },
  ]
  return (
    <Card>
      <CardHeader title={t('Get in touch')} subtitle={t('We usually reply within one business day.')} />
      <dl className="space-y-4 px-5 py-4">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex gap-3">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
            <div className="min-w-0 text-sm">
              <dt className="text-xs font-medium text-subtle">{label}</dt>
              <dd className="text-fg">{value}</dd>
            </div>
          </div>
        ))}
      </dl>
      <div className="border-t border-border px-5 py-4">
        <Link to={docHref('support', inApp)} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-strong hover:underline">
          <LifeBuoy className="h-4 w-4" aria-hidden /> {t('Browse the support FAQ first')}
        </Link>
      </div>
    </Card>
  )
}

export function ContactForm() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const empty = { name: user?.name ?? '', email: user?.email ?? '', subject: '', message: '' }
  const [form, setForm] = useState(empty)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [reference, setReference] = useState<string>()

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    const f: Record<string, string> = {}
    if (!form.name.trim()) f.name = t('Name is required')
    if (!EMAIL_RE.test(form.email.trim())) f.email = t('Enter a valid email')
    if (!form.subject) f.subject = t('Choose a subject')
    if (form.message.trim().length < 10) f.message = t('Tell us a bit more (10+ characters)')
    setFields(f)
    if (Object.keys(f).length) return
    setBusy(true)
    try {
      const res = await supportApi.createTicket({ name: form.name.trim(), email: form.email.trim(), subject: form.subject, message: form.message.trim() })
      setReference(res.reference)
      toast({ kind: 'success', title: t('Message sent'), body: t('Reference {reference}', { reference: res.reference }) })
    } catch (err) {
      const ae = err as ApiError
      setFields(ae.fields ?? {})
      setError(ae.code === 'OFFLINE' ? t('You’re offline. Reconnect and try again, or email us directly.') : ae.message)
    } finally {
      setBusy(false)
    }
  }

  if (reference) {
    return (
      <Card className="p-6 sm:p-8" aria-live="polite">
        <div className="flex flex-col items-center text-center">
          <span className="rounded-full bg-success-soft p-3 text-success">
            <CheckCircle2 className="h-7 w-7" aria-hidden />
          </span>
          <h2 className="mt-4 text-lg font-semibold text-fg">{t('Thanks — we’ve got your message')}</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">
            {rich(t('A confirmation has been sent to {email}. Quote this reference if you follow up:'), { email: <span className="font-medium text-fg">{form.email}</span> })}
          </p>
          <p className="mt-4 rounded-lg border border-dashed border-border-strong bg-surface-2 px-4 py-2 font-mono text-lg font-semibold tracking-wider text-fg">{reference}</p>
          <Button
            variant="secondary"
            className="mt-6"
            onClick={() => {
              setReference(undefined)
              setForm(empty)
            }}
          >
            {t('Send another message')}</Button>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader title={t('Send us a message')} subtitle={t('All fields are required.')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4 px-5 py-5">
        <div aria-live="assertive">
          {error && (
            <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('Name')} required autoComplete="name" value={form.name} onChange={set('name')} error={fields.name} />
          <Input label={t('Email')} type="email" required autoComplete="email" value={form.email} onChange={set('email')} error={fields.email} />
        </div>
        <Select label={t('Subject')} required placeholder={t('Choose a topic')} value={form.subject} onChange={set('subject')} options={SUBJECTS.map((s) => ({ value: s, label: t(s) }))} error={fields.subject} />
        <Textarea label={t('Message')} required rows={6} value={form.message} onChange={set('message')} error={fields.message} hint={t('Include steps to reproduce, task numbers or screenshot links if relevant.')} />
        <div className="flex justify-end">
          <Button type="submit" loading={busy} icon={<Send className="h-4 w-4" aria-hidden />}>
            {t('Send message')}</Button>
        </div>
      </form>
    </Card>
  )
}

export function ContactContent({ inApp }: DocProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <ContactForm />
      <div className="lg:order-none">
        <ContactDetails inApp={inApp} />
      </div>
    </div>
  )
}
