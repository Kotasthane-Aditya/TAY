import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Bell, CheckSquare, ImagePlus, Info, Plus, Trash2 } from 'lucide-react'
import type { Organization, WhitelistEntry } from '@/types/models'
import { orgApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, ErrorState, Input, PageHeader, PageLoader, Segmented, Select, Switch, Tabs } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtBytes } from '@/lib/format'
import { uid } from '@/lib/id'
import { CURRENCIES, currencyLabel } from '@/lib/money'
import { useAuthStore, usePermission } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { errorFields, errorMessage } from './shared'
import { tx, useT } from '@/i18n'

type Tab = 'profile' | 'branding' | 'whitelist' | 'carry'
// The English name is the stored value (sent to the API); only the label shown is translated.
const INDUSTRIES = [tx('Manufacturing'), tx('Information Technology'), tx('Financial Services'), tx('Healthcare'), tx('Retail'), tx('Education'), tx('Logistics'), tx('Professional Services'), tx('Government'), tx('Other')]
const SWATCHES = ['#4f46e5', '#2563eb', '#0891b2', '#0d9488', '#059669', '#65a30d', '#d97706', '#ea580c', '#dc2626', '#db2777', '#7c3aed', '#111827']
const MAX_LOGO = 200 * 1024
const HEX = /^#[0-9a-f]{6}$/i

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
const textOn = (hex: string) => (luminance(hex) > 0.4 ? '#111827' : '#ffffff')

export default function OrganizationPage() {
  const { t } = useT()
  const canOrg = usePermission('org.manage')
  const canBrand = usePermission('branding.manage')
  const { data, error, reload, setData } = useAsync(() => orgApi.get(), [])
  const tabs = useMemo(
    () =>
      [
        canOrg && { value: 'profile' as Tab, label: t('Profile') },
        canBrand && { value: 'branding' as Tab, label: t('Branding') },
        canBrand && { value: 'whitelist' as Tab, label: t('Application whitelist') },
        canOrg && { value: 'carry' as Tab, label: t('Carry-forward & aging') },
      ].filter((x): x is { value: Tab; label: string } => !!x),
    [canOrg, canBrand, t],
  )
  const [tab, setTab] = useState<Tab>(tabs[0]?.value ?? 'profile')

  const applied = (org: Organization, title: string) => {
    setData(org)
    useAuthStore.getState().setOrganization(org)
    toast({ kind: 'success', title })
  }

  return (
    <div>
      <PageHeader title={t('Organisation & branding')} subtitle={t('Profile, white-label branding, integrations and carry-forward rules')} />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <PageLoader />
      ) : (
        <>
          <Tabs value={tab} onChange={setTab} tabs={tabs} />
          <div className="mt-6">
            {tab === 'profile' && canOrg && <ProfileTab org={data} onSaved={(o) => applied(o, t('Organisation profile saved'))} />}
            {tab === 'branding' && canBrand && <BrandingTab org={data} onSaved={(o) => applied(o, t('Branding updated'))} />}
            {tab === 'whitelist' && canBrand && <WhitelistTab org={data} onSaved={(o) => applied(o, t('Application whitelist saved'))} />}
            {tab === 'carry' && canOrg && <CarryTab org={data} onSaved={(o) => applied(o, t('Carry-forward settings saved'))} />}
          </div>
        </>
      )}
    </div>
  )
}

function SaveBar({ dirty, busy, onSave, onReset }: { dirty: boolean; busy: boolean; onSave: () => void; onReset: () => void }) {
  const { t } = useT()
  return (
    <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
      {dirty && <Badge tone="warning" className="mr-auto">{t('Unsaved changes')}</Badge>}
      <Button variant="ghost" disabled={!dirty || busy} onClick={onReset}>
        {t('Reset')}</Button>
      <Button disabled={!dirty} loading={busy} onClick={onSave}>
        {t('Save changes')}</Button>
    </div>
  )
}

// ---------- Profile ----------

