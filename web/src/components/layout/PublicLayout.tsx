import { Link, NavLink, Outlet } from 'react-router'
import { useAuthStore, homePathFor } from '@/store/authStore'
import { Button } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { TayLogo } from '@/components/brand/TayLogo'

const LINKS = [
  ['/about', 'About'],
  ['/contact', 'Contact'],
  ['/support', 'Support'],
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
]

export function PublicLayout() {
  const { status, user } = useAuthStore()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-6 px-4">
          <Link to="/" className="flex shrink-0 items-center" aria-label="tay.co.in home">
            <TayLogo size="md" />
          </Link>
          <nav className="hidden gap-1 md:flex">
            {LINKS.map(([to, label]) => (
              <NavLink key={to} to={to} className={({ isActive }) => cn('rounded-md px-3 py-1.5 text-sm', isActive ? 'bg-surface-2 text-fg' : 'text-muted hover:text-fg')}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto">
            {status === 'authenticated' ? (
              <Link to={homePathFor(user)}>
                <Button size="sm">Open app</Button>
              </Link>
            ) : (
              <Link to="/login">
                <Button size="sm">Sign in</Button>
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
              {label}
            </Link>
          ))}
        </nav>
        © {new Date().getFullYear()} Tablabs Technology Pvt. Ltd. · tay.co.in
      </footer>
    </div>
  )
}
