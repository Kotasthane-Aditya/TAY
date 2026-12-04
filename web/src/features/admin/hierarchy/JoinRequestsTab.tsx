import { useEffect, useState } from 'react'
import { Check, Inbox, Mail, Phone, UserX } from 'lucide-react'
import type { Designation, OrgInvite, Permission, RoleDef } from '@/types/models'
import type { JoinRequestItem } from '@/api/contracts'
import { hierarchyApi } from '@/api/services'
import { Avatar, Badge, Button, Card, EmptyState, Select, Textarea } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { DesignationPicker } from '@/components/hierarchy/DesignationPicker'
import { fmtDate, fmtRelative } from '@/lib/format'
import { ancestorNames, pathLabel } from '@/lib/hierarchy'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { PeoplePicker } from '../components/PeoplePicker'
import { errorFields, errorMessage } from '../shared'
import { useT } from '@/i18n'

const ADMIN_LIKE: Permission[] = ['employee.manage', 'role.manage', 'org.manage']

interface Props {
  requests: JoinRequestItem[]
  designations: Designation[]
  roles: RoleDef[]
  invite?: OrgInvite
  onChanged: () => void
  onOpenLink: () => void
}

/** Refresh everything that shows people after a decision (pickers, badges). */
function afterDecision(onChanged: () => void) {
  onChanged()
  void useLookupStore.getState().load(true)
  useTaskStore.getState().bump()
}

export function JoinRequestsTab({ requests, designations, roles, invite, onChanged, onOpenLink }: Props) {
  const { t } = useT()
  const { categories, load } = useLookupStore()
  const [approving, setApproving] = useState<JoinRequestItem>()
  const [rejecting, setRejecting] = useState<JoinRequestItem>()

  useEffect(() => {
    void load()
  }, [load])

  const deptName = (id?: string) => categories.find((c) => c.id === id)?.name

  if (requests.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<Inbox className="h-6 w-6" />}
          title={t('No pending requests')}
          body={t('When someone joins with your company link, their request appears here for you to approve.')}
          action={
            <Button variant="secondary" onClick={onOpenLink}>
              {t('Share the join link')}</Button>
          }
        />
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted" aria-live="polite">
        {t('{count, plural, one {# person is waiting to join. They can’t sign in until you approve them.} other {# people are waiting to join. They can’t sign in until you approve them.}}', { count: requests.length })}
      </p>
      <Card className="overflow-hidden">
        <ul aria-label={t('Pending join requests')} className="divide-y divide-border">
          {requests.map((r) => {
            const path = ancestorNames(designations, r.designationId)
            return (
              <li key={r.userId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Avatar name={r.name} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-fg">{r.name}</p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-subtle">
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Mail className="h-3 w-3 shrink-0" aria-hidden />
                        <span className="truncate">{r.email}</span>
                      </span>
                      {r.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" aria-hidden />
                          {r.phone}
                        </span>
                      )}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted">{t('Post:')}</span>
                      <Badge tone={r.designationPending ? 'warning' : 'brand'}>{r.designationName ?? t('Not chosen')}</Badge>
                      {r.designationPending && <Badge tone="warning">{t('New post · pending review')}</Badge>}
                      {deptName(r.departmentId) && <Badge>{deptName(r.departmentId)}</Badge>}
                    </div>
                    {path.length > 0 && <p className="mt-1 text-xs text-subtle">{t('Reports to {path}', { path: pathLabel(path) })}</p>}
                    <p className="mt-1 text-xs text-subtle" title={fmtDate(r.requestedAt, true)}>
                      {t('Requested {when}', { when: fmtRelative(r.requestedAt) })}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 sm:shrink-0">
                  <Button className="flex-1 sm:flex-none" variant="success" size="sm" icon={<Check className="h-4 w-4" aria-hidden />} onClick={() => setApproving(r)} aria-label={t('Approve {name}', { name: r.name })}>
                    {t('Approve')}</Button>
                  <Button className="flex-1 sm:flex-none" variant="ghost" size="sm" icon={<UserX className="h-4 w-4" aria-hidden />} onClick={() => setRejecting(r)} aria-label={t('Reject {name}', { name: r.name })}>
                    {t('Reject')}</Button>
                </div>
              </li>
            )
          })}
        </ul>
      </Card>

      {approving && (
        <ApproveModal
          request={approving}
          designations={designations}
          roles={roles}
          invite={invite}
          departments={categories.filter((c) => c.type === 'department' && c.active).map((c) => ({ value: c.id, label: c.name }))}
          onClose={() => setApproving(undefined)}
          onDone={() => {
            setApproving(undefined)
            afterDecision(onChanged)
          }}
        />
      )}
      {rejecting && (
        <RejectModal
          request={rejecting}
          onClose={() => setRejecting(undefined)}
          onDone={() => {
            setRejecting(undefined)
            afterDecision(onChanged)
          }}
        />
      )}
    </div>
  )
}

