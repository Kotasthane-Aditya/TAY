import { Link, NavLink, Outlet } from 'react-router'
import { useAuthStore, homePathFor } from '@/store/authStore'
import { Button } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { TayLogo } from '@/components/brand/TayLogo'
import { useT, tx } from '@/i18n'
import { COMPANY } from '@/features/static/common'

const LINKS = [
  ['/about', tx('About')],
  ['/contact', tx('Contact')],
  ['/support', tx('Support')],
  ['/terms', tx('Terms')],
  ['/privacy', tx('Privacy')],
]

export function PublicLayout() {
  const { t } = useT()
  const copyright = `© ${new Date().getFullYear()} ${COMPANY.name} · tay.co.in`
  const { status, user } = useAuthStore()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-6 px-4">
          <Link to="/" className="flex shrink-0 items-center" aria-label={t('tay.co.in home')}>
            <TayLogo size="md" />
          </Link>
          <nav className="hidden gap-1 md:flex">
            {LINKS.map(([to, label]) => (
              <NavLink key={to} to={to} className={({ isActive }) => cn('rounded-md px-3 py-1.5 text-sm', isActive ? 'bg-surface-2 text-fg' : 'text-muted hover:text-fg')}>
                {t(label)}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto">
            {status === 'authenticated' ? (
              <Link to={homePathFor(user)}>
                <Button size="sm">{t('Open app')}</Button>
              </Link>
            ) : (
              <Link to="/login">
                <Button size="sm">{t('Sign in')}</Button>
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        <Outlet />
      </main>
      <footer className="border-t border-border py-6 text-center text-xs text-subtle">
        <nav className="mb-2 flex flex-wrap justify-center gap-4 md:hidden">
          {LINKS.map(([to, label]) => (
            <Link key={to} to={to}>
              {t(label)}
            </Link>
          ))}
        </nav>
        {copyright}
      </footer>
    </div>
  )
}
