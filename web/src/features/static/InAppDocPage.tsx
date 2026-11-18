import { Link, useParams } from 'react-router'
import { PageHeader } from '@/components/ui/primitives'
import { homePathFor, useAuthStore } from '@/store/authStore'
import { cn } from '@/lib/format'
import { DOCS, isDocKey, NotFoundContent } from './content'

const ORDER = ['about', 'support', 'contact', 'terms', 'privacy'] as const

export default function InAppDocPage() {
  const { doc } = useParams()
  const user = useAuthStore((s) => s.user)
  if (!isDocKey(doc)) return <NotFoundContent homeTo={homePathFor(user)} homeLabel="Back to dashboard" />
  const { title, subtitle, Component } = DOCS[doc]
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} breadcrumb="Help & legal" />
      <nav aria-label="Help pages" className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-border">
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
              {DOCS[k].title.replace(' tay.co.in', '')}
            </Link>
          )
        })}
      </nav>
      <Component inApp />
    </div>
  )
}
