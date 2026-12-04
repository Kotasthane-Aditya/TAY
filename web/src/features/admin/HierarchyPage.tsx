import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { PartyPopper, X } from 'lucide-react'
import type { Permission } from '@/types/models'
import { hierarchyApi, orgApi } from '@/api/services'
import { Card, ErrorState, PageHeader, Skeleton, Tabs } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { hasPermission, useAuthStore } from '@/store/authStore'
import { HierarchyTab } from './hierarchy/HierarchyTab'
import { JoinLinkTab } from './hierarchy/JoinLinkTab'
import { JoinRequestsTab } from './hierarchy/JoinRequestsTab'
import { useT } from '@/i18n'

type TabKey = 'hierarchy' | 'link' | 'requests'
const TAB_PERMS: Record<TabKey, Permission[]> = {
  hierarchy: ['role.manage', 'employee.manage'],
  link: ['employee.manage'],
  requests: ['employee.manage'],
}

/** Admin: post hierarchy, the shareable join link and the join-request approval queue. */
export default function HierarchyPage() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const [params, setParams] = useSearchParams()
  const canPeople = hasPermission(user, 'employee.manage')

  const { data, error, loading, reload, setData } = useAsync(async () => {
    const [designations, roles, invite, requests] = await Promise.all([
      hierarchyApi.list(),
      orgApi.roles(),
      canPeople ? hierarchyApi.invite() : Promise.resolve(undefined),
      canPeople ? hierarchyApi.joinRequests() : Promise.resolve([]),
    ])
    return { designations, roles, invite, requests }
  }, [canPeople])

  const tabs = useMemo(
    () =>
      (['hierarchy', 'link', 'requests'] as TabKey[])
        .filter((k) => hasPermission(user, TAB_PERMS[k]))
        .map((k) => ({
          value: k,
          label: { hierarchy: t('Hierarchy'), link: t('Join link'), requests: t('Join requests') }[k],
          count: k === 'requests' && data ? data.requests.length : undefined,
        })),
    [user, data, t],
  )
  const requested = params.get('tab') as TabKey | null
  const tab: TabKey = requested && tabs.some((x) => x.value === requested) ? requested : (tabs[0]?.value ?? 'hierarchy')
  const welcome = params.get('welcome') === '1'

  const setParam = (k: string, v?: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('Hierarchy & join link')} subtitle={t('Define your organisation’s posts, share a join link with employees and approve who gets in.')} />

      {welcome && (
        <div role="status" className="mb-5 flex items-start gap-3 rounded-[var(--radius-card)] border border-brand/30 bg-brand-soft p-4">
          <PartyPopper className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold text-fg">{t('Your company is set up.')}</p>
            <p className="mt-0.5 text-muted">{t('Share this link with your employees so they can join. Then add your posts on the Hierarchy tab so they can pick theirs.')}</p>
          </div>
          <button type="button" onClick={() => setParam('welcome')} className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-fg" aria-label={t('Dismiss welcome message')}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      <Tabs value={tab} onChange={(v) => setParam('tab', v)} tabs={tabs} />
      <div role="tabpanel" aria-label={tabs.find((x) => x.value === tab)?.label} className="pt-6">
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          <Card className="space-y-3 p-5" aria-busy="true">
            <span className="sr-only" role="status">
              {t('Loading')}</span>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </Card>
        ) : (
          <div className={loading ? 'opacity-70 transition-opacity' : undefined}>
            {tab === 'hierarchy' && <HierarchyTab designations={data.designations} roles={data.roles} onChanged={reload} />}
            {tab === 'link' && data.invite && <JoinLinkTab invite={data.invite} roles={data.roles} onInviteChange={(invite) => setData({ ...data, invite })} />}
            {tab === 'requests' && (
              <JoinRequestsTab requests={data.requests} designations={data.designations} roles={data.roles} invite={data.invite} onChanged={reload} onOpenLink={() => setParam('tab', 'link')} />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
