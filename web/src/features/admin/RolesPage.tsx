import { useEffect, useMemo, useState } from 'react'
import { Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import type { Permission, RoleDef } from '@/types/models'
import { orgApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton, Textarea } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { errorFields, errorMessage } from './shared'
import { useT, tx } from '@/i18n'

// The built-in roles come from the server in English: listed here so they are extracted and translated (`t(description)` is a no-op for custom text).
export const SYSTEM_ROLE_DESCRIPTIONS = [tx('Full organisation access'), tx('Assigns work and approves extensions'), tx('Works on assigned tasks')]

const GROUPS: { title: string; perms: { key: Permission; label: string; description: string }[] }[] = [
  {
    title: tx('Tasks'),
    perms: [
      { key: 'task.create', label: tx('Create tasks'), description: tx('Create tasks for themselves by form or voice.') },
      { key: 'task.assign', label: tx('Assign tasks'), description: tx('Assign, reassign and escalate tasks to other people; set manual task numbers.') },
      { key: 'task.bulk', label: tx('Bulk upload'), description: tx('Import many tasks at once from Excel or CSV.') },
      { key: 'task.delete_any', label: tx('Delete any task'), description: tx('Delete tasks created by anyone in the organisation.') },
      { key: 'task.view_all', label: tx('View all tasks'), description: tx('See every task in the organisation and the admin dashboard.') },
    ],
  },
  {
    title: tx('Approvals'),
    perms: [{ key: 'extension.approve', label: tx('Approve extensions'), description: tx('Approve or reject deadline extension requests.') }],
  },
  {
    title: tx('People & access'),
    perms: [
      { key: 'employee.manage', label: tx('Manage employees & teams'), description: tx('Invite, edit and deactivate employees; manage teams.') },
      { key: 'role.manage', label: tx('Manage roles'), description: tx('Create and edit roles and their permissions.') },
    ],
  },
  {
    title: tx('Setup'),
    perms: [
      { key: 'category.manage', label: tx('Manage categories'), description: tx('Create categories and control task numbering.') },
      { key: 'org.manage', label: tx('Organisation settings'), description: tx('Edit organisation profile and carry-forward rules.') },
      { key: 'branding.manage', label: tx('Branding & integrations'), description: tx('Change app name, colours, logo and the application whitelist.') },
      { key: 'notification_rules.manage', label: tx('Notification rules'), description: tx('Configure reminders, channels and escalation.') },
    ],
  },
  {
    title: tx('Reports'),
    perms: [
      { key: 'report.view', label: tx('View reports'), description: tx('Open reports and analytics.') },
      { key: 'report.export', label: tx('Export reports'), description: tx('Download reports as PDF or Excel and schedule them.') },
      { key: 'expense.view_all', label: tx('View team accounts'), description: tx('See every member’s expenses and income, and their totals (read-only).') },
    ],
  },
]

const BASE_ROLES = [
  { value: 'admin', label: tx('Admin') },
  { value: 'manager', label: tx('Manager') },
  { value: 'employee', label: tx('Employee') },
]

type Draft = { name: string; description: string; baseRole: RoleDef['baseRole']; permissions: Permission[] }
const NEW_DRAFT: Draft = { name: '', description: '', baseRole: 'employee', permissions: ['task.create'] }
const toDraft = (r: RoleDef): Draft => ({ name: r.name, description: r.description ?? '', baseRole: r.baseRole, permissions: [...r.permissions] })
const isLocked = (r?: RoleDef) => !!r && r.system && r.baseRole === 'admin'

export default function RolesPage() {
  const { t } = useT()
  const { data, error, loading, reload } = useAsync(async () => {
    const [roles, employees] = await Promise.all([orgApi.roles(), orgApi.employees().catch(() => undefined)])
    return { roles, employees }
  }, [])
  const [selected, setSelected] = useState<string | 'new'>()
  const [draft, setDraft] = useState<Draft>(NEW_DRAFT)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const roles = useMemo(() => data?.roles ?? [], [data])
  const role = roles.find((r) => r.id === selected)
  const locked = isLocked(role)
  const memberCount = (id: string) => data?.employees?.filter((e) => e.roleId === id).length

  useEffect(() => {
    if (!selected && roles.length) setSelected(roles[0].id)
  }, [roles, selected])
  useEffect(() => {
    setErrors({})
    if (selected === 'new') setDraft(NEW_DRAFT)
    else if (role) setDraft(toDraft(role))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, role?.id])

  const dirty =
    selected === 'new' ||
    (!!role &&
      (role.name !== draft.name ||
        (role.description ?? '') !== draft.description ||
        role.baseRole !== draft.baseRole ||
        role.permissions.length !== draft.permissions.length ||
        draft.permissions.some((p) => !role.permissions.includes(p))))

  const toggle = (p: Permission) => setDraft((d) => ({ ...d, permissions: d.permissions.includes(p) ? d.permissions.filter((x) => x !== p) : [...d.permissions, p] }))
  const toggleGroup = (perms: Permission[], on: boolean) => setDraft((d) => ({ ...d, permissions: on ? Array.from(new Set([...d.permissions, ...perms])) : d.permissions.filter((p) => !perms.includes(p)) }))

  async function save() {
    const e: Record<string, string> = {}
    if (!draft.name.trim()) e.name = t('Name is required')
    if (!draft.permissions.length) e.permissions = t('Grant at least one permission')
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || undefined, baseRole: draft.baseRole, permissions: draft.permissions }
      let saved: RoleDef
      if (selected === 'new') saved = await orgApi.createRole(body)
      else saved = await orgApi.updateRole(role!.id, body)
      toast({ kind: 'success', title: selected === 'new' ? t('Role created') : t('Role updated'), body: selected === 'new' ? undefined : t('Changes apply immediately to everyone with this role.') })
      await reload()
      setSelected(saved.id)
      // If the current user holds this role, refresh their permissions.
      if (useAuthStore.getState().user?.roleId === saved.id) void useAuthStore.getState().refresh()
    } catch (err) {
      setErrors(errorFields(err))
      toast({ kind: 'error', title: t('Could not save role'), body: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!role) return
    setSaving(true)
    try {
      await orgApi.deleteRole(role.id)
      toast({ kind: 'success', title: t('Role "{name}" deleted', { name: role.name }) })
      setConfirmDelete(false)
      setSelected(undefined)
      await reload()
    } catch (err) {
      setConfirmDelete(false)
      toast({ kind: 'error', title: t('Could not delete role'), body: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={t('Roles & permissions')}
        subtitle={t('Control what each role can see and do')}
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setSelected('new')}>
            {t('New role')}</Button>
        }
      />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-80" />
          <Skeleton className="h-80 lg:col-span-2" />
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader title={t('Roles')} subtitle={t('{count, plural, one {# role} other {# roles}}', { count: roles.length })} />
            <ul className="p-2" role="listbox" aria-label={t('Roles')}>
              {roles.map((r) => {
                const n = memberCount(r.id)
                return (
                  <li key={r.id}>
                    <button
                      role="option"
                      aria-selected={selected === r.id}
                      onClick={() => setSelected(r.id)}
                      className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', selected === r.id ? 'bg-brand-soft' : 'hover:bg-surface-2')}
                    >
                      <ShieldCheck className={cn('h-4 w-4 shrink-0', selected === r.id ? 'text-brand-strong' : 'text-subtle')} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-fg">{r.system ? t(r.name) : r.name}</span>
                          {r.system && <Badge>{t('System')}</Badge>}
                        </span>
                        <span className="block truncate text-xs text-subtle">{r.description ? t(r.description) : t('{count, plural, one {# permission} other {# permissions}}', { count: r.permissions.length })}</span>
                      </span>
                      {n !== undefined && (
                        <span className="text-xs text-muted tabular-nums" title={t('Members')}>
                          {t('{count, plural, one {# member} other {# members}}', { count: n })}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
              {selected === 'new' && (
                <li>
                  <div className="flex items-center gap-3 rounded-lg bg-brand-soft px-3 py-2.5">
                    <Plus className="h-4 w-4 text-brand-strong" aria-hidden />
                    <span className="text-sm font-medium text-fg">{draft.name || t('New role')}</span>
                  </div>
                </li>
              )}
            </ul>
          </Card>

          <Card className="lg:col-span-2">
            {!selected || (selected !== 'new' && !role) ? (
              <EmptyState title={t('Select a role')} />
            ) : (
              <>
                <CardHeader
                  title={selected === 'new' ? t('New custom role') : role!.system ? t(role!.name) : role!.name}
                  subtitle={locked ? t('The System Administrator role always has every permission and cannot be changed.') : t('Changes apply immediately to everyone with this role.')}
                  action={locked ? <Badge tone="neutral"><Lock className="h-3 w-3" /> {t('Read-only')}</Badge> : undefined}
                />
                <div className="flex flex-col gap-5 p-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label={t('Role name')} required value={draft.name} disabled={locked} onChange={(e) => setDraft({ ...draft, name: e.target.value })} error={errors.name} />
                    <Select
                      label={t('Base role')}
                      value={draft.baseRole}
                      disabled={locked}
                      onChange={(e) => setDraft({ ...draft, baseRole: e.target.value as Draft['baseRole'] })}
                      options={BASE_ROLES.map((b) => ({ ...b, label: t(b.label) }))}
                      hint={t('Decides the default home screen and who can be picked as a manager.')}
                    />
                    <Textarea label={t('Description')} value={role?.system && draft.description === (role.description ?? '') ? t(draft.description) : draft.description} disabled={locked} onChange={(e) => setDraft({ ...draft, description: e.target.value })} wrapperClassName="sm:col-span-2" className="min-h-16" />
                  </div>

                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-fg">{t('Permissions')}</h3>
                      <span className="text-xs text-subtle">{t('{count} granted', { count: draft.permissions.length })}</span>
                    </div>
                    {errors.permissions && (
                      <p className="text-xs text-danger" role="alert">
                        {errors.permissions}
                      </p>
                    )}
                    {GROUPS.map((g) => {
                      const keys = g.perms.map((p) => p.key)
                      const all = keys.every((k) => draft.permissions.includes(k))
                      return (
                        <fieldset key={g.title} className="rounded-lg border border-border">
                          <legend className="sr-only">{t(g.title)}</legend>
                          <div className="flex items-center justify-between border-b border-border bg-surface-2 px-4 py-2">
                            <span className="text-xs font-semibold tracking-wide text-muted uppercase">{t(g.title)}</span>
                            {!locked && (
                              <button type="button" className="text-xs text-brand-strong hover:underline" onClick={() => toggleGroup(keys, !all)}>
                                {all ? t('Clear all') : t('Select all')}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-col gap-3 p-4">
                            {g.perms.map((p) => (
                              <Checkbox key={p.key} label={t(p.label)} description={t(p.description)} checked={draft.permissions.includes(p.key)} disabled={locked} onChange={() => toggle(p.key)} />
                            ))}
                          </div>
                        </fieldset>
                      )
                    })}
                  </div>

                  {!locked && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                      <p className="text-xs text-subtle">{t('Changes apply immediately to everyone with this role.')}</p>
                      <div className="flex gap-2">
                        {role && !role.system && (
                          <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)} className="hover:text-danger">
                            {t('Delete')}</Button>
                        )}
                        {dirty && selected !== 'new' && (
                          <Button variant="secondary" onClick={() => role && setDraft(toDraft(role))}>
                            {t('Reset')}</Button>
                        )}
                        {selected === 'new' && (
                          <Button variant="secondary" onClick={() => setSelected(roles[0]?.id)}>
                            {t('Cancel')}</Button>
                        )}
                        <Button loading={saving} disabled={!dirty} onClick={save}>
                          {selected === 'new' ? t('Create role') : t('Save changes')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={saving}
        danger
        title={t('Delete role "{name}"?', { name: role?.name })}
        body={
          role && memberCount(role.id) ? (
            t('{count, plural, one {# person still has this role. Move them to another role on the Employees page first — the deletion will be refused otherwise.} other {# people still have this role. Move them to another role on the Employees page first — the deletion will be refused otherwise.}}', { count: memberCount(role.id) })
          ) : (
            t('This custom role will be removed permanently.')
          )
        }
        confirmLabel={t('Delete role')}
      />
    </div>
  )
}
