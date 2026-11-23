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

const GROUPS: { title: string; perms: { key: Permission; label: string; description: string }[] }[] = [
  {
    title: 'Tasks',
    perms: [
      { key: 'task.create', label: 'Create tasks', description: 'Create tasks for themselves by form or voice.' },
      { key: 'task.assign', label: 'Assign tasks', description: 'Assign, reassign and escalate tasks to other people; set manual task numbers.' },
      { key: 'task.bulk', label: 'Bulk upload', description: 'Import many tasks at once from Excel or CSV.' },
      { key: 'task.delete_any', label: 'Delete any task', description: 'Delete tasks created by anyone in the organisation.' },
      { key: 'task.view_all', label: 'View all tasks', description: 'See every task in the organisation and the admin dashboard.' },
    ],
  },
  {
    title: 'Approvals',
    perms: [{ key: 'extension.approve', label: 'Approve extensions', description: 'Approve or reject deadline extension requests.' }],
  },
  {
    title: 'People & access',
    perms: [
      { key: 'employee.manage', label: 'Manage employees & teams', description: 'Invite, edit and deactivate employees; manage teams.' },
      { key: 'role.manage', label: 'Manage roles', description: 'Create and edit roles and their permissions.' },
    ],
  },
  {
    title: 'Setup',
    perms: [
      { key: 'category.manage', label: 'Manage categories', description: 'Create categories and control task numbering.' },
      { key: 'org.manage', label: 'Organisation settings', description: 'Edit organisation profile and carry-forward rules.' },
      { key: 'branding.manage', label: 'Branding & integrations', description: 'Change app name, colours, logo and the application whitelist.' },
      { key: 'notification_rules.manage', label: 'Notification rules', description: 'Configure reminders, channels and escalation.' },
    ],
  },
  {
    title: 'Reports',
    perms: [
      { key: 'report.view', label: 'View reports', description: 'Open reports and analytics.' },
      { key: 'report.export', label: 'Export reports', description: 'Download reports as PDF or Excel and schedule them.' },
      { key: 'expense.view_all', label: 'View team accounts', description: 'See every member’s expenses and income, and their totals (read-only).' },
    ],
  },
]

const BASE_ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'manager', label: 'Manager' },
  { value: 'employee', label: 'Employee' },
]

type Draft = { name: string; description: string; baseRole: RoleDef['baseRole']; permissions: Permission[] }
const NEW_DRAFT: Draft = { name: '', description: '', baseRole: 'employee', permissions: ['task.create'] }
const toDraft = (r: RoleDef): Draft => ({ name: r.name, description: r.description ?? '', baseRole: r.baseRole, permissions: [...r.permissions] })
const isLocked = (r?: RoleDef) => !!r && r.system && r.baseRole === 'admin'

