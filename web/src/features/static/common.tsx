import type { ReactNode } from 'react'
import { cn } from '@/lib/format'
import { tx } from '@/i18n'

export const COMPANY = {
  name: 'Tablabs Technology Pvt. Ltd.',
  product: 'tay.co.in',
  city: 'Ahmednagar, Maharashtra, India',
  website: 'tay.co.in',
  websiteUrl: 'https://tay.co.in',
  supportEmail: 'support@tay.co.in',
  privacyEmail: 'privacy@tay.co.in',
  legalEmail: 'legal@tay.co.in',
  phone: '+91 241 000 0000',
  hours: tx('Monday – Saturday, 10:00 AM – 7:00 PM IST'),
}

export type DocKey = 'about' | 'terms' | 'privacy' | 'support' | 'contact'

/** Content components render inside both the public layout and the app shell. */
export interface DocProps {
  inApp?: boolean
}

export function docHref(doc: DocKey, inApp?: boolean) {
  return inApp ? `/app/help/${doc}` : `/${doc}`
}

/** Hero used on public pages (in-app pages use PageHeader instead). */
export function PublicHero({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: ReactNode }) {
  return (
    <header className="mb-10 max-w-3xl">
      {eyebrow && <p className="mb-2 text-xs font-semibold tracking-wider text-brand-strong uppercase">{eyebrow}</p>}
      <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{title}</h1>
      {subtitle && <p className="mt-3 text-base text-muted">{subtitle}</p>}
    </header>
  )
}

export function Section({ title, children, className, id }: { title: string; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('scroll-mt-24', className)} aria-labelledby={id ? `${id}-h` : undefined}>
      <h2 id={id ? `${id}-h` : undefined} className="mb-4 text-lg font-semibold text-fg">
        {title}
      </h2>
      {children}
    </section>
  )
}