function ApproveModal({
  request,
  designations,
  roles,
  invite,
  departments,
  onClose,
  onDone,
}: {
  request: JoinRequestItem
  designations: Designation[]
  roles: RoleDef[]
  invite?: OrgInvite
  departments: { value: string; label: string }[]
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useT()
  const roleFor = (postId?: string) => designations.find((d) => d.id === postId)?.accessRoleId ?? invite?.defaultAccessRoleId ?? ''
  // Mounted only while open: state starts from the request (role prefilled from the post mapping, else the link default).
  const [designationId, setDesignationId] = useState<string | undefined>(request.designationId)
  const [accessRoleId, setAccessRoleId] = useState(() => roleFor(request.designationId))
  const [roleTouched, setRoleTouched] = useState(false)
  const [managerId, setManagerId] = useState<string[]>([])
  const [departmentId, setDepartmentId] = useState(request.departmentId ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const post = designations.find((d) => d.id === designationId)
  const role = roles.find((r) => r.id === accessRoleId)
  const adminRole = !!role && role.permissions.some((p) => ADMIN_LIKE.includes(p))

  const choosePost = (id?: string) => {
    setDesignationId(id)
    setErrors((e) => ({ ...e, designationId: '' }))
    if (!roleTouched) setAccessRoleId(roleFor(id))
  }

  async function approve() {
    if (!accessRoleId) return setErrors({ accessRoleId: t('Pick an access role') })
    setBusy(true)
    try {
      await hierarchyApi.decide(request.userId, { decision: 'approve', accessRoleId, designationId, managerId: managerId[0], departmentId: departmentId || undefined })
      toast({ kind: 'success', title: t('{name} approved', { name: request.name }), body: post ? t('They can now sign in as {post}.', { post: post.name }) : t('They can now sign in.') })
      onDone()
    } catch (e) {
      setErrors(errorFields(e))
      toast({ kind: 'error', title: t('Could not approve request'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('Approve {name}', { name: request.name })}
      description={request.email}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button variant="success" loading={busy} onClick={approve} icon={<Check className="h-4 w-4" aria-hidden />}>
            {t('Approve and give access')}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <DesignationPicker
          className="sm:col-span-2"
          label={t('Post')}
          posts={designations}
          value={designationId}
          onChange={choosePost}
          noneLabel={t('No post')}
          error={errors.designationId}
          listClassName="max-h-56"
          hint={post?.status === 'pending_review' ? t('Approving also approves the new post “{name}” and adds it to your hierarchy.', { name: post.name }) : undefined}
        />
        <div className="sm:col-span-2">
          <Select
            label={t('Access role')}
            required
            value={accessRoleId}
            onChange={(e) => {
              setAccessRoleId(e.target.value)
              setRoleTouched(true)
              setErrors((x) => ({ ...x, accessRoleId: '' }))
            }}
            error={errors.accessRoleId}
            placeholder={t('Select a role')}
            options={roles.map((r) => ({ value: r.id, label: r.system ? t(r.name) : r.name }))}
            hint={
              post?.accessRoleId && accessRoleId === post.accessRoleId
                ? t('Mapped from the “{name}” post.', { name: post.name })
                : accessRoleId === invite?.defaultAccessRoleId
                  ? t('The join link’s default role.')
                  : role?.description ? t(role.description) : undefined
            }
          />
          {adminRole && <p className="mt-1.5 text-xs text-warning">{t('This role includes admin permissions (managing people, roles or the organisation).')}</p>}
        </div>
        <Select
          label={t('Department')}
          value={departmentId}
          onChange={(e) => setDepartmentId(e.target.value)}
          error={errors.departmentId}
          placeholder={t('None')}
          options={departments}
          wrapperClassName="sm:col-span-2"
        />
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-medium text-fg">{t('Reporting manager')}</p>
          <PeoplePicker single selected={managerId} onChange={setManagerId} label={t('Reporting manager')} />
          {errors.managerId && (
            <p className="mt-1 text-xs text-danger" role="alert">
              {errors.managerId}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}

function RejectModal({ request, onClose, onDone }: { request: JoinRequestItem; onClose: () => void; onDone: () => void }) {
  const { t } = useT()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  async function reject() {
    setBusy(true)
    try {
      await hierarchyApi.decide(request.userId, { decision: 'reject', note: note.trim() || undefined })
      toast({ kind: 'success', title: t('Request from {name} rejected', { name: request.name }) })
      onDone()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not reject request'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t('Reject {name}?', { name: request.name })}
      description={t('They won’t get access to your organisation.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button variant="danger" loading={busy} onClick={reject}>
            {t('Reject request')}</Button>
        </>
      }
    >
      <div className="space-y-3">
        {request.designationPending && <p className="text-sm text-muted">{t('The new post “{name}” they suggested is removed if nobody else holds it.', { name: request.designationName })}</p>}
        <Textarea label={t('Note (optional)')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. Please use your company email address')} className="min-h-20" />
      </div>
    </Modal>
  )
}
