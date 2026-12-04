import { useState } from 'react'
import { AlertTriangle, Copy, Link2, ListTree, RefreshCcw, Share2, ShieldCheck, UserPlus } from 'lucide-react'
import type { OrgInvite, Permission, RoleDef } from '@/types/models'
import type { UpdateInviteRequest } from '@/api/contracts'
import { hierarchyApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, Select, Switch } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/Modal'
import { fmtDate } from '@/lib/format'
import { joinUrl } from '@/lib/hierarchy'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/uiStore'
import { errorMessage } from '../shared'
import { useT, tx } from '@/i18n'
import { rich } from '@/lib/rich'

/** Roles with any of these can't be handed out automatically by the link. */
const ADMIN_LIKE: Permission[] = ['employee.manage', 'role.manage', 'org.manage']

const STEPS = [
  { icon: Link2, title: tx('Share the link'), body: tx('Send it by email or chat, print it, or read it out at a team meeting.') },
  { icon: ListTree, title: tx('Employees join'), body: tx('They create an account and pick their post from your hierarchy (or suggest a new one).') },
  { icon: ShieldCheck, title: tx('You approve'), body: tx('Review each request and confirm their access role. Turn approval off to admit people directly.') },
]

export function JoinLinkTab({ invite, roles, onInviteChange }: { invite: OrgInvite; roles: RoleDef[]; onInviteChange: (i: OrgInvite) => void }) {
  const { t } = useT()
  const org = useAuthStore((s) => s.organization)
  const [saving, setSaving] = useState<keyof UpdateInviteRequest>()
  const [confirmRegen, setConfirmRegen] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const url = joinUrl(invite.token)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const safeRoles = roles.filter((r) => !r.permissions.some((p) => ADMIN_LIKE.includes(p)))
  const defaultRole = roles.find((r) => r.id === invite.defaultAccessRoleId)

  async function patch(b: UpdateInviteRequest, success: string) {
    const key = Object.keys(b)[0] as keyof UpdateInviteRequest
    setSaving(key)
    const before = invite
    onInviteChange({ ...invite, ...b }) // optimistic
    try {
      onInviteChange(await hierarchyApi.updateInvite(b))
      toast({ kind: 'success', title: success })
    } catch (e) {
      onInviteChange(before)
      toast({ kind: 'error', title: t('Could not update the join link'), body: errorMessage(e) })
    } finally {
      setSaving(undefined)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast({ kind: 'success', title: t('Link copied'), body: t('Paste it into an email or chat to share it.') })
    } catch {
      toast({ kind: 'error', title: t('Couldn’t copy automatically'), body: t('Select the link and copy it manually.') })
    }
  }

  async function share() {
    try {
      const app = org?.branding.appName || 'tay.co.in'
      await navigator.share({
        title: org?.name ? t('Join {org}', { org: org.name }) : t('Join our workspace'),
        text: org?.name ? t('Join {org} on {app}:', { org: org.name, app }) : t('Join us on {app}:', { app }),
        url,
      })
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast({ kind: 'error', title: t('Sharing failed'), body: t('Copy the link instead.') })
    }
  }

  async function regenerate() {
    setRegenerating(true)
    try {
      onInviteChange(await hierarchyApi.regenerateInvite())
      toast({ kind: 'success', title: t('New join link created'), body: t('The old link no longer works.') })
      setConfirmRegen(false)
    } catch (e) {
      toast({ kind: 'error', title: t('Could not create a new link'), body: errorMessage(e) })
    } finally {
      setRegenerating(false)
    }
  }

  return (
    <div className="space-y-5">
      <ol className="grid gap-3 sm:grid-cols-3" aria-label={t('How the join link works')}>
        {STEPS.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="flex gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-strong" aria-hidden>
              {i + 1}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-fg">
                <Icon className="h-4 w-4 text-subtle" aria-hidden />
                {t(title)}
              </span>
              <span className="mt-0.5 block text-xs text-muted">{t(body)}</span>
            </span>
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader
          title={t('Company join link')}
          subtitle={t('Anyone with this link can ask to join your organisation.')}
          action={invite.enabled ? <Badge tone="success">{t('Active')}</Badge> : <Badge tone="danger">{t('Turned off')}</Badge>}
        />
        <div className="space-y-4 px-5 py-5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="join-url" className="sr-only">
              {t('Join link')}</label>
            <input
              id="join-url"
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
              className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 font-mono text-sm text-fg focus:border-brand focus:ring-2 focus:ring-brand-soft focus:outline-none"
            />
            <div className="flex gap-2">
              <Button className="flex-1 sm:flex-none" icon={<Copy className="h-4 w-4" aria-hidden />} onClick={copy}>
                {t('Copy')}</Button>
              {canShare && (
                <Button className="flex-1 sm:flex-none" variant="secondary" icon={<Share2 className="h-4 w-4" aria-hidden />} onClick={share}>
                  {t('Share')}</Button>
              )}
            </div>
          </div>
          {!invite.enabled && (
            <p className="flex items-start gap-1.5 text-sm text-danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {t('The link is turned off. People who open it see an “invalid link” page.')}
            </p>
          )}
          <p className="text-xs text-subtle">
            {t('{count, plural, one {Used # time} other {Used # times}} · Created {date}', { count: invite.uses, date: fmtDate(invite.createdAt) })}
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('Link settings')} subtitle={t('Changes apply immediately to the current link.')} />
        <div className="divide-y divide-border px-5">
          <div className="py-4">
            <Switch
              checked={invite.enabled}
              disabled={saving === 'enabled'}
              onChange={(v) => patch({ enabled: v }, v ? t('Join link turned on') : t('Join link turned off'))}
              label={t('Link enabled')}
              description={t('Turn off to stop new people joining. Pending requests stay in the queue.')}
            />
          </div>
          <div className="space-y-3 py-4">
            <Switch
              checked={invite.requiresApproval}
              disabled={saving === 'requiresApproval'}
              onChange={(v) => patch({ requiresApproval: v }, v ? t('Approval required') : t('Approval turned off'))}
              label={t('Require approval')}
              description={t('New joiners wait in Join requests and get no access until you approve them.')}
            />
            {!invite.requiresApproval && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <p>
                  {rich(t('Anyone with the link joins immediately with the {role} role and can see your organisation’s people and tasks assigned to them. Only share it with people you trust.'), {
                    role: <strong>{defaultRole ? (defaultRole.system ? t(defaultRole.name) : defaultRole.name) : t('default')}</strong>,
                  })}
                </p>
              </div>
            )}
          </div>
          <div className="py-4">
            <Switch
              checked={invite.allowNewDesignations}
              disabled={saving === 'allowNewDesignations'}
              onChange={(v) => patch({ allowNewDesignations: v }, v ? t('Joiners can suggest new posts') : t('New posts turned off'))}
              label={t('Allow new posts')}
              description={t('Let people add their post if it isn’t listed. New posts wait for your review before others can pick them.')}
            />
          </div>
          <div className="py-4">
            <Select
              label={t('Default access role')}
              value={invite.defaultAccessRoleId}
              disabled={saving === 'defaultAccessRoleId'}
              onChange={(e) => patch({ defaultAccessRoleId: e.target.value }, t('Default role updated'))}
              options={safeRoles.map((r) => ({ value: r.id, label: r.system ? t(r.name) : r.name }))}
              placeholder={safeRoles.some((r) => r.id === invite.defaultAccessRoleId) ? undefined : t('Select a role')}
              hint={t('Given to people admitted without approval, and pre-selected when you approve someone whose post has no mapped role. Roles with admin permissions aren’t offered.')}
              wrapperClassName="max-w-md"
            />
          </div>
        </div>
      </Card>

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-fg">{t('Create a new link')}</p>
          <p className="mt-0.5 text-xs text-muted">{t('If the link was shared with the wrong people, replace it. The current link stops working straight away.')}</p>
        </div>
        <Button variant="outline" icon={<RefreshCcw className="h-4 w-4" aria-hidden />} onClick={() => setConfirmRegen(true)}>
          {t('Regenerate link')}</Button>
      </Card>

      <p className="flex items-center gap-1.5 text-xs text-subtle">
        <UserPlus className="h-3.5 w-3.5" aria-hidden /> {t('You can still add people directly from Employees.')}
      </p>

      <ConfirmDialog
        open={confirmRegen}
        onClose={() => setConfirmRegen(false)}
        onConfirm={regenerate}
        loading={regenerating}
        danger
        title={t('Regenerate the join link?')}
        confirmLabel={t('Regenerate')}
        body={t('The old link stops working immediately. Anyone who hasn’t joined yet will need the new link. Pending requests aren’t affected.')}
      />
    </div>
  )
}
