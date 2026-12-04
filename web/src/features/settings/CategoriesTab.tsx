import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { FolderTree, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, PageLoader, Select } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { orgApi } from '@/api/services'
import { ApiError } from '@/api/http'
import type { Category, CategoryType } from '@/types/models'
import { hasPermission, useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { useT, tx } from '@/i18n'
import { rich } from '@/lib/rich'

const TYPE_OPTIONS: { value: CategoryType; label: string }[] = [
  { value: 'project', label: tx('Project') },
  { value: 'department', label: tx('Department') },
  { value: 'client', label: tx('Client') },
]
const COLORS = ['#4f46e5', '#0891b2', '#059669', '#65a30d', '#d97706', '#ea580c', '#dc2626', '#db2777', '#7c3aed', '#475569']

const numberPreview = (prefix: string, seq: number) => `${prefix || 'PREFIX'}-${String(seq).padStart(4, '0')}`

export function CategoriesTab() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)!
  const isBusiness = user.accountType === 'business'
  const { data, error, loading, reload } = useAsync(() => orgApi.categories(), [])
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string>()

  const confirmDelete = async () => {
    if (!deleting) return
    setDeleteBusy(true)
    setDeleteError(undefined)
    try {
      await orgApi.deleteCategory(deleting.id)
      toast({ kind: 'success', title: t('Category deleted'), body: deleting.name })
      setDeleting(null)
      void reload()
    } catch (e) {
      setDeleteError((e as ApiError).message)
    } finally {
      setDeleteBusy(false)
    }
  }

  const toggleActive = async (c: Category) => {
    try {
      await orgApi.updateCategory(c.id, { active: !c.active })
      void reload()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not update category'), body: (e as ApiError).message })
    }
  }

  const canManage = !isBusiness
  const list = data ?? []

  return (
    <div className="space-y-4">
      {isBusiness && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <span className="h-fit rounded-lg bg-info-soft p-2 text-info">
              <FolderTree className="h-5 w-5" aria-hidden />
            </span>
            <p className="text-sm text-muted">
              {t('Categories for your organisation are shared by everyone and managed by administrators.')}{' '}
              {hasPermission(user, 'category.manage') ? t('Manage prefixes, numbering and colours in the admin portal.') : t('Ask an administrator if you need a new category.')}
            </p>
          </div>
          {hasPermission(user, 'category.manage') && (
            <Link to="/admin/categories" className="shrink-0">
              <Button variant="secondary">{t('Manage categories')}</Button>
            </Link>
          )}
        </Card>
      )}

      <Card>
        <CardHeader
          title={isBusiness ? t('Organisation categories') : t('My categories')}
          subtitle={isBusiness ? t('Read-only') : t('Each category numbers its tasks with its own prefix, e.g. WORK-0007.')}
          action={
            canManage && (
              <Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setEditing('new')}>
                {t('New category')}</Button>
            )
          }
        />
        {loading && !data ? (
          <PageLoader />
        ) : error ? (
          <div className="p-5">
            <ErrorState error={error} onRetry={reload} />
          </div>
        ) : !list.length ? (
          <EmptyState icon={<FolderTree className="h-6 w-6" />} title={t('No categories yet')} body={t('Categories group related tasks and give them readable numbers.')} />
        ) : (
          <ul className="divide-y divide-border">
            {list.map((c) => (
              <li key={c.id} className={cn('flex flex-wrap items-center gap-3 px-5 py-3', !c.active && 'opacity-60')}>
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                    {c.name}
                    <Badge className="font-mono">{c.prefix}</Badge>
                    {!c.active && <Badge tone="warning">{t('Inactive')}</Badge>}
                  </p>
                  <p className="text-xs text-subtle">
                    {t(TYPE_OPTIONS.find((o) => o.value === c.type)?.label ?? '')} · {rich(t('Next number {number}'), { number: <span className="font-mono">{numberPreview(c.prefix, c.nextSequence)}</span> })}
                  </p>
                </div>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => void toggleActive(c)}>
                      {c.active ? t('Deactivate') : t('Activate')}
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={t('Edit {name}', { name: c.name })} onClick={() => setEditing(c)}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('Delete {name}', { name: c.name })}
                      onClick={() => {
                        setDeleteError(undefined)
                        setDeleting(c)
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-danger" aria-hidden />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && (
        <CategoryModal
          category={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void reload()
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        loading={deleteBusy}
        danger
        title={t('Delete category?')}
        confirmLabel={t('Delete')}
        body={
          <div className="space-y-3">
            <p>
              {rich(t('{name} will be removed. Categories that already have tasks can’t be deleted — deactivate them instead to keep task numbers intact.'), { name: <span className="font-medium text-fg">{deleting?.name}</span> })}
            </p>
            <div aria-live="assertive">
              {deleteError && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-danger">
                  {deleteError}
                </p>
              )}
            </div>
          </div>
        }
      />
    </div>
  )
}

function CategoryModal({ category, onClose, onSaved }: { category?: Category; onClose: () => void; onSaved: () => void }) {
  const { t } = useT()
  const [form, setForm] = useState({ name: category?.name ?? '', type: category?.type ?? ('project' as CategoryType), prefix: category?.prefix ?? '', color: category?.color ?? COLORS[0] })
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    const prefix = form.prefix.trim().toUpperCase()
    const f: Record<string, string> = {}
    if (!form.name.trim()) f.name = t('Name is required')
    if (!/^[A-Z]{2,5}$/.test(prefix)) f.prefix = t('Prefix must be 2–5 letters')
    setFields(f)
    if (Object.keys(f).length) return
    setBusy(true)
    try {
      const body = { name: form.name.trim(), type: form.type, prefix, color: form.color }
      if (category) await orgApi.updateCategory(category.id, body)
      else await orgApi.createCategory(body)
      toast({ kind: 'success', title: category ? t('Category updated') : t('Category created'), body: `${body.name} (${prefix})` })
      onSaved()
    } catch (err) {
      const ae = err as ApiError
      setFields(ae.fields ?? {})
      if (!ae.fields || ae.code !== 'VALIDATION_FAILED') setError(ae.message)
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={category ? t('Edit category') : t('New category')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button type="submit" form="category-form" loading={busy}>
            {category ? t('Save') : t('Create')}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <div aria-live="assertive">
          {error && (
            <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
        </div>
        <Input label={t('Name')} required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} error={fields.name} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label={t('Type')} value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as CategoryType }))} options={TYPE_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))} />
          <Input
            label={t('Number prefix')}
            required
            maxLength={5}
            className="font-mono uppercase"
            value={form.prefix}
            onChange={(e) => setForm((f) => ({ ...f, prefix: e.target.value.replace(/[^a-z]/gi, '').toUpperCase() }))}
            error={fields.prefix}
            hint={t('2–5 letters')}
          />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-fg">{t('Colour')}</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Colour')}>
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={form.color === c}
                aria-label={c}
                onClick={() => setForm((f) => ({ ...f, color: c }))}
                className={cn('h-8 w-8 rounded-full ring-offset-2 ring-offset-surface transition', form.color === c ? 'ring-2 ring-fg' : 'hover:scale-110')}
                style={{ background: c }}
              />
            ))}
          </div>
        </fieldset>
        <div className="rounded-lg border border-dashed border-border-strong bg-surface-2 px-4 py-3 text-sm">
          <span className="text-muted">{t('Next task number:')}</span>
          <span className="font-mono font-semibold text-fg">{numberPreview(form.prefix.toUpperCase(), category?.nextSequence ?? 1)}</span>
        </div>
      </form>
    </Modal>
  )
}
