import { useMemo, useState } from 'react'
import { Check, GitMerge, Network, Pencil, Plus, ShieldCheck, Trash2, Users } from 'lucide-react'
import type { Designation, RoleDef } from '@/types/models'
import { ApiError } from '@/api/http'
import { hierarchyApi } from '@/api/services'
import { Badge, Button, Card, Checkbox, EmptyState, Input, Select } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { TreeGuides } from '@/components/hierarchy/DesignationPicker'
import { descendantIds, flattenTree, indentedOptions, withGuides } from '@/lib/hierarchy'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { errorFields, errorMessage } from '../shared'

type Editor = { mode: 'new'; parentId?: string } | { mode: 'edit'; post: Designation }

/** Rename/merge can change the signed-in user's own post name. */
function refreshMe() {
  void useAuthStore
    .getState()
    .refresh()
    .catch(() => undefined)
}

export function HierarchyTab({ designations, roles, onChanged }: { designations: Designation[]; roles: RoleDef[]; onChanged: () => void }) {
  const [editor, setEditor] = useState<Editor>()
  const [merging, setMerging] = useState<Designation>()
  const [deleting, setDeleting] = useState<Designation>()
  const [busy, setBusy] = useState<string>()

  const rows = useMemo(() => withGuides(flattenTree(designations)), [designations])
  const pending = designations.filter((d) => d.status === 'pending_review')
  const people = designations.reduce((n, d) => n + d.memberCount, 0)
  const roleName = (id?: string) => roles.find((r) => r.id === id)?.name
  const byId = (id?: string) => designations.find((d) => d.id === id)

  async function approve(d: Designation) {
    setBusy(d.id)
    try {
      await hierarchyApi.update(d.id, { status: 'active' })
      toast({ kind: 'success', title: `“${d.name}” approved`, body: 'It now appears on the join page.' })
      onChanged()
    } catch (e) {
      toast({ kind: 'error', title: 'Could not approve post', body: errorMessage(e) })
    } finally {
      setBusy(undefined)
    }
  }

  async function remove() {
    if (!deleting) return
    const d = deleting
    setBusy(d.id)
    try {
      await hierarchyApi.remove(d.id)
      toast({ kind: 'success', title: `“${d.name}” deleted` })
      setDeleting(undefined)
      onChanged()
    } catch (e) {
      setDeleting(undefined)
      if (e instanceof ApiError && e.status === 409) {
        toast({ kind: 'warning', title: 'This post has members', body: 'Merge it into another post so its members keep a post.' })
        setMerging(d)
      } else {
        toast({ kind: 'error', title: 'Could not delete post', body: errorMessage(e) })
      }
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {designations.length} post{designations.length === 1 ? '' : 's'} · {people} {people === 1 ? 'person' : 'people'}
        </p>
        <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditor({ mode: 'new' })}>
          Add top-level post
        </Button>
      </div>

      {pending.length > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            {pending.length} post{pending.length === 1 ? ' was' : 's were'} added by people joining and {pending.length === 1 ? 'is' : 'are'} waiting for review. Approve, rename, move or merge{' '}
            {pending.length === 1 ? 'it' : 'them'}. Pending posts aren’t shown on the join page.
          </p>
        </div>
      )}

      {designations.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Network className="h-6 w-6" />}
            title="No posts yet"
            body="Start with the top post (for example CEO or Managing Director), then add the posts that report to it. Employees pick their post when they join."
            action={
              <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditor({ mode: 'new' })}>
                Add top-level post
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul aria-label="Organisation hierarchy">
            {rows.map((d, i) => {
              const isPending = d.status === 'pending_review'
              const role = roleName(d.accessRoleId)
              return (
                <li key={d.id} aria-level={d.depth + 1} className={`flex items-stretch px-3 sm:px-4 ${i ? 'border-t border-border' : ''} ${isPending ? 'bg-warning-soft/40' : ''}`}>
                  <TreeGuides depth={Math.min(d.depth, 8)} continues={d.continues} isLast={d.isLast} />
                  <div className="flex min-w-0 flex-1 flex-col gap-2 py-3 pl-1 sm:flex-row sm:items-center sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium break-words text-fg">{d.name}</span>
                        {isPending && <Badge tone="warning">Pending review</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={role ? 'brand' : 'neutral'}>
                          <ShieldCheck className="h-3 w-3" aria-hidden />
                          <span className="sr-only">Access role: </span>
                          {role ?? 'Default role'}
                        </Badge>
                        <Badge>
                          <Users className="h-3 w-3" aria-hidden />
                          {d.memberCount} {d.memberCount === 1 ? 'member' : 'members'}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {isPending && (
                        <Button size="sm" variant="success" icon={<Check className="h-4 w-4" aria-hidden />} loading={busy === d.id} onClick={() => approve(d)} aria-label={`Approve ${d.name}`}>
                          Approve
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" title="Add sub-post" aria-label={`Add a post under ${d.name}`} onClick={() => setEditor({ mode: 'new', parentId: d.id })}>
                        <Plus className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="icon" variant="ghost" title="Edit" aria-label={`Edit ${d.name}`} onClick={() => setEditor({ mode: 'edit', post: d })}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="icon" variant="ghost" title="Merge into…" aria-label={`Merge ${d.name} into another post`} onClick={() => setMerging(d)} disabled={designations.length < 2}>
                        <GitMerge className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="icon" variant="ghost" title="Delete" aria-label={`Delete ${d.name}`} onClick={() => setDeleting(d)} className="hover:text-danger">
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      {editor && <PostEditor editor={editor} designations={designations} roles={roles} onClose={() => setEditor(undefined)} onSaved={() => (setEditor(undefined), onChanged())} />}
      {merging && <MergeModal source={merging} designations={designations} onClose={() => setMerging(undefined)} onMerged={() => (setMerging(undefined), onChanged())} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        onConfirm={remove}
        loading={!!deleting && busy === deleting.id}
        danger
        title={`Delete “${deleting?.name}”?`}
        confirmLabel="Delete post"
        body={
          <>
            {deleting && deleting.memberCount > 0 ? (
              <p>
                {deleting.memberCount} {deleting.memberCount === 1 ? 'person holds' : 'people hold'} this post, so it can’t be deleted. Merge it into another post instead.
              </p>
            ) : (
              <p>
                Sub-posts will move up to report to <strong className="text-fg">{byId(deleting?.parentId)?.name ?? 'the top level'}</strong>. This can’t be undone.
              </p>
            )}
          </>
        }
      />
    </div>
  )
}

// ---------- Add / edit ----------

interface Draft {
  name: string
  parentId: string
  accessRoleId: string
  sortOrder: string
  approve: boolean
}

function initialDraft(editor: Editor, designations: Designation[]): Draft {
  if (editor.mode === 'edit') {
    const p = editor.post
    return { name: p.name, parentId: p.parentId ?? '', accessRoleId: p.accessRoleId ?? '', sortOrder: String(p.sortOrder ?? 0), approve: false }
  }
  const siblings = designations.filter((d) => (d.parentId ?? '') === (editor.parentId ?? ''))
  // New posts default to the access role their siblings use (e.g. another "Executive" post).
  const siblingRole = siblings.find((s) => s.accessRoleId)?.accessRoleId
  return { name: '', parentId: editor.parentId ?? '', accessRoleId: siblingRole ?? '', sortOrder: String(siblings.length), approve: false }
}

/** Mounted only while open, so its state starts fresh from `editor` each time. */
function PostEditor({ editor, designations, roles, onClose, onSaved }: { editor: Editor; designations: Designation[]; roles: RoleDef[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Draft>(() => initialDraft(editor, designations))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const editing = editor.mode === 'edit' ? editor.post : undefined

  const exclude = useMemo(() => (editing ? new Set([editing.id, ...descendantIds(designations, editing.id)]) : undefined), [editing, designations])
  const parentOptions = useMemo(() => indentedOptions(designations, exclude, (p) => (p.status === 'pending_review' ? ' (pending)' : '')), [designations, exclude])

  const upd = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setF((s) => ({ ...s, [k]: v }))
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  async function save() {
    const name = f.name.trim()
    if (!name) return setErrors({ name: 'Name is required' })
    const sortOrder = Number(f.sortOrder)
    if (!Number.isFinite(sortOrder) || sortOrder < 0) return setErrors({ sortOrder: 'Use 0 or a positive number' })
    setBusy(true)
    try {
      const body = { name, parentId: f.parentId || null, accessRoleId: f.accessRoleId || null, sortOrder }
      if (editing) {
        await hierarchyApi.update(editing.id, { ...body, ...(f.approve ? { status: 'active' as const } : {}) })
        toast({ kind: 'success', title: 'Post updated' })
        refreshMe()
      } else {
        await hierarchyApi.create(body)
        toast({ kind: 'success', title: `“${name}” added` })
      }
      onSaved()
    } catch (e) {
      setErrors(errorFields(e))
      toast({ kind: 'error', title: editing ? 'Could not save post' : 'Could not add post', body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  const parentName = designations.find((d) => d.id === (editor.mode === 'new' ? editor.parentId : undefined))?.name

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit “${editing.name}”` : parentName ? `Add a post under ${parentName}` : 'Add a top-level post'}
      description={editing ? `${editing.memberCount} ${editing.memberCount === 1 ? 'member' : 'members'}` : 'Posts describe positions (e.g. “HR Manager”). Access is controlled by the mapped role.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            {editing ? 'Save changes' : 'Add post'}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        noValidate
      >
        <Input
          label="Post name"
          required
          value={f.name}
          onChange={(e) => upd('name', e.target.value)}
          error={errors.name}
          maxLength={80}
          placeholder="e.g. HR Manager"
          wrapperClassName="sm:col-span-2"
          autoComplete="off"
        />
        <Select
          label="Reports to"
          value={f.parentId}
          onChange={(e) => upd('parentId', e.target.value)}
          error={errors.parentId}
          placeholder="None (top level)"
          options={parentOptions}
          wrapperClassName="sm:col-span-2"
        />
        <Select
          label="Access role"
          value={f.accessRoleId}
          onChange={(e) => upd('accessRoleId', e.target.value)}
          error={errors.accessRoleId}
          placeholder="Organisation default"
          options={roles.map((r) => ({ value: r.id, label: r.name }))}
          hint="Pre-selected when you approve someone who joins with this post."
        />
        <Input
          label="Sort order"
          type="number"
          min={0}
          inputMode="numeric"
          value={f.sortOrder}
          onChange={(e) => upd('sortOrder', e.target.value)}
          error={errors.sortOrder}
          hint="Lower numbers are listed first."
        />
        {editing?.status === 'pending_review' && (
          <Checkbox
            className="sm:col-span-2"
            checked={f.approve}
            onChange={(e) => upd('approve', e.target.checked)}
            label="Approve this post"
            description="It will appear on the join page for other employees."
          />
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

// ---------- Merge ----------

function MergeModal({ source, designations, onClose, onMerged }: { source?: Designation; designations: Designation[]; onClose: () => void; onMerged: () => void }) {
  const [targetId, setTargetId] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const options = useMemo(() => (source ? indentedOptions(designations, new Set([source.id]), (p) => (p.status === 'pending_review' ? ' (pending)' : '')) : []), [designations, source])
  const target = designations.find((d) => d.id === targetId)
  const subPosts = source ? designations.filter((d) => d.parentId === source.id && d.id !== targetId).length : 0
  // Merging into a post inside the same branch moves the sub-posts up instead (avoids a loop).
  const inBranch = !!source && !!targetId && descendantIds(designations, source.id).has(targetId)
  const newParent = inBranch ? (designations.find((d) => d.id === source?.parentId)?.name ?? 'the top level') : (target?.name ?? 'the selected post')

  async function merge() {
    if (!source) return
    if (!targetId) return setError('Pick the post to merge into')
    setBusy(true)
    try {
      await hierarchyApi.merge(source.id, { targetId })
      toast({ kind: 'success', title: `Merged “${source.name}” into “${target?.name}”` })
      refreshMe()
      onMerged()
    } catch (e) {
      setError(errorFields(e).targetId ?? errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Merge “${source?.name}” into…`}
      description="Use this to combine duplicates, e.g. a post someone added while joining."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={merge} icon={<GitMerge className="h-4 w-4" aria-hidden />}>
            Merge
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select
          label="Merge into"
          required
          value={targetId}
          onChange={(e) => {
            setTargetId(e.target.value)
            setError(undefined)
          }}
          error={error}
          placeholder="Select a post"
          options={options}
        />
        <ul className="space-y-1.5 rounded-lg border border-border bg-surface-2 p-3 text-sm text-muted">
          <li>
            • {source?.memberCount ?? 0} {source?.memberCount === 1 ? 'member moves' : 'members move'} to <strong className="text-fg">{target?.name ?? 'the selected post'}</strong>.
          </li>
          {subPosts > 0 && (
            <li>
              • {subPosts} sub-post{subPosts === 1 ? '' : 's'} will report to {newParent} instead.
            </li>
          )}
          <li>• “{source?.name}” is then deleted.</li>
        </ul>
      </div>
    </Modal>
  )
}
