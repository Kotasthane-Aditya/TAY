import { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Link } from 'react-router'
import { ClipboardCheck, Pencil, Search, UserCheck, UserPlus, UserX } from 'lucide-react'
import type { Designation, RoleDef, User } from '@/types/models'
import { hierarchyApi, orgApi } from '@/api/services'
import { DesignationPicker } from '@/components/hierarchy/DesignationPicker'
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { useAsync } from '@/hooks/useAsync'
import { cn, fmtPattern } from '@/lib/format'
import { useAuthStore } from '@/store/authStore'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import { EMAIL_RE, errorFields, errorMessage } from './shared'
import { useT } from '@/i18n'
import { contactOf } from '@/lib/loginIdentifier'

interface FormState {
  name: string
  email: string
  phone: string
  roleId: string
  departmentId: string
  managerId: string
  designationId?: string
  dateOfBirth: string
  joinedOn: string
}
const EMPTY: FormState = { name: '', email: '', phone: '', roleId: '', departmentId: '', managerId: '', dateOfBirth: '', joinedOn: '' }
const todayYmd = () => format(new Date(), 'yyyy-MM-dd')

type RowStatus = 'active' | 'inactive' | 'pending' | 'rejected'
/** Join-link members awaiting approval (or rejected) are shown separately from active/deactivated people. */
function statusOf(u: User): RowStatus {
  if (u.membershipStatus === 'pending') return 'pending'
  if (u.membershipStatus === 'rejected') return 'rejected'
  return u.active ? 'active' : 'inactive'
}
const STATUS_ORDER: Record<RowStatus, number> = { pending: 0, active: 1, inactive: 2, rejected: 3 }

