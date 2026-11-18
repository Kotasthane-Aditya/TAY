import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Hash, Info, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Category, CategoryType } from '@/types/models'
import { orgApi } from '@/api/services'
import { ApiError } from '@/api/http'
import { Button, Card, EmptyState, ErrorState, Input, PageHeader, Segmented, Skeleton, Switch, Tabs } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import { errorFields, errorMessage } from './shared'

const TYPES: { value: CategoryType; label: string; plural: string }[] = [
  { value: 'department', label: 'Department', plural: 'Departments' },
  { value: 'project', label: 'Project', plural: 'Projects' },
  { value: 'client', label: 'Client', plural: 'Clients' },
]
const SWATCHES = ['#4f46e5', '#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#ea580c', '#dc2626', '#db2777', '#7c3aed', '#475569']
const fmtNumber = (prefix: string, n: number) => `${prefix || 'XX'}-${String(Math.max(1, n || 1)).padStart(4, '0')}`

/** Suggests a 2–5 letter prefix from a category name (initials or first letters). */
function suggestPrefix(name: string) {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return ''
  if (words.length === 1) return words[0].slice(0, 3)
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 5)
    .padEnd(2, words[0][1] ?? 'X')
}

export default function CategoriesPage() {
  const { data, error, loading, reload } = useAsync(() => orgApi.categories(), [])
  const loadLookups = useLookupStore((s) => s.load)
  const [tab, setTab] = useState<CategoryType>('department')
  const [editing, setEditing] = useState<Category | 'new'>()
  const [deleting, setDeleting] = useState<Category>()
  const [deleteError, setDeleteError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [toggling, setToggling] = useState<string>()

  const counts = useMemo(() => Object.fromEntries(TYPES.map((t) => [t.value, data?.filter((c) => c.type === t.value).length ?? 0])) as Record<CategoryType, number>, [data])
  const list = (data ?? []).filter((c) => c.type === tab).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))

  const after = () => {
    void reload()
    void loadLookups(true)
  }

  async function setActive(c: Category, active: boolean) {
    setToggling(c.id)
    try {
      await orgApi.updateCategory(c.id, { active })
      toast({ kind: 'success', title: `${c.name} ${active ? 'activated' : 'deactivated'}`, body: active ? undefined : 'Existing tasks keep their numbers; it is hidden when creating new tasks.' })
      after()
    } catch (e) {
      toast({ kind: 'error', title: 'Could not update category', body: errorMessage(e) })
    } finally {
      setToggling(undefined)
    }
  }

  async function remove() {
    if (!deleting) return
    setBusy(true)
    try {
      await orgApi.deleteCategory(deleting.id)
      toast({ kind: 'success', title: `${deleting.name} deleted` })
      setDeleting(undefined)
      after()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDeleteError(`${e.message} Deactivating hides it from new tasks while keeping existing task numbers intact.`)
      else toast({ kind: 'error', title: 'Could not delete category', body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Categories & numbering"
        subtitle="Departments, projects and clients — each with its own task number sequence"
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
            New category
          </Button>
        }
      />
      <Card className="mb-4 flex items-start gap-3 p-4 text-sm text-muted">
        <Hash className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
        <p>
          Every task in a category is numbered automatically using its prefix, e.g. <span className="font-mono text-fg">HR-0001</span>, <span className="font-mono text-fg">HR-0002</span>. People with the
          “Assign tasks” permission can type a manual number instead on the <strong className="text-fg">Assign tasks</strong> screen (manual override). Numbers are never reused.
        </p>
      </Card>

      <Tabs value={tab} onChange={setTab} tabs={TYPES.map((t) => ({ value: t.value, label: t.plural, count: counts[t.value] }))} />

      <div className="mt-4">
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data && loading ? (
          <Card className="p-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="mb-2 h-10" />
            ))}
          </Card>
        ) : list.length === 0 ? (
          <Card>
            <EmptyState
              title={`No ${TYPES.find((t) => t.value === tab)?.plural.toLowerCase()} yet`}
              action={
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
                  New category
                </Button>
              }
            />
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Name</th>
                    <th className="px-3 py-2.5 font-medium">Prefix</th>
                    <th className="px-3 py-2.5 font-medium">Next number</th>
                    <th className="px-3 py-2.5 font-medium">Active</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.id} className={cn('border-t border-border', !c.active && 'opacity-70')}>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-2.5 font-medium text-fg">
                          <span className="h-3 w-3 rounded-full" style={{ background: c.color }} aria-hidden />
                          {c.name}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-muted">{c.prefix}</td>
                      <td className="px-3 py-2.5 font-mono text-fg">{fmtNumber(c.prefix, c.nextSequence)}</td>
                      <td className="px-3 py-2.5">
                        <div className="w-12">
                          <Switch label={<span className="sr-only">{c.active ? 'Deactivate' : 'Activate'} {c.name}</span>} checked={c.active} disabled={toggling === c.id} onChange={(v) => setActive(c, v)} />
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 className="h-4 w-4" />}
                            className="hover:text-danger"
                            onClick={() => {
                              setDeleteError(undefined)
                              setDeleting(c)
                            }}
                            aria-label={`Delete ${c.name}`}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <CategoryModal
        target={editing}
        defaultType={tab}
        onClose={() => setEditing(undefined)}
        onSaved={(c) => {
          setEditing(undefined)
          setTab(c.type)
          after()
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        onConfirm={deleteError && deleting ? () => { const c = deleting; setDeleting(undefined); void setActive(c, false) } : remove}
        loading={busy}
        danger={!deleteError}
        title={deleteError ? `Can't delete ${deleting?.name}` : `Delete ${deleting?.name}?`}
        confirmLabel={deleteError ? 'Deactivate instead' : 'Delete'}
        body={
          deleteError ? (
            <span className="flex gap-2 text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {deleteError}
            </span>
          ) : (
            'Categories that already have tasks cannot be deleted — deactivate them instead.'
          )
        }
      />
    </div>
  )
}

