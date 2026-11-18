import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, Clock, Globe, LifeBuoy, Mail, MapPin, Phone, Send } from 'lucide-react'
import { Button, Card, CardHeader, Input, Select, Textarea } from '@/components/ui/primitives'
import { supportApi } from '@/api/services'
import { ApiError } from '@/api/http'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { COMPANY, docHref, type DocProps } from './common'

const SUBJECTS = ['General question', 'Technical support', 'Billing & plans', 'Voice / AI accuracy', 'Business account & onboarding', 'Privacy or data request', 'Feedback or feature request', 'Partnership']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function ContactDetails({ inApp }: DocProps) {
  const rows = [
    { icon: Mail, label: 'Email', value: <a href={`mailto:${COMPANY.supportEmail}`} className="text-brand-strong hover:underline">{COMPANY.supportEmail}</a> },
    { icon: Phone, label: 'Phone', value: <a href={`tel:${COMPANY.phone.replace(/\s/g, '')}`} className="text-brand-strong hover:underline">{COMPANY.phone}</a> },
    { icon: Clock, label: 'Hours', value: COMPANY.hours },
    { icon: MapPin, label: 'Office', value: <>{COMPANY.name}<br />{COMPANY.city}</> },
    { icon: Globe, label: 'Website', value: <a href={COMPANY.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-brand-strong hover:underline">{COMPANY.website}</a> },
  ]
  return (
    <Card>
      <CardHeader title="Get in touch" subtitle="We usually reply within one business day." />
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
          <LifeBuoy className="h-4 w-4" aria-hidden /> Browse the support FAQ first
        </Link>
      </div>
    </Card>
  )
}

export function ContactForm() {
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
    if (!form.name.trim()) f.name = 'Name is required'
    if (!EMAIL_RE.test(form.email.trim())) f.email = 'Enter a valid email'
    if (!form.subject) f.subject = 'Choose a subject'
    if (form.message.trim().length < 10) f.message = 'Tell us a bit more (10+ characters)'
    setFields(f)
    if (Object.keys(f).length) return
    setBusy(true)
    try {
      const res = await supportApi.createTicket({ name: form.name.trim(), email: form.email.trim(), subject: form.subject, message: form.message.trim() })
      setReference(res.reference)
      toast({ kind: 'success', title: 'Message sent', body: `Reference ${res.reference}` })
    } catch (err) {
      const ae = err as ApiError
      setFields(ae.fields ?? {})
      setError(ae.code === 'OFFLINE' ? 'You’re offline. Reconnect and try again, or email us directly.' : ae.message)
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
          <h2 className="mt-4 text-lg font-semibold text-fg">Thanks — we’ve got your message</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">
            A confirmation has been sent to <span className="font-medium text-fg">{form.email}</span>. Quote this reference if you follow up:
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
            Send another message
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader title="Send us a message" subtitle="All fields are required." />
      <form onSubmit={onSubmit} noValidate className="space-y-4 px-5 py-5">
        <div aria-live="assertive">
          {error && (
            <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" required autoComplete="name" value={form.name} onChange={set('name')} error={fields.name} />
          <Input label="Email" type="email" required autoComplete="email" value={form.email} onChange={set('email')} error={fields.email} />
        </div>
        <Select label="Subject" required placeholder="Choose a topic" value={form.subject} onChange={set('subject')} options={SUBJECTS.map((s) => ({ value: s, label: s }))} error={fields.subject} />
        <Textarea label="Message" required rows={6} value={form.message} onChange={set('message')} error={fields.message} hint="Include steps to reproduce, task numbers or screenshot links if relevant." />
        <div className="flex justify-end">
          <Button type="submit" loading={busy} icon={<Send className="h-4 w-4" aria-hidden />}>
            Send message
          </Button>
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