export default function EmployeesPage() {
  const { t } = useT()
  const me = useAuthStore((s) => s.user)
  const { categories, load } = useLookupStore()
  const { data, error, loading, reload } = useAsync(() => Promise.all([orgApi.employees(), orgApi.roles(), hierarchyApi.list().catch(() => [] as Designation[])]), [])
  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive' | 'pending'>('')
  const [editing, setEditing] = useState<User | 'new'>()
  const [toggling, setToggling] = useState<User>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void load()
  }, [load])

  const employees = useMemo(() => data?.[0] ?? [], [data])
  const roles = useMemo(() => data?.[1] ?? [], [data])
  const designations = useMemo(() => data?.[2] ?? [], [data])
  const pendingCount = employees.filter((u) => u.membershipStatus === 'pending').length
  const departments = categories.filter((c) => c.type === 'department')
  const roleName = (u: User) => {
    const r = roles.find((x) => x.id === u.roleId)
    return r ? (r.system ? t(r.name) : r.name) : u.role
  }
  const byId = (id?: string) => employees.find((e) => e.id === id)

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return employees
      .filter((u) => !s || u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s))
      .filter((u) => !roleFilter || u.roleId === roleFilter)
      .filter((u) => !statusFilter || statusOf(u) === statusFilter)
      .sort((a, b) => STATUS_ORDER[statusOf(a)] - STATUS_ORDER[statusOf(b)] || a.name.localeCompare(b.name))
  }, [employees, q, roleFilter, statusFilter])

  async function toggleActive() {
    if (!toggling) return
    setBusy(true)
    try {
      await orgApi.updateEmployee(toggling.id, { active: !toggling.active })
      toast({ kind: 'success', title: toggling.active ? t('{name} deactivated', { name: toggling.name }) : t('{name} reactivated', { name: toggling.name }) })
      setToggling(undefined)
      void reload()
      void load(true)
    } catch (e) {
      toast({ kind: 'error', title: t('Could not update employee'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={t('Employees')}
        subtitle={t('Invite people, set their post, role, department and manager')}
        actions={
          <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setEditing('new')} disabled={!roles.length}>
            {t('Add employee')}</Button>
        }
      />
      {pendingCount > 0 && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning">
          <span>
            {t('{count, plural, one {# person joined with your link and is waiting for approval.} other {# people joined with your link and are waiting for approval.}}', { count: pendingCount })}
          </span>
          <Link to="/admin/hierarchy?tab=requests" className="font-medium underline">
            {t('Review join requests')}</Link>
        </div>
      )}
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input aria-label={t('Search employees')} placeholder={t('Search name or email')} value={q} onChange={(e) => setQ(e.target.value)} leading={<Search className="h-4 w-4" />} />
          <Select aria-label={t('Role')} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} placeholder={t('All roles')} options={roles.map((r) => ({ value: r.id, label: r.system ? t(r.name) : r.name }))} />
          <Select
            aria-label={t('Status')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            placeholder={t('All statuses')}
            options={[
              { value: 'active', label: t('Active') },
              { value: 'pending', label: t('Pending approval') },
              { value: 'inactive', label: t('Deactivated') },
            ]}
          />
        </div>
      </Card>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Card className="p-4">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="mb-2 h-12" />
          ))}
        </Card>
      ) : list.length === 0 ? (
        <Card>
          <EmptyState title={t('No employees match')} body={t('Try a different search or filter.')} />
        </Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-sm">
              <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t('Employee')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Post')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Role')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Department')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Manager')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Joined')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('Status')}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => {
                  const dept = categories.find((c) => c.id === u.departmentId)
                  const status = statusOf(u)
                  const pending = status === 'pending'
                  return (
                    <tr key={u.id} className={cn('border-t border-border', (status === 'inactive' || status === 'rejected') && 'opacity-70', pending && 'bg-warning-soft/40')}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={u.name} color={u.avatarColor} size={34} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-fg">
                              {u.name} {u.id === me?.id && <span className="text-xs font-normal text-subtle">{t('(you)')}</span>}
                            </p>
                            <p className="truncate text-xs text-subtle">{contactOf(u)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-muted">
                        {u.designationName ? (
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span className="text-fg">{u.designationName}</span>
                            {designations.find((d) => d.id === u.designationId)?.status === 'pending_review' && <Badge tone="warning">{t('New')}</Badge>}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {pending ? <span className="text-xs text-subtle">{t('Set on approval')}</span> : <Badge tone={u.role === 'admin' ? 'brand' : u.role === 'manager' ? 'info' : 'neutral'}>{roleName(u)}</Badge>}
                      </td>
                      <td className="px-3 py-2.5 text-muted">{dept ? <Badge dot={dept.color}>{dept.name}</Badge> : '—'}</td>
                      <td className="px-3 py-2.5 text-muted">{byId(u.managerId)?.name ?? '—'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted">{u.joinedOn ? fmtPattern(parseISO(u.joinedOn), 'd MMM yyyy', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                      <td className="px-3 py-2.5">
                        {
                          {
                            active: <Badge tone="success">{t('Active')}</Badge>,
                            pending: <Badge tone="warning">{t('Pending approval')}</Badge>,
                            inactive: <Badge tone="danger">{t('Deactivated')}</Badge>,
                            rejected: <Badge>{t('Request declined')}</Badge>,
                          }[status]
                        }
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1">
                          {pending ? (
                            <Link to="/admin/hierarchy?tab=requests">
                              <Button size="sm" variant="secondary" icon={<ClipboardCheck className="h-4 w-4" />} aria-label={t('Review join request from {name}', { name: u.name })}>
                                {t('Review request')}</Button>
                            </Link>
                          ) : status === 'rejected' ? null : (
                            <>
                              <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(u)} aria-label={t('Edit {name}', { name: u.name })}>
                                {t('Edit')}</Button>
                              {u.id !== me?.id && (
                                <Button size="sm" variant="ghost" icon={u.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />} onClick={() => setToggling(u)}>
                                  {u.active ? t('Deactivate') : t('Reactivate')}
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <EmployeeModal
        target={editing}
        roles={roles}
        designations={designations}
        departments={departments.map((d) => ({ value: d.id, label: d.name }))}
        managers={employees.filter((e) => e.active && (e.role === 'admin' || e.role === 'manager') && (editing === 'new' || e.id !== editing?.id)).map((e) => ({ value: e.id, label: e.name }))}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined)
          void reload()
          void load(true)
        }}
      />
      <ConfirmDialog
        open={!!toggling}
        onClose={() => setToggling(undefined)}
        onConfirm={toggleActive}
        loading={busy}
        danger={toggling?.active}
        title={toggling?.active ? t('Deactivate {name}?', { name: toggling?.name }) : t('Reactivate {name}?', { name: toggling?.name })}
        confirmLabel={toggling?.active ? t('Deactivate') : t('Reactivate')}
        body={
          toggling?.active ? (
            t('Deactivated users can\'t sign in and can\'t receive new assignments. Their existing tasks and history are kept — reassign open tasks from the Task manager.')
          ) : (
            t('They will be able to sign in again and receive new assignments.')
          )
        }
      />
    </div>
  )
}

function EmployeeModal({
  target,
  roles,
  designations,
  departments,
  managers,
  onClose,
  onSaved,
}: {
  target?: User | 'new'
  roles: RoleDef[]
  designations: Designation[]
  departments: { value: string; label: string }[]
  managers: { value: string; label: string }[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useT()
  const isNew = target === 'new'
  const [f, setF] = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [roleTouched, setRoleTouched] = useState(false)

  useEffect(() => {
    if (!target) return
    setErrors({})
    setRoleTouched(false)
    if (target === 'new') setF({ ...EMPTY, roleId: roles.find((r) => r.baseRole === 'employee' && r.system)?.id ?? '' })
    else setF({ name: target.name, email: target.email, phone: target.phone ?? '', roleId: target.roleId ?? '', departmentId: target.departmentId ?? '', managerId: target.managerId ?? '', designationId: target.designationId, dateOfBirth: target.dateOfBirth ?? '', joinedOn: target.joinedOn ?? '' })
  }, [target, roles])

  const upd = (k: keyof FormState, v: string) => {
    setF((s) => ({ ...s, [k]: v }))
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  /** New employees get the post's mapped access role unless a role was picked by hand. */
  const choosePost = (id?: string) => {
    setF((s) => {
      const mapped = designations.find((d) => d.id === id)?.accessRoleId
      return { ...s, designationId: id, roleId: isNew && mapped && !roleTouched ? mapped : s.roleId }
    })
    setErrors((e) => ({ ...e, designationId: '' }))
  }

  async function save() {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = t('Name is required')
    if (isNew && !EMAIL_RE.test(f.email.trim())) e.email = t('Enter a valid email')
    if (!f.roleId) e.roleId = t('Pick a role')
    if (f.dateOfBirth && f.dateOfBirth > todayYmd()) e.dateOfBirth = t('Date of birth can’t be in the future')
    if (f.joinedOn && f.joinedOn > todayYmd()) e.joinedOn = t('Joining date can’t be in the future')
    else if (f.joinedOn && f.dateOfBirth && f.joinedOn <= f.dateOfBirth) e.joinedOn = t('Joining date must be after the date of birth')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      if (isNew) {
        await orgApi.inviteEmployee({ name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim() || undefined, roleId: f.roleId, designationId: f.designationId, departmentId: f.departmentId || undefined, managerId: f.managerId || undefined, dateOfBirth: f.dateOfBirth || undefined, joinedOn: f.joinedOn || undefined })
        toast({ kind: 'success', title: t('Invitation sent'), body: t('{name} will receive an email to set up their account.', { name: f.name.trim() }) })
      } else if (target) {
        await orgApi.updateEmployee(target.id, { name: f.name.trim(), phone: f.phone.trim() || undefined, roleId: f.roleId, designationId: f.designationId ?? null, departmentId: f.departmentId || null, managerId: f.managerId || null, dateOfBirth: f.dateOfBirth || null, joinedOn: f.joinedOn || null })
        toast({ kind: 'success', title: t('Employee updated') })
      }
      onSaved()
    } catch (err) {
      setErrors(errorFields(err))
      toast({ kind: 'error', title: isNew ? t('Could not send invitation') : t('Could not save changes'), body: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  const selectedRole = roles.find((r) => r.id === f.roleId)

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={isNew ? t('Add employee') : t('Edit employee')}
      description={isNew ? t('They will get an email invitation to join your organisation.') : typeof target === 'object' ? target.email : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button loading={busy} onClick={save}>
            {isNew ? t('Send invitation') : t('Save changes')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('Full name')} required value={f.name} onChange={(e) => upd('name', e.target.value)} error={errors.name} wrapperClassName="sm:col-span-2" autoComplete="off" />
        {isNew && <Input label={t('Work email')} type="email" required value={f.email} onChange={(e) => upd('email', e.target.value)} error={errors.email} autoComplete="off" />}
        <Input label={t('Phone')} type="tel" value={f.phone} onChange={(e) => upd('phone', e.target.value)} error={errors.phone} wrapperClassName={isNew ? undefined : 'sm:col-span-2'} autoComplete="off" />
        {designations.length > 0 && (
          <DesignationPicker
            className="sm:col-span-2"
            label={t('Post')}
            posts={designations}
            value={f.designationId}
            onChange={choosePost}
            noneLabel={t('No post')}
            error={errors.designationId}
            listClassName="max-h-48"
            hint={isNew ? t('Picking a post pre-selects its mapped access role.') : undefined}
          />
        )}
        <Select
          label={t('Role')}
          required
          value={f.roleId}
          onChange={(e) => {
            upd('roleId', e.target.value)
            setRoleTouched(true)
          }}
          error={errors.roleId}
          placeholder={t('Select a role')}
          options={roles.map((r) => ({ value: r.id, label: r.system ? t(r.name) : r.name }))}
          hint={selectedRole?.description ? t(selectedRole.description) : undefined}
          wrapperClassName="sm:col-span-2"
        />
        <Select label={t('Department')} value={f.departmentId} onChange={(e) => upd('departmentId', e.target.value)} error={errors.departmentId} placeholder={t('None')} options={departments} />
        <Select label={t('Manager')} value={f.managerId} onChange={(e) => upd('managerId', e.target.value)} error={errors.managerId} placeholder={t('None')} options={managers} />
        <Input label={t('Date of birth')} type="date" max={todayYmd()} value={f.dateOfBirth} onChange={(e) => upd('dateOfBirth', e.target.value)} error={errors.dateOfBirth} hint={t('Optional. Colleagues only see the day and month.')} />
        <Input label={t('Date of joining')} type="date" max={todayYmd()} value={f.joinedOn} onChange={(e) => upd('joinedOn', e.target.value)} error={errors.joinedOn} hint={t('Used for work anniversaries.')} />
      </div>
    </Modal>
  )
}