function CategoryModal({ target, defaultType, onClose, onSaved }: { target?: Category | 'new'; defaultType: CategoryType; onClose: () => void; onSaved: (c: Category) => void }) {
  const isNew = target === 'new'
  const [name, setName] = useState('')
  const [type, setType] = useState<CategoryType>(defaultType)
  const [prefix, setPrefix] = useState('')
  const [prefixTouched, setPrefixTouched] = useState(false)
  const [color, setColor] = useState(SWATCHES[0])
  const [reset, setReset] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!target) return
    setErrors({})
    setReset('')
    if (target === 'new') {
      setName('')
      setType(defaultType)
      setPrefix('')
      setPrefixTouched(false)
      setColor(SWATCHES[Math.floor(Math.random() * SWATCHES.length)])
    } else {
      setName(target.name)
      setType(target.type)
      setPrefix(target.prefix)
      setPrefixTouched(true)
      setColor(target.color)
    }
  }, [target, defaultType])

  const existing = typeof target === 'object' ? target : undefined
  const resetNum = reset ? Number(reset) : undefined
  const resetLower = existing && resetNum !== undefined && resetNum < existing.nextSequence

  async function save() {
    const e: Record<string, string> = {}
    if (!name.trim()) e.name = 'Name is required'
    if (!/^[A-Z]{2,5}$/.test(prefix)) e.prefix = 'Prefix must be 2–5 capital letters'
    if (!/^#[0-9a-f]{6}$/i.test(color)) e.color = 'Use a hex colour like #4f46e5'
    if (reset && (!Number.isInteger(resetNum) || resetNum! < 1 || resetNum! > 999999)) e.nextSequence = 'Enter a whole number from 1 to 999999'
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const body = { name: name.trim(), type, prefix, color, nextSequence: resetNum }
      const saved = isNew ? await orgApi.createCategory(body) : await orgApi.updateCategory(existing!.id, body)
      toast({ kind: 'success', title: isNew ? 'Category created' : 'Category updated', body: `Next task: ${fmtNumber(saved.prefix, saved.nextSequence)}` })
      onSaved(saved)
    } catch (err) {
      setErrors(errorFields(err))
      toast({ kind: 'error', title: 'Could not save category', body: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  const nextPreview = fmtNumber(prefix, resetNum ?? existing?.nextSequence ?? 1)

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={isNew ? 'New category' : `Edit ${existing?.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            {isNew ? 'Create category' : 'Save changes'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Name"
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            if (!prefixTouched) setPrefix(suggestPrefix(e.target.value))
            setErrors((x) => ({ ...x, name: '' }))
          }}
          error={errors.name}
          placeholder="e.g. Human Resources"
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">Type</span>
          <Segmented label="Type" value={type} onChange={setType} options={TYPES.map((t) => ({ value: t.value, label: t.label }))} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Prefix"
            required
            value={prefix}
            maxLength={5}
            onChange={(e) => {
              setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
              setPrefixTouched(true)
              setErrors((x) => ({ ...x, prefix: '' }))
            }}
            error={errors.prefix}
            hint="2–5 letters. Suggested from the name."
            className="font-mono uppercase"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-fg">Next task number</span>
            <span className="flex h-10 items-center rounded-lg bg-surface-2 px-3 font-mono text-sm text-fg">{nextPreview}</span>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">Colour</span>
          <div className="flex flex-wrap items-center gap-2">
            {SWATCHES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setColor(s)}
                aria-label={`Colour ${s}`}
                aria-pressed={color.toLowerCase() === s}
                className={cn('h-7 w-7 rounded-full ring-offset-2 ring-offset-surface transition', color.toLowerCase() === s ? 'ring-2 ring-fg' : 'hover:scale-110')}
                style={{ background: s }}
              />
            ))}
            <label className="ml-1 inline-flex items-center gap-2 text-xs text-muted">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#000000'} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border bg-surface" aria-label="Custom colour" />
              Custom
            </label>
          </div>
          {errors.color && <p className="text-xs text-danger">{errors.color}</p>}
        </div>
        {!isNew && (
          <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <Input
              label="Reset numbering to (optional)"
              type="number"
              min={1}
              value={reset}
              onChange={(e) => {
                setReset(e.target.value)
                setErrors((x) => ({ ...x, nextSequence: '' }))
              }}
              error={errors.nextSequence}
              placeholder={String(existing?.nextSequence ?? 1)}
              hint="The next task created in this category will use this number."
            />
            {reset && (
              <p className={cn('flex gap-2 text-xs', resetLower ? 'text-danger' : 'text-warning')}>
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                {resetLower
                  ? `This is lower than the current sequence (${existing?.nextSequence}). New tasks may clash with existing numbers and fail to save.`
                  : 'Changing the sequence affects every new task in this category. Existing task numbers are not changed.'}
              </p>
            )}
          </div>
        )}
        {isNew && (
          <p className="flex gap-2 text-xs text-subtle">
            <Info className="h-4 w-4 shrink-0" aria-hidden /> Numbering starts at {fmtNumber(prefix, 1)}.
          </p>
        )}
      </div>
    </Modal>
  )
}
