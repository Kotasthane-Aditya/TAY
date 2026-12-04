import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, UsersRound } from 'lucide-react'
import type { Team } from '@/types/models'
import { orgApi } from '@/api/services'
import { Avatar, AvatarStack, Button, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton } from '@/components/ui/primitives'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { useAsync } from '@/hooks/useAsync'
import { useLookupStore } from '@/store/lookupStore'
import { toast } from '@/store/uiStore'
import { PeoplePicker } from './components/PeoplePicker'
import { errorFields, errorMessage } from './shared'
import { useT } from '@/i18n'

export default function TeamsPage() {
  const { t } = useT()
  const { data, error, loading, reload } = useAsync(() => orgApi.teams(), [])
  const { people, load } = useLookupStore()
  const [editing, setEditing] = useState<Team | 'new'>()
  const [deleting, setDeleting] = useState<Team>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void load()
  }, [load])

  const after = () => {
    void reload()
    void load(true)
  }

  async function remove() {
    if (!deleting) return
    setBusy(true)
    try {
      await orgApi.deleteTeam(deleting.id)
      toast({ kind: 'success', title: t('Team "{name}" deleted', { name: deleting.name }) })
      setDeleting(undefined)
      after()
    } catch (e) {
      toast({ kind: 'error', title: t('Could not delete team'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={t('Teams')}
        subtitle={t('Group people so you can assign work to a whole team at once')}
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
            {t('New team')}</Button>
        }
      />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : !data?.length ? (
        <Card>
          <EmptyState
            icon={<UsersRound className="h-5 w-5" />}
            title={t('No teams yet')}
            body={t('Create a team to quickly assign tasks to a group of people.')}
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
                {t('New team')}</Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((team) => {
            const members = team.memberIds.map((id) => people.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p)
            return (
              <Card key={team.id} className="flex flex-col">
                <div className="flex items-start justify-between gap-3 p-5 pb-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold text-fg">{team.name}</h2>
                    <p className="text-xs text-subtle">
                      {t('{count, plural, one {# member} other {# members}}', { count: team.memberIds.length })}
                    </p>
                  </div>
                  <AvatarStack people={members.map((m) => ({ name: m.name, color: m.avatarColor }))} max={4} />
                </div>
                <ul className="flex flex-1 flex-col gap-2 px-5 pb-4">
                  {members.slice(0, 6).map((m) => (
                    <li key={m.id} className="flex items-center gap-2 text-sm">
                      <Avatar name={m.name} color={m.avatarColor} size={22} />
                      <span className="truncate text-fg">{m.name}</span>
                      {!m.active && <span className="text-xs text-danger">{t('(deactivated)')}</span>}
                    </li>
                  ))}
                  {members.length > 6 && <li className="text-xs text-subtle">{t('+{count} more', { count: members.length - 6 })}</li>}
                  {members.length === 0 && <li className="text-sm text-muted">{t('No members yet.')}</li>}
                </ul>
                <div className="flex justify-end gap-1 border-t border-border px-3 py-2">
                  <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(team)}>
                    {t('Edit')}</Button>
                  <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(team)} className="hover:text-danger">
                    {t('Delete')}</Button>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <TeamModal
        target={editing}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined)
          after()
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        onConfirm={remove}
        loading={busy}
        danger
        title={t('Delete team "{name}"?', { name: deleting?.name })}
        body={t('Members keep their accounts and tasks. Tasks previously assigned to this team stay assigned to the same people.')}
        confirmLabel={t('Delete team')}
      />
    </div>
  )
}

function TeamModal({ target, onClose, onSaved }: { target?: Team | 'new'; onClose: () => void; onSaved: () => void }) {
  const { t } = useT()
  const isNew = target === 'new'
  const [name, setName] = useState('')
  const [members, setMembers] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!target) return
    setErrors({})
    setName(target === 'new' ? '' : target.name)
    setMembers(target === 'new' ? [] : target.memberIds)
  }, [target])

  async function save() {
    if (!name.trim()) return setErrors({ name: t('Name is required') })
    setBusy(true)
    try {
      const body = { name: name.trim(), memberIds: members }
      if (isNew) await orgApi.createTeam(body)
      else if (target) await orgApi.updateTeam(target.id, body)
      toast({ kind: 'success', title: isNew ? t('Team created') : t('Team updated') })
      onSaved()
    } catch (e) {
      setErrors(errorFields(e))
      toast({ kind: 'error', title: t('Could not save team'), body: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={isNew ? t('New team') : t('Edit team')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}</Button>
          <Button loading={busy} onClick={save}>
            {isNew ? t('Create team') : t('Save changes')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label={t('Team name')}
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setErrors({})
          }}
          error={errors.name}
          placeholder={t('e.g. People Ops')}
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-fg">{t('Members')}</span>
          <PeoplePicker selected={members} onChange={setMembers} label={t('Members')} />
          {errors.memberIds && <p className="text-xs text-danger">{errors.memberIds}</p>}
        </div>
      </div>
    </Modal>
  )
}