function ProfileTab({ org, onSaved }: { org: Organization; onSaved: (o: Organization) => void }) {
  const { t } = useT()
  const [name, setName] = useState(org.name)
  const [industry, setIndustry] = useState(org.industry ?? '')
  const [timezone, setTimezone] = useState(org.timezone)
  const [currency, setCurrency] = useState(org.currency ?? 'INR')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const zones = useMemo(() => {
    let list: string[] = []
    try {
      list = Intl.supportedValuesOf('timeZone')
    } catch {
      list = ['UTC', 'Asia/Kolkata', 'Europe/London', 'America/New_York']
    }
    return list.includes(org.timezone) ? list : [org.timezone, ...list]
  }, [org.timezone])
  const dirty = name !== org.name || industry !== (org.industry ?? '') || timezone !== org.timezone || currency !== (org.currency ?? 'INR')
  const reset = () => {
    setName(org.name)
    setIndustry(org.industry ?? '')
    setTimezone(org.timezone)
    setCurrency(org.currency ?? 'INR')
    setErrors({})
  }

  async function save() {
    if (!name.trim()) return setErrors({ name: t('Name is required') })
    setBusy(true)
    try {
      onSaved(await orgApi.update({ name: name.trim(), industry: industry || undefined, timezone, currency }))
    } catch (e) {
      setErrors(errorFields(e))
      toast({ kind: 'error', title: t('Could not save profile'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  const industries = industry && !INDUSTRIES.includes(industry) ? [industry, ...INDUSTRIES] : INDUSTRIES
  return (
    <Card className="max-w-2xl">
      <CardHeader title={t('Organisation profile')} />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Input label={t('Organisation name')} required value={name} onChange={(e) => { setName(e.target.value); setErrors({}) }} error={errors.name} wrapperClassName="sm:col-span-2" />
        <Select label={t('Industry')} value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder={t('Not set')} options={industries.map((i) => ({ value: i, label: t(i) }))} error={errors.industry} />
        <Select label={t('Timezone')} value={timezone} onChange={(e) => setTimezone(e.target.value)} options={zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))} error={errors.timezone} hint={t('Used for deadlines, digests and carry-forward.')} />
        <Select
          label={t('Currency')}
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          options={CURRENCIES.map((c) => ({ value: c, label: currencyLabel(c) }))}
          error={errors.currency}
          hint={t('Default currency for expense and income entries.')}
        />
      </div>
      <SaveBar dirty={dirty} busy={busy} onSave={save} onReset={reset} />
    </Card>
  )
}

// ---------- Branding ----------

function BrandingTab({ org, onSaved }: { org: Organization; onSaved: (o: Organization) => void }) {
  const { t } = useT()
  const [appName, setAppName] = useState(org.branding.appName)
  const [color, setColor] = useState(org.branding.primaryColor)
  const [hexText, setHexText] = useState(org.branding.primaryColor)
  const [logo, setLogo] = useState<string | undefined>(org.branding.logoDataUrl || undefined)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const valid = HEX.test(color)
  const previewColor = valid ? color : '#4f46e5'
  const lum = luminance(previewColor)
  const contrastWithWhite = 1.05 / (lum + 0.05)
  const dirty = appName !== org.branding.appName || color.toLowerCase() !== org.branding.primaryColor.toLowerCase() || (logo ?? '') !== (org.branding.logoDataUrl ?? '')

  const pick = (c: string) => {
    setColor(c)
    setHexText(c)
    setErrors((e) => ({ ...e, primaryColor: '' }))
  }
  const reset = () => {
    setAppName(org.branding.appName)
    pick(org.branding.primaryColor)
    setLogo(org.branding.logoDataUrl || undefined)
    setErrors({})
  }

  function onFile(file?: File) {
    if (!file) return
    if (!['image/png', 'image/svg+xml', 'image/jpeg'].includes(file.type)) return setErrors((e) => ({ ...e, logo: t('Use a PNG, SVG or JPG image') }))
    if (file.size > MAX_LOGO) return setErrors((e) => ({ ...e, logo: t('Logo is {size}. The limit is 200 KB.', { size: fmtBytes(file.size) }) }))
    const reader = new FileReader()
    reader.onload = () => {
      setLogo(String(reader.result))
      setErrors((e) => ({ ...e, logo: '' }))
    }
    reader.onerror = () => setErrors((e) => ({ ...e, logo: t('Could not read the file') }))
    reader.readAsDataURL(file)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function save() {
    const e: Record<string, string> = {}
    if (!appName.trim()) e.appName = t('App name is required')
    if (!valid) e.primaryColor = t('Use a hex colour like #4f46e5')
    setErrors(e)
    if (Object.keys(e).filter((k) => e[k]).length) return
    setBusy(true)
    try {
      const updated = await orgApi.update({ branding: { appName: appName.trim(), primaryColor: color.toLowerCase(), logoDataUrl: logo ?? '' } })
      onSaved(updated)
    } catch (err) {
      const f = errorFields(err)
      setErrors({ ...f, primaryColor: f['branding.primaryColor'] ?? f.primaryColor ?? '' })
      toast({ kind: 'error', title: t('Could not save branding'), body: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader title={t('White-label branding')} subtitle={t('Applied across the app for everyone in your organisation')} />
        <div className="flex flex-col gap-5 p-5">
          <Input label={t('App name')} required value={appName} maxLength={40} onChange={(e) => { setAppName(e.target.value); setErrors((x) => ({ ...x, appName: '' })) }} error={errors.appName} hint={t('Shown in the sidebar and browser tab.')} />

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg">{t('Primary colour')}</span>
            <div className="flex flex-wrap items-center gap-2">
              {SWATCHES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-label={t('Use {s}', { s: s })}
                  aria-pressed={color.toLowerCase() === s}
                  onClick={() => pick(s)}
                  className={cn('h-8 w-8 rounded-full ring-offset-2 ring-offset-surface transition', color.toLowerCase() === s ? 'ring-2 ring-fg' : 'hover:scale-110')}
                  style={{ background: s }}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <input type="color" value={previewColor} onChange={(e) => pick(e.target.value)} aria-label={t('Pick a custom colour')} className="h-10 w-14 cursor-pointer rounded-lg border border-border bg-surface" />
              <Input
                aria-label={t('Hex colour')}
                value={hexText}
                onChange={(e) => {
                  const v = e.target.value.trim()
                  setHexText(v)
                  const withHash = v.startsWith('#') ? v : `#${v}`
                  setColor(withHash)
                  setErrors((x) => ({ ...x, primaryColor: HEX.test(withHash) ? '' : t('Use a hex colour like #4f46e5') }))
                }}
                error={errors.primaryColor}
                className="w-32 font-mono"
                placeholder="#4f46e5"
              />
            </div>
            {valid && (lum > 0.6 || contrastWithWhite < 3) && (
              <p className="flex gap-2 rounded-lg bg-warning-soft p-2.5 text-xs text-warning" role="status">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                {t('This colour is very light (contrast {ratio}:1 against white). Links and highlights may be hard to read — pick a darker shade for accessibility.', { ratio: contrastWithWhite.toFixed(1) })}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg">{t('Logo')}</span>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-2">
                {logo ? <img src={logo} alt={t('Logo preview')} className="max-h-full max-w-full object-contain" /> : <ImagePlus className="h-6 w-6 text-subtle" aria-hidden />}
              </div>
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
                {logo ? t('Replace logo') : t('Upload logo')}
              </Button>
              {logo && (
                <Button variant="ghost" size="sm" icon={<Trash2 className="h-4 w-4" />} onClick={() => setLogo(undefined)}>
                  {t('Remove')}</Button>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/svg+xml,image/jpeg" className="sr-only" aria-label={t('Upload logo')} onChange={(e) => onFile(e.target.files?.[0])} />
            </div>
            {errors.logo ? <p className="text-xs text-danger" role="alert">{errors.logo}</p> : <p className="text-xs text-subtle">{t('PNG, SVG or JPG up to 200 KB. A square image works best.')}</p>}
          </div>
        </div>
        <SaveBar dirty={dirty} busy={busy} onSave={save} onReset={reset} />
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader title={t('Live preview')} subtitle={t('How the app will look after saving')} />
        <div className="p-5">
          <div className="overflow-hidden rounded-xl border border-border bg-bg">
            <div className="flex items-center gap-2.5 border-b border-border bg-surface px-4 py-3">
              {logo ? (
                <img src={logo} alt="" className="h-8 w-8 rounded-lg object-contain" />
              ) : (
                <span className="flex h-8 w-8 items-center justify-center rounded-lg text-sm font-bold" style={{ background: previewColor, color: textOn(previewColor) }}>
                  {(appName.trim()[0] ?? 'A').toUpperCase()}
                </span>
              )}
              <span className="truncate text-sm font-semibold text-fg">{appName.trim() || t('App name')}</span>
            </div>
            <div className="flex">
              <nav className="flex w-36 shrink-0 flex-col gap-1 border-r border-border bg-surface p-2 text-xs" aria-hidden>
                <span className="flex items-center gap-2 rounded-md px-2 py-1.5 font-medium" style={{ background: `color-mix(in oklab, ${previewColor} 14%, transparent)`, color: previewColor }}>
                  <CheckSquare className="h-3.5 w-3.5" /> {t('Tasks')}
                </span>
                <span className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted">
                  <Bell className="h-3.5 w-3.5" /> {t('Notifications')}
                </span>
              </nav>
              <div className="flex flex-1 flex-col items-start gap-3 p-4">
                <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `color-mix(in oklab, ${previewColor} 14%, transparent)`, color: previewColor }}>
                  {t('3 new')}</span>
                <span className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium shadow-sm" style={{ background: previewColor, color: textOn(previewColor) }}>
                  {t('Create task')}</span>
                <span className="text-xs" style={{ color: previewColor }}>
                  {t('View all tasks →')}</span>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  )
}

// ---------- Whitelist ----------

function WhitelistTab({ org, onSaved }: { org: Organization; onSaved: (o: Organization) => void }) {
  const { t } = useT()
  const [list, setList] = useState<WhitelistEntry[]>(org.whitelist)
  const [name, setName] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<WhitelistEntry>()

  useEffect(() => setList(org.whitelist), [org.whitelist])
  const dirty = JSON.stringify(list) !== JSON.stringify(org.whitelist)

  function add() {
    const e: Record<string, string> = {}
    const id = identifier.trim()
    if (!name.trim()) e.name = t('Name is required')
    if (!/^[a-z0-9][a-z0-9.\-_]{1,99}$/i.test(id)) e.identifier = t('Use an app/package identifier like com.example.app')
    else if (list.some((x) => x.identifier.toLowerCase() === id.toLowerCase())) e.identifier = t('Already on the list')
    setErrors(e)
    if (Object.keys(e).length) return
    setList([...list, { id: uid('wl'), name: name.trim(), identifier: id, enabled: true }])
    setName('')
    setIdentifier('')
  }

  async function save() {
    setBusy(true)
    try {
      onSaved(await orgApi.update({ whitelist: list }))
    } catch (e) {
      toast({ kind: 'error', title: t('Could not save whitelist'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title={t('Application whitelist')} subtitle={t('Source applications allowed to push tasks into your organisation')} />
      <div className="flex flex-col gap-4 p-5">
        <p className="flex gap-2 rounded-lg bg-info-soft p-3 text-xs text-info">
          <Info className="h-4 w-4 shrink-0" aria-hidden />
          {t('Only enabled apps on this list can create tasks through integrations (e.g. from email or chat). The exact whitelist behaviour — such as whether it also limits voice capture sources — is pending stakeholder clarification (TM-063).')}
        </p>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
              <tr>
                <th className="px-4 py-2 font-medium">{t('Application')}</th>
                <th className="px-3 py-2 font-medium">{t('Identifier')}</th>
                <th className="px-3 py-2 font-medium">{t('Enabled')}</th>
                <th className="px-4 py-2 text-right font-medium">
                  <span className="sr-only">{t('Actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted">
                    {t('No applications whitelisted.')}</td>
                </tr>
              )}
              {list.map((w) => (
                <tr key={w.id} className="border-t border-border">
                  <td className="px-4 py-2.5 font-medium text-fg">{w.name}</td>
                  <td className="px-3 py-2.5 font-mono text-xs text-muted">{w.identifier}</td>
                  <td className="px-3 py-2.5">
                    <div className="w-12">
                      <Switch label={<span className="sr-only">{t('Enable {name}', { name: w.name })}</span>} checked={w.enabled} onChange={(v) => setList(list.map((x) => (x.id === w.id ? { ...x, enabled: v } : x)))} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} className="hover:text-danger" onClick={() => setRemoving(w)} aria-label={t('Remove {name}', { name: w.name })}>
                      {t('Remove')}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Input label={t('Application name')} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} placeholder={t('Microsoft Teams')} />
          <Input label={t('Identifier')} value={identifier} onChange={(e) => setIdentifier(e.target.value)} error={errors.identifier} placeholder="com.microsoft.teams" className="font-mono" />
          <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={add} className="sm:mt-7">
            {t('Add')}</Button>
        </div>
      </div>
      <SaveBar dirty={dirty} busy={busy} onSave={save} onReset={() => setList(org.whitelist)} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          setList(list.filter((x) => x.id !== removing?.id))
          setRemoving(undefined)
        }}
        danger
        title={t('Remove {name}?', { name: removing?.name })}
        body={t('Tasks from this app will be rejected once you save. Tasks it already created are not affected.')}
        confirmLabel={t('Remove')}
      />
    </Card>
  )
}

// ---------- Carry-forward ----------

function CarryTab({ org, onSaved }: { org: Organization; onSaved: (o: Organization) => void }) {
  const { t } = useT()
  const [cf, setCf] = useState(org.carryForward)
  const [threshold, setThreshold] = useState(String(org.carryForward.agingThreshold))
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const n = Number(threshold)
  const dirty = cf.enabled !== org.carryForward.enabled || cf.period !== org.carryForward.period || n !== org.carryForward.agingThreshold

  async function save() {
    if (!Number.isInteger(n) || n < 1 || n > 10) return setError(t('Enter a whole number from 1 to 10'))
    setBusy(true)
    try {
      onSaved(await orgApi.update({ carryForward: { ...cf, agingThreshold: n } }))
    } catch (e) {
      setError(errorFields(e)['carryForward.agingThreshold'] ?? undefined)
      toast({ kind: 'error', title: t('Could not save settings'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader title={t('Carry-forward & aging')} subtitle={t('What happens to unfinished tasks at the end of a period')} />
      <div className="flex flex-col gap-5 p-5">
        <Switch label={t('Carry forward unfinished tasks')} description={t('Open tasks roll over into the next period automatically and their carry-forward count increases.')} checked={cf.enabled} onChange={(v) => setCf({ ...cf, enabled: v })} />
        <div className={cn('flex flex-col gap-5', !cf.enabled && 'pointer-events-none opacity-50')} aria-disabled={!cf.enabled}>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-fg">{t('Period')}</span>
            <Segmented
              label={t('Carry-forward period')}
              value={cf.period}
              onChange={(v) => setCf({ ...cf, period: v })}
              options={[
                { value: 'daily', label: t('Daily') },
                { value: 'weekly', label: t('Weekly') },
              ]}
            />
          </div>
          <Input
            label={t('Aging alert threshold')}
            type="number"
            min={1}
            max={10}
            value={threshold}
            onChange={(e) => {
              setThreshold(e.target.value)
              setError(undefined)
            }}
            error={error}
            hint={Number.isFinite(n) && n > 0 ? t('Flag a task as aging on the admin dashboard after it has been carried forward {count, plural, one {# time} other {# times}}.', { count: n }) : t('Flag a task as aging on the admin dashboard after it has been carried forward N times.')}
            wrapperClassName="max-w-60"
          />
        </div>
      </div>
      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={save}
        onReset={() => {
          setCf(org.carryForward)
          setThreshold(String(org.carryForward.agingThreshold))
          setError(undefined)
        }}
      />
    </Card>
  )
}
