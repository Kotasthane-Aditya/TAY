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
import { useT } from '@/i18n'
import { rich } from '@/lib/rich'

type Editor = { mode: 'new'; parentId?: string } | { mode: 'edit'; post: Designation }

/** Rename/merge can change the signed-in user's own post name. */
function refreshMe() {
  void useAuthStore
    .getState()
    .refresh()
    .catch(() => undefined)
}

export function HierarchyTab({ designations, roles, onChanged }: { designations: Designation[]; roles: RoleDef[]; onChanged: () => void }) {
  const { t } = useT()
  const [editor, setEditor] = useState<Editor>()
  const [merging, setMerging] = useState<Designation>()
  const [deleting, setDeleting] = useState<Designation>()
  const [busy, setBusy] = useState<string>()

  const rows = useMemo(() => withGuides(flattenTree(designations)), [designations])
  const pending = designations.filter((d) => d.status === 'pending_review')
  const people = designations.reduce((n, d) => n + d.memberCount, 0)
  const roleName = (id?: string) => {
    const r = roles.find((x) => x.id === id)
    return r && (r.system ? t(r.name) : r.name)
  }
  const byId = (id?: string) => designations.find((d) => d.id === id)

  async function approve(d: Designation) {
    setBusy(d.id)
    try {
      await hierarchyApi.update(d.id, { status: 'active' })
      toast({ kind: 'success', title: t('“{name}” approved', { name: d.name }), body: t('It now appears on the join page.') })
      onChanged()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not approve post'), body: errorMessage(e) })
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
      toast({ kind: 'success', title: t('“{name}” deleted', { name: d.name }) })
      setDeleting(undefined)
      onChanged()
    } catch (e) {
      setDeleting(undefined)
      if (e instanceof ApiError && e.status === 409) {
        toast({ kind: 'warning', title: t('This post has members'), body: t('Merge it into another post so its members keep a post.') })
        setMerging(d)
      } else {
        toast({ kind: 'error', title: t('Could not delete post'), body: errorMessage(e) })
      }
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {t('{posts, plural, one {# post} other {# posts}}', { posts: designations.length })} · {t('{people, plural, one {# person} other {# people}}', { people })}
        </p>
        <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditor({ mode: 'new' })}>
          {t('Add top-level post')}</Button>
      </div>

      {pending.length > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            {t('{count, plural, one {# post was added by people joining and is waiting for review. Approve, rename, move or merge it.} other {# posts were added by people joining and are waiting for review. Approve, rename, move or merge them.}}', { count: pending.length })}{' '}
            {t('Pending posts aren’t shown on the join page.')}
          </p>
        </div>
      )}

      {designations.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Network className="h-6 w-6" />}
            title={t('No posts yet')}
            body={t('Start with the top post (for example CEO or Managing Director), then add the posts that report to it. Employees pick their post when they join.')}
            action={
              <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditor({ mode: 'new' })}>
                {t('Add top-level post')}</Button>
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul aria-label={t('Organisation hierarchy')}>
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
                        {isPending && <Badge tone="warning">{t('Pending review')}</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={role ? 'brand' : 'neutral'}>
                          <ShieldCheck className="h-3 w-3" aria-hidden />
                          <span className="sr-only">{t('Access role:')}</span>
                          {role ?? t('Default role')}
                        </Badge>
                        <Badge>
                          <Users className="h-3 w-3" aria-hidden />
                          {t('{count, plural, one {# member} other {# members}}', { count: d.memberCount })}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {isPending && (
                        <Button size="sm" variant="success" icon={<Check className="h-4 w-4" aria-hidden />} loading={busy === d.id} onClick={() => approve(d)} aria-label={t('Approve {name}', { name: d.name })}>
                          {t('Approve')}</Button>
                      )}
                      <Button size="icon" variant="ghost" title={t('Add sub-post')} aria-label={t('Add a post under {name}', { name: d.name })} onClick={() => setEditor({ mode: 'new', parentId: d.id })}>
                        <Plus className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="icon" variant="ghost" title={t('Edit')} aria-label={t('Edit {name}', { name: d.name })} onClick={() => setEditor({ mode: 'edit', post: d })}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="icon" variant="ghost" title={t('Merge into…')} aria-label={t('Merge {name} into another post', { name: d.name })} onClick={() => setMerging(d)} disabled={designations.length < 2}>
                        <GitMerge className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="icon" variant="ghost" title={t('Delete')} aria-label={t('Delete {name}', { name: d.name })} onClick={() => setDeleting(d)} className="hover:text-danger">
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
        title={t('Delete “{name}”?', { name: deleting?.name })}
        confirmLabel={t('Delete post')}
        body={
          <>
            {deleting && deleting.memberCount > 0 ? (
              <p>{t('{count, plural, one {# person holds this post, so it can’t be deleted. Merge it into another post instead.} other {# people hold this post, so it can’t be deleted. Merge it into another post instead.}}', { count: deleting.memberCount })}</p>
            ) : (
              <p>{rich(t('Sub-posts will move up to report to {parent}. This can’t be undone.'), { parent: <strong className="text-fg">{byId(deleting?.parentId)?.name ?? t('the top level')}</strong> })}</p>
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
  const { t } = useT()
  const [f, setF] = useState<Draft>(() => initialDraft(editor, designations))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const editing = editor.mode === 'edit' ? editor.post : undefined

  const exclude = useMemo(() => (editing ? new Set([editing.id, ...descendantIds(designations, editing.id)]) : undefined), [editing, designations])
  const parentOptions = useMemo(() => indentedOptions(designations, exclude, (p) => (p.status === 'pending_review' ? ` ${t('(pending)')}` : '')), [designations, exclude, t])

  const upd = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setF((s) => ({ ...s, [k]: v }))
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  async function save() {
    const name = f.name.trim()
    if (!name) return setErrors({ name: t('Name is required') })
    const sortOrder = Number(f.sortOrder)
    if (!Number.isFinite(sortOrder) || sortOrder < 0) return setErrors({ sortOrder: t('Use 0 or a positive number') })
    setBusy(true)
    try {
      const body = { name, parentId: f.parentId || null, accessRoleId: f.accessRoleId || null, sortOrder }
      if (editing) {
        await hierarchyApi.update(editing.id, { ...body, ...(f.approve ? { status: 'active' as const } : {}) })
        toast({ kind: 'success', title: t('Post updated') })
        refreshMe()
      } else {
        await hierarchyApi.create(body)
        toast({ kind: 'success', title: t('“{name}” added', { name }) })
      }
      onSaved()
    } catch (e) {
      setErrors(errorFields(e))
      toast({ kind: 'error', title: editing ? t('Could not save post') : t('Could not add post'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  const parentName = designations.find((d) => d.id === (editor.mode === 'new' ? editor.parentId : undefined))?.name

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t('Edit “{name}”', { name: editing.name }) : parentName ? t('Add a post under {parentName}', { parentName: parentName }) : t('Add a top-level post')}
      description={editing ? t('{count, plural, one {# member} other {# members}}', { count: editing.memberCount }) : t('Posts describe positions (e.g. “HR Manager”). Access is controlled by the mapped role.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button loading={busy} onClick={save}>
            {editing ? t('Save changes') : t('Add post')}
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
          label={t('Post name')}
          required
          value={f.name}
          onChange={(e) => upd('name', e.target.value)}
          error={errors.name}
          maxLength={80}
          placeholder={t('e.g. HR Manager')}
          wrapperClassName="sm:col-span-2"
          autoComplete="off"
        />
        <Select
          label={t('Reports to')}
          value={f.parentId}
          onChange={(e) => upd('parentId', e.target.value)}
          error={errors.parentId}
          placeholder={t('None (top level)')}
          options={parentOptions}
          wrapperClassName="sm:col-span-2"
        />
        <Select
          label={t('Access role')}
          value={f.accessRoleId}
          onChange={(e) => upd('accessRoleId', e.target.value)}
          error={errors.accessRoleId}
          placeholder={t('Organisation default')}
          options={roles.map((r) => ({ value: r.id, label: r.system ? t(r.name) : r.name }))}
          hint={t('Pre-selected when you approve someone who joins with this post.')}
        />
        <Input
          label={t('Sort order')}
          type="number"
          min={0}
          inputMode="numeric"
          value={f.sortOrder}
          onChange={(e) => upd('sortOrder', e.target.value)}
          error={errors.sortOrder}
          hint={t('Lower numbers are listed first.')}
        />
        {editing?.status === 'pending_review' && (
          <Checkbox
            className="sm:col-span-2"
            checked={f.approve}
            onChange={(e) => upd('approve', e.target.checked)}
            label={t('Approve this post')}
            description={t('It will appear on the join page for other employees.')}
          />
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

// ---------- Merge ----------

function MergeModal({ source, designations, onClose, onMerged }: { source?: Designation; designations: Designation[]; onClose: () => void; onMerged: () => void }) {
  const { t } = useT()
  const [targetId, setTargetId] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const options = useMemo(() => (source ? indentedOptions(designations, new Set([source.id]), (p) => (p.status === 'pending_review' ? ` ${t('(pending)')}` : '')) : []), [designations, source, t])
  const target = designations.find((d) => d.id === targetId)
  const subPosts = source ? designations.filter((d) => d.parentId === source.id && d.id !== targetId).length : 0
  // Merging into a post inside the same branch moves the sub-posts up instead (avoids a loop).
  const inBranch = !!source && !!targetId && descendantIds(designations, source.id).has(targetId)
  const newParent = inBranch ? (designations.find((d) => d.id === source?.parentId)?.name ?? t('the top level')) : (target?.name ?? t('the selected post'))

  async function merge() {
    if (!source) return
    if (!targetId) return setError(t('Pick the post to merge into'))
    setBusy(true)
    try {
      await hierarchyApi.merge(source.id, { targetId })
      toast({ kind: 'success', title: t('Merged “{name}” into “{target}”', { name: source.name, target: target?.name }) })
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
      title={t('Merge “{name}” into…', { name: source?.name })}
      description={t('Use this to combine duplicates, e.g. a post someone added while joining.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button loading={busy} onClick={merge} icon={<GitMerge className="h-4 w-4" aria-hidden />}>
            {t('Merge')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select
          label={t('Merge into')}
          required
          value={targetId}
          onChange={(e) => {
            setTargetId(e.target.value)
            setError(undefined)
          }}
          error={error}
          placeholder={t('Select a post')}
          options={options}
        />
        <ul className="space-y-1.5 rounded-lg border border-border bg-surface-2 p-3 text-sm text-muted">
          <li>
            • {rich(t('{count, plural, one {# member moves to {target}.} other {# members move to {target}.}}', { count: source?.memberCount ?? 0 }), { target: <strong className="text-fg">{target?.name ?? t('the selected post')}</strong> })}
          </li>
          {subPosts > 0 && (
            <li>
              • {t('{count, plural, one {# sub-post will report to {parent} instead.} other {# sub-posts will report to {parent} instead.}}', { count: subPosts, parent: newParent })}
            </li>
          )}
          <li>• {t('“{name}” is then deleted.', { name: source?.name })}</li>
        </ul>
      </div>
    </Modal>
  )
}