export default function RolesPage() {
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
    if (!draft.name.trim()) e.name = 'Name is required'
    if (!draft.permissions.length) e.permissions = 'Grant at least one permission'
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || undefined, baseRole: draft.baseRole, permissions: draft.permissions }
      let saved: RoleDef
      if (selected === 'new') saved = await orgApi.createRole(body)
      else saved = await orgApi.updateRole(role!.id, body)
      toast({ kind: 'success', title: selected === 'new' ? 'Role created' : 'Role updated', body: selected === 'new' ? undefined : 'Changes apply immediately to everyone with this role.' })
      await reload()
      setSelected(saved.id)
      // If the current user holds this role, refresh their permissions.
      if (useAuthStore.getState().user?.roleId === saved.id) void useAuthStore.getState().refresh()
    } catch (err) {
      setErrors(errorFields(err))
      toast({ kind: 'error', title: 'Could not save role', body: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!role) return
    setSaving(true)
    try {
      await orgApi.deleteRole(role.id)
      toast({ kind: 'success', title: `Role "${role.name}" deleted` })
      setConfirmDelete(false)
      setSelected(undefined)
      await reload()
    } catch (err) {
      setConfirmDelete(false)
      toast({ kind: 'error', title: 'Could not delete role', body: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Roles & permissions"
        subtitle="Control what each role can see and do"
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setSelected('new')}>
            New role
          </Button>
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
            <CardHeader title="Roles" subtitle={`${roles.length} roles`} />
            <ul className="p-2" role="listbox" aria-label="Roles">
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
                          <span className="truncate text-sm font-medium text-fg">{r.name}</span>
                          {r.system && <Badge>System</Badge>}
                        </span>
                        <span className="block truncate text-xs text-subtle">{r.description ?? `${r.permissions.length} permissions`}</span>
                      </span>
                      {n !== undefined && (
                        <span className="text-xs text-muted tabular-nums" title="Members">
                          {n} {n === 1 ? 'member' : 'members'}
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
                    <span className="text-sm font-medium text-fg">{draft.name || 'New role'}</span>
                  </div>
                </li>
              )}
            </ul>
          </Card>

          <Card className="lg:col-span-2">
            {!selected || (selected !== 'new' && !role) ? (
              <EmptyState title="Select a role" />
            ) : (
              <>
                <CardHeader
                  title={selected === 'new' ? 'New custom role' : role!.name}
                  subtitle={locked ? 'The System Administrator role always has every permission and cannot be changed.' : 'Changes apply immediately to everyone with this role.'}
                  action={locked ? <Badge tone="neutral"><Lock className="h-3 w-3" /> Read-only</Badge> : undefined}
                />
                <div className="flex flex-col gap-5 p-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label="Role name" required value={draft.name} disabled={locked} onChange={(e) => setDraft({ ...draft, name: e.target.value })} error={errors.name} />
                    <Select
                      label="Base role"
                      value={draft.baseRole}
                      disabled={locked}
                      onChange={(e) => setDraft({ ...draft, baseRole: e.target.value as Draft['baseRole'] })}
                      options={BASE_ROLES}
                      hint="Decides the default home screen and who can be picked as a manager."
                    />
                    <Textarea label="Description" value={draft.description} disabled={locked} onChange={(e) => setDraft({ ...draft, description: e.target.value })} wrapperClassName="sm:col-span-2" className="min-h-16" />
                  </div>

                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-fg">Permissions</h3>
                      <span className="text-xs text-subtle">{draft.permissions.length} granted</span>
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
                          <legend className="sr-only">{g.title}</legend>
                          <div className="flex items-center justify-between border-b border-border bg-surface-2 px-4 py-2">
                            <span className="text-xs font-semibold tracking-wide text-muted uppercase">{g.title}</span>
                            {!locked && (
                              <button type="button" className="text-xs text-brand-strong hover:underline" onClick={() => toggleGroup(keys, !all)}>
                                {all ? 'Clear all' : 'Select all'}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-col gap-3 p-4">
                            {g.perms.map((p) => (
                              <Checkbox key={p.key} label={p.label} description={p.description} checked={draft.permissions.includes(p.key)} disabled={locked} onChange={() => toggle(p.key)} />
                            ))}
                          </div>
                        </fieldset>
                      )
                    })}
                  </div>

                  {!locked && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                      <p className="text-xs text-subtle">Changes apply immediately to everyone with this role.</p>
                      <div className="flex gap-2">
                        {role && !role.system && (
                          <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)} className="hover:text-danger">
                            Delete
                          </Button>
                        )}
                        {dirty && selected !== 'new' && (
                          <Button variant="secondary" onClick={() => role && setDraft(toDraft(role))}>
                            Reset
                          </Button>
                        )}
                        {selected === 'new' && (
                          <Button variant="secondary" onClick={() => setSelected(roles[0]?.id)}>
                            Cancel
                          </Button>
                        )}
                        <Button loading={saving} disabled={!dirty} onClick={save}>
                          {selected === 'new' ? 'Create role' : 'Save changes'}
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
        title={`Delete role "${role?.name}"?`}
        body={
          role && memberCount(role.id) ? (
            <>
              {memberCount(role.id)} people still have this role. Move them to another role on the Employees page first — the deletion will be refused otherwise.
            </>
          ) : (
            'This custom role will be removed permanently.'
          )
        }
        confirmLabel="Delete role"
      />
    </div>
  )
}
