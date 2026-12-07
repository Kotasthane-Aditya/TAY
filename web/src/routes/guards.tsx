import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { ShieldOff } from 'lucide-react'
import type { AccountType, Permission } from '@/types/models'
import { dashboardPathFor, hasPermission, homePathFor, useAuthStore } from '@/store/authStore'
import { Button, EmptyState, PageLoader } from '@/components/ui/primitives'
import { Link } from 'react-router'
import { useT } from '@/i18n'

/** Signed-in users only. Preserves the target so login can return to it. */
export function RequireAuth() {
  const status = useAuthStore((s) => s.status)
  const location = useLocation()
  if (status === 'booting') return <PageLoader />
  if (status === 'anonymous') return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return <Outlet />
}

/** Users who haven't picked Individual/Business are sent to onboarding first. */
export function RequireOnboarded() {
  const user = useAuthStore((s) => s.user)
  if (user && !user.onboarded) return <Navigate to="/onboarding" replace />
  return <Outlet />
}

/** Already-onboarded users can't run onboarding again (it would create a second org). */
export function RequireNotOnboarded({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const next = useAuthStore((s) => s.afterOnboardingPath)
  if (user?.onboarded) return <Navigate to={next ?? homePathFor(user)} replace />
  return <>{children}</>
}

/** Login/registration pages bounce signed-in users to their home. */
export function GuestOnly() {
  const { status, user } = useAuthStore()
  if (status === 'booting') return <PageLoader />
  if (status === 'authenticated') return <Navigate to={homePathFor(user)} replace />
  return <Outlet />
}

/**
 * Role/permission gate. `perms` is any-of. The backend enforces the same rules;
 * this only keeps users away from screens they cannot use.
 */
export function RequirePermission({ perms, accountType, children }: { perms?: Permission[]; accountType?: AccountType; children?: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const allowed = !!user && (!accountType || user.accountType === accountType) && (!perms || hasPermission(user, perms))
  if (!allowed) return <Forbidden />
  return children ? <>{children}</> : <Outlet />
}

export function Forbidden() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  return (
    <EmptyState
      className="py-24"
      icon={<ShieldOff className="h-6 w-6" />}
      title={t('You don’t have access to this page')}
      body={t('Your role doesn’t include the permission needed here. Ask your administrator if you think this is a mistake.')}
      action={
        <Link to={dashboardPathFor(user)}>
          <Button variant="secondary">{t('Go to my dashboard')}</Button>
        </Link>
      }
    />
  )
}

/** `/` decides where to go based on auth state. */
export function HomeRedirect() {
  const { status, user } = useAuthStore()
  if (status === 'booting') return <PageLoader />
  return <Navigate to={status === 'authenticated' ? homePathFor(user) : '/login'} replace />
}

/** Old links (e.g. `/app/expenses`) keep working: redirect to the canonical path, keeping any query string / hash. */
export function RedirectTo({ to }: { to: string }) {
  const { search, hash } = useLocation()
  return <Navigate to={`${to}${search}${hash}`} replace />
}
