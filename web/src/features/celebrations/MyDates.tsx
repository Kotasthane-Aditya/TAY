// "My dates": the birthdays and anniversaries the signed-in user saved themselves (typed or spoken). Private to them.
import { useEffect, useState } from 'react'
import { Cake, PartyPopper, Pencil, Trash2 } from 'lucide-react'
import type { CelebrationEntry } from '@/api/contracts'
import { celebrationsApi } from '@/api/services'
import { Badge, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/format'
import { entryYears, groupEntries, type CelebrationValues } from '@/lib/celebrations'
import { toast } from '@/store/uiStore'
import { useT } from '@/i18n'
import { dayMonth, KindIcon, whenLabel } from '@/features/admin/components/celebrations'
import { CelebrationFormModal } from './CelebrationFormModal'
import { QuickAddCelebration } from './QuickAddCelebration'

function EntryRow({ entry, onEdit, onDelete }: { entry: CelebrationEntry; onEdit: () => void; onDelete: () => void }) {
  const { t } = useT()
  const years = entryYears(entry)
  const detail = [
    entry.kind === 'birthday' ? t('Birthday') : t('Anniversary'),
    years ? (entry.kind === 'birthday' ? t('Turns {years}', { years }) : t('{years, plural, one {# year} other {# years}}', { years })) : undefined,
    entry.note,
  ].filter(Boolean)
  return (
    <li className={cn('flex items-center gap-3 px-4 py-2.5', entry.daysAway === 0 && 'bg-success-soft/40')} data-testid="my-date">
      <span className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full', entry.kind === 'birthday' ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand-strong')}>
        {entry.kind === 'birthday' ? <Cake className="h-4 w-4" aria-hidden /> : <PartyPopper className="h-4 w-4" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium text-fg">
          <span className="truncate">{entry.name}</span>
          {entry.source === 'ai' && <Badge tone="info">{t('AI')}</Badge>}
        </p>
        <p className="truncate text-xs text-subtle">{detail.join(' · ')}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <Badge tone={entry.daysAway === 0 ? 'success' : entry.daysAway < 7 ? 'brand' : 'neutral'}>{whenLabel(entry.daysAway)}</Badge>
        <span className="text-[11px] text-subtle">{dayMonth(entry.date)}</span>
      </div>
      <div className="flex shrink-0 items-center">
        <button type="button" onClick={onEdit} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-brand" aria-label={t('Edit {name}', { name: entry.name })}>
          <Pencil className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" onClick={onDelete} className="rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand" aria-label={t('Delete {name}', { name: entry.name })}>
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </li>
  )
}

function Group({ label, items, ...handlers }: { label: string; items: CelebrationEntry[]; onEdit: (e: CelebrationEntry) => void; onDelete: (e: CelebrationEntry) => void }) {
  if (!items.length) return null
  return (
    <div className="border-b border-border last:border-0">
      <h3 className="bg-surface-2 px-4 py-1.5 text-xs font-medium tracking-wide text-subtle uppercase">{label}</h3>
      <ul className="divide-y divide-border">
        {items.map((e) => (
          <EntryRow key={e.id} entry={e} onEdit={() => handlers.onEdit(e)} onDelete={() => handlers.onDelete(e)} />
        ))}
      </ul>
    </div>
  )
}

export function MyDates({ addRequest = 0 }: { addRequest?: number } = {}) {
  const { t } = useT()
  const { data, error, loading, reload } = useAsync(() => celebrationsApi.list(), [])
  const [form, setForm] = useState<{ entry?: CelebrationEntry; prefill?: Partial<CelebrationValues> } | null>(null)
  const [removing, setRemoving] = useState<CelebrationEntry>()
  const [deleting, setDeleting] = useState(false)

  const remove = async () => {
    if (!removing) return
    setDeleting(true)
    try {
      await celebrationsApi.remove(removing.id)
      toast({ kind: 'success', title: t('Removed {name}', { name: removing.name }) })
      setRemoving(undefined)
      await reload()
    } catch (e) {
      toast({ kind: 'error', title: t('Couldn’t delete'), body: (e as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  // The page header's "Add" button asks for the manual form by bumping this counter.
  useEffect(() => {
    if (addRequest > 0) setForm({})
  }, [addRequest])

  const groups = data ? groupEntries(data) : undefined
  const edit = (entry: CelebrationEntry) => setForm({ entry })
  return (
    <section aria-labelledby="my-dates-h" className="flex flex-col gap-3">
      <div>
        <h2 id="my-dates-h" className="text-base font-semibold text-fg">
          {t('My dates')}
        </h2>
        <p className="text-sm text-muted">{t('Birthdays and anniversaries you want to remember. Type or say them in any language, and you get a reminder on the day.')}</p>
      </div>
      <QuickAddCelebration onSaved={() => void reload()} onManual={(prefill) => setForm({ prefill })} />

      {error && !data ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !groups ? (
        <Skeleton className="h-40" />
      ) : data!.length === 0 ? (
        <Card>
          <EmptyState icon={<Cake className="h-6 w-6" aria-hidden />} title={t('No dates saved yet')} body={t('Add a birthday or anniversary above, by typing, speaking or the manual form.')} className="py-8" />
        </Card>
      ) : (
        <Card className={cn(loading && 'opacity-70')}>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <KindIcon kind="birthday" />
                {t('{count, plural, one {# saved date} other {# saved dates}}', { count: data!.length })}
              </span>
            }
            subtitle={t('Sorted by the next date')}
          />
          <Group label={t('Today')} items={groups.today} onEdit={edit} onDelete={setRemoving} />
          <Group label={t('This week')} items={groups.week} onEdit={edit} onDelete={setRemoving} />
          <Group label={t('Later')} items={groups.later} onEdit={edit} onDelete={setRemoving} />
        </Card>
      )}

      <CelebrationFormModal open={!!form} entry={form?.entry} prefill={form?.prefill} onClose={() => setForm(null)} onSaved={() => void reload()} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => !deleting && setRemoving(undefined)}
        onConfirm={() => void remove()}
        title={t('Delete this date?')}
        body={t('{name} will be removed from your list and you won’t get a reminder.', { name: removing?.name ?? '' })}
        confirmLabel={t('Delete')}
        danger
        loading={deleting}
      />
    </section>
  )
}
