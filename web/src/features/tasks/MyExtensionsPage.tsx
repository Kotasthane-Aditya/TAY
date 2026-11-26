import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CloudOff, Hourglass } from 'lucide-react'
import type { ExtensionStatus } from '@/types/models'
import { extensionApi, type ExtensionWithTask } from '@/api/services'
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, Tabs } from '@/components/ui/primitives'
import { ExtensionStatusBadge } from '@/components/tasks/taskActions'
import { useAsync } from '@/hooks/useAsync'
import { fmtDate, fmtRelative } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { useSyncStore } from '@/store/syncStore'
import { useTaskStore } from '@/store/taskStore'
import { tx, useT } from '@/i18n'

type Filter = 'all' | ExtensionStatus
const NONE = { pending: tx('No pending requests'), approved: tx('No approved requests'), rejected: tx('No rejected requests') } as const

export default function MyExtensionsPage() {
  const { t } = useT()
  const revision = useTaskStore((s) => s.revision)
  const online = useSyncStore((s) => s.online)
  const person = useLookupStore((s) => s.person)
  const [filter, setFilter] = useState<Filter>('all')
  const { data, error, loading, reload } = useAsync(() => extensionApi.list({ mine: true }), [revision, online])

  const all = data ?? []
  const list = filter === 'all' ? all : all.filter((e) => e.status === filter)
  const count = (s: ExtensionStatus) => all.filter((e) => e.status === s).length

  let body: React.ReactNode
  if (!online && !data) body = <EmptyState icon={<CloudOff className="h-5 w-5" />} title={t('You’re offline')} body={t('Extension requests load when you reconnect. Requests you make offline are queued and sent automatically.')} />
  else if (error && !data) body = <ErrorState error={error} onRetry={reload} />
  else if (loading && !data)
    body = (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
    )
  else if (!list.length)
    body = (
      <EmptyState
        icon={<Hourglass className="h-5 w-5" />}
        title={filter === 'all' ? t('No extension requests yet') : t(NONE[filter])}
        body={t('When a deadline set by your manager isn’t realistic, open the task and choose “Request extension”.')}
      />
    )
  else
    body = (
      <>
        {/* Desktop table */}
        <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface lg:block">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('My extension requests')}</caption>
            <thead className="border-b border-border bg-surface-2 text-left text-xs font-medium tracking-wide text-subtle uppercase">
              <tr>
                <th scope="col" className="px-4 py-2.5">{t('Task')}</th>
                <th scope="col" className="px-4 py-2.5">{t('Deadline')}</th>
                <th scope="col" className="px-4 py-2.5">{t('Reason')}</th>
                <th scope="col" className="px-4 py-2.5">{t('Status')}</th>
                <th scope="col" className="px-4 py-2.5">{t('Decision')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="max-w-xs px-4 py-3">
                    <TaskLink e={e} />
                    <p className="text-xs text-subtle">{t('Requested {when}', { when: fmtRelative(e.createdAt) })}</p>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <Deadlines e={e} />
                  </td>
                  <td className="max-w-xs px-4 py-3 text-muted">{e.reason}</td>
                  <td className="px-4 py-3">
                    <ExtensionStatusBadge status={e.status} />
                  </td>
                  <td className="max-w-xs px-4 py-3 text-xs text-muted">
                    {e.decidedAt ? (
                      <>
                        <p>
                          {person(e.decidedBy)?.name ?? t('Manager')} · {fmtDate(e.decidedAt, true)}
                        </p>
                        {e.decisionNote && <p className="mt-0.5 text-fg">“{e.decisionNote}”</p>}
                      </>
                    ) : (
                      <span className="text-subtle">{t('Awaiting decision')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <ul className="space-y-3 lg:hidden">
          {list.map((e) => (
            <li key={e.id}>
              <Card className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <TaskLink e={e} />
                    <p className="text-xs text-subtle">{t('Requested {when}', { when: fmtRelative(e.createdAt) })}</p>
                  </div>
                  <ExtensionStatusBadge status={e.status} />
                </div>
                <Deadlines e={e} />
                <p className="text-sm text-muted">“{e.reason}”</p>
                {e.decidedAt && (
                  <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
                    {(e.status === 'approved' ? t('Approved by {name}', { name: person(e.decidedBy)?.name ?? t('manager') }) : t('Rejected by {name}', { name: person(e.decidedBy)?.name ?? t('manager') }))} · {fmtDate(e.decidedAt, true)}
                    {e.decisionNote && <span className="mt-0.5 block text-fg">“{e.decisionNote}”</span>}
                  </p>
                )}
              </Card>
            </li>
          ))}
        </ul>
      </>
    )

  return (
    <div>
      <PageHeader title={t('My extension requests')} subtitle={t('Requests for more time on tasks assigned to you.')} />
      <div className="mb-4">
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: 'all', label: t('All'), count: data ? all.length : undefined },
            { value: 'pending', label: t('Pending'), count: data ? count('pending') : undefined },
            { value: 'approved', label: t('Approved'), count: data ? count('approved') : undefined },
            { value: 'rejected', label: t('Rejected'), count: data ? count('rejected') : undefined },
          ]}
        />
      </div>
      <div role="tabpanel">{body}</div>
    </div>
  )
}

function TaskLink({ e }: { e: ExtensionWithTask }) {
  return (
    <Link to={`/app/tasks/${e.task.id}`} className="font-medium text-fg hover:text-brand hover:underline">
      {e.task.number && <span className="mr-1 text-xs font-semibold text-subtle">{e.task.number}</span>}
      {e.task.title}
    </Link>
  )
}

function Deadlines({ e }: { e: ExtensionWithTask }) {
  const { t } = useT()
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-sm">
      <span className="text-muted">
        <span className="sr-only">{t('Current deadline:')}</span>
        {fmtDate(e.currentDueAt, true)}
      </span>
      <ArrowRight className="h-3.5 w-3.5 text-subtle" aria-hidden />
      <span className="font-medium text-fg">
        <span className="sr-only">{t('Requested:')}</span>
        {fmtDate(e.requestedDueAt, true)}
      </span>
    </p>
  )
}
