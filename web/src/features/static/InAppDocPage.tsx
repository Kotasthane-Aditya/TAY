import { Link, useParams } from 'react-router'
import { PageHeader } from '@/components/ui/primitives'
import { dashboardPathFor, useAuthStore } from '@/store/authStore'
import { cn } from '@/lib/format'
import { DOCS, isDocKey, NotFoundContent } from './content'
import { useT, tx } from '@/i18n'

const ORDER = ['about', 'support', 'contact', 'terms', 'privacy'] as const
// Short names for the in-page tabs.
const TAB_LABEL = { about: tx('About'), support: tx('Support center'), contact: tx('Contact us'), terms: tx('Terms of Use'), privacy: tx('Privacy Policy') } as const

export default function InAppDocPage() {
  const { t } = useT()
  const { doc } = useParams()
  const user = useAuthStore((s) => s.user)
  if (!isDocKey(doc)) return <NotFoundContent homeTo={dashboardPathFor(user)} homeLabel={t('Back to dashboard')} />
  const { title, subtitle, Component } = DOCS[doc]
  return (
    <div>
      <PageHeader title={t(title)} subtitle={t(subtitle)} breadcrumb={t('Help & legal')} />
      <nav aria-label={t('Help pages')} className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-border">
        {ORDER.map((k) => {
          const Icon = DOCS[k].icon
          const active = k === doc
          return (
            <Link
              key={k}
              to={`/app/help/${k}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                active ? 'border-brand text-fg' : 'border-transparent text-muted hover:text-fg',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {t(TAB_LABEL[k])}
            </Link>
          )
        })}
      </nav>
      <Component inApp />
    </div>
  )
}
