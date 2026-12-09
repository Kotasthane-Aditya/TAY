import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Bell, ChevronDown, ChevronsLeft, CloudOff, LogOut, Menu, Mic, Moon, Plus, RefreshCw, Search, Sun, SunMoon, X } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { useUiStore, type ThemePref } from '@/store/uiStore'
import { selectConflicts, selectPendingCount, selectReviewDrafts, useSyncStore } from '@/store/syncStore'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { notificationApi, extensionApi, hierarchyApi } from '@/api/services'
import { ALL_WORKSPACE_ITEMS, MOBILE_TABS, navFor, type NavItem, type NavSection } from '@/routes/nav'
import { Avatar, Button } from '@/components/ui/primitives'
import { cn } from '@/lib/format'
import { PRODUCT_NAME, TayMark, TayWordmark } from '@/components/brand/TayLogo'
import { env } from '@/config/env'
import { useT } from '@/i18n'
import { contactOf } from '@/lib/loginIdentifier'

function useBadges() {
  const user = useAuthStore((s) => s.user)
  const revision = useTaskStore((s) => s.revision)
  const online = useSyncStore((s) => s.online)
  const [counts, setCounts] = useState({ notifications: 0, extensions: 0, joinRequests: 0 })
  const location = useLocation()
  // New notifications arrive from the server at any time: re-check every minute while the tab is visible and whenever it
  // regains focus (the badge used to refresh only when you navigated).
  const [pulse, setPulse] = useState(0)
  useEffect(() => {
    if (!online || !user) return
    const bump = () => document.visibilityState === 'visible' && setPulse((n) => n + 1)
    const timer = window.setInterval(bump, 60_000)
    document.addEventListener('visibilitychange', bump)
    window.addEventListener('focus', bump)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', bump)
      window.removeEventListener('focus', bump)
    }
  }, [online, user])
  useEffect(() => {
    if (!online || !user) return
    let alive = true
    void (async () => {
      try {
        const [n, e, j] = await Promise.all([
          notificationApi.list(),
          user.permissions.includes('extension.approve') ? extensionApi.list({ status: ['pending'] }) : Promise.resolve([]),
          user.orgId && user.permissions.includes('employee.manage') ? hierarchyApi.joinRequests().catch(() => []) : Promise.resolve([]),
        ])
        if (alive) setCounts({ notifications: n.filter((x) => !x.read).length, extensions: e.length, joinRequests: j.length })
      } catch {
        /* badges are best effort */
      }
    })()
    return () => {
      alive = false
    }
  }, [user, online, revision, location.pathname, pulse])
  const sync = useSyncStore((s) => selectPendingCount(s) + selectConflicts(s).length + selectReviewDrafts(s).length)
  return { ...counts, sync }
}

function NavEntry({ item, collapsed, badge, onNavigate }: { item: NavItem; collapsed: boolean; badge?: number; onNavigate?: () => void }) {
  const { t } = useT()
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      title={collapsed ? t(item.label) : undefined}
      className={({ isActive }) =>
        cn('group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-brand-soft text-brand-strong' : 'text-muted hover:bg-surface-2 hover:text-fg', collapsed && 'justify-center px-2')
      }
    >
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
      {!collapsed && <span className="flex-1 truncate">{t(item.label)}</span>}
      {!!badge && <span className={cn('rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-fg', collapsed && 'absolute ml-6 -mt-5')}>{badge > 99 ? '99+' : badge}</span>}
    </NavLink>
  )
}

function NavGroup({ item, collapsed, badges, onNavigate }: { item: NavItem; collapsed: boolean; badges: Record<string, number>; onNavigate?: () => void }) {
  const { t } = useT()
  const { pathname } = useLocation()
  const children = item.children ?? []
  const childActive = children.some((c) => (c.end ? pathname === c.to : pathname === c.to || pathname.startsWith(c.to + '/')))
  const [open, setOpen] = useState(childActive)
  useEffect(() => {
    if (childActive) setOpen(true)
  }, [childActive])
  const Icon = item.icon
  const hidden = children.reduce((n, c) => n + (c.badgeKey ? badges[c.badgeKey] || 0 : 0), 0)
  if (collapsed) {
    return (
      <>
        <NavEntry item={{ ...item, children: undefined }} collapsed badge={undefined} onNavigate={onNavigate} />
        {children.map((c) => (
          <NavEntry key={c.to} item={c} collapsed badge={c.badgeKey ? badges[c.badgeKey] : undefined} onNavigate={onNavigate} />
        ))}
      </>
    )
  }
  return (
    <div>
      <div className="flex items-center gap-0.5">
        <NavLink
          to={item.to}
          onClick={() => {
            setOpen(true)
            onNavigate?.()
          }}
          className={({ isActive }) => cn('flex flex-1 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-brand-soft text-brand-strong' : 'text-muted hover:bg-surface-2 hover:text-fg')}
        >
          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
          <span className="flex-1 truncate">{t(item.label)}</span>
          {!open && hidden > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-fg">{hidden > 99 ? '99+' : hidden}</span>}
        </NavLink>
        {children.length > 0 && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? t('Collapse') : t('More')} className="rounded-lg p-2 text-subtle hover:bg-surface-2 hover:text-fg">
            <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
          </button>
        )}
      </div>
      {open && children.length > 0 && (
        <div className="mt-0.5 ml-4 space-y-0.5 border-l border-border pl-2">
          {children.map((c) => (
            <NavEntry key={c.to} item={c} collapsed={false} badge={c.badgeKey ? badges[c.badgeKey] : undefined} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </div>
  )
}

/** A titled section whose header opens and closes it (Organisation, Setup). Opens by itself when one of its pages is showing. */
function NavSectionDropdown({ section, badges, onNavigate }: { section: NavSection; badges: Record<string, number>; onNavigate?: () => void }) {
  const { t } = useT()
  const { pathname } = useLocation()
  const active = section.items.some((i) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(i.to + '/')))
  const [open, setOpen] = useState(active)
  useEffect(() => {
    if (active) setOpen(true)
  }, [active])
  const hidden = section.items.reduce((n, i) => n + (i.badgeKey ? badges[i.badgeKey] || 0 : 0), 0)
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="mb-1.5 flex w-full items-center gap-2 rounded-lg px-3 py-1 text-[11px] font-semibold tracking-wider text-subtle uppercase hover:text-fg"
      >
        <span className="flex-1 text-left">{t(section.title ?? '')}</span>
        {!open && hidden > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-fg normal-case">{hidden > 99 ? '99+' : hidden}</span>}
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="space-y-0.5">
          {section.items.map((item) => (
            <NavEntry key={item.to} item={item} collapsed={false} badge={item.badgeKey ? badges[item.badgeKey] : undefined} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </div>
  )
}

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const org = useAuthStore((s) => s.organization)
  const collapsedPref = useUiStore((s) => s.sidebarCollapsed)
  const toggle = useUiStore((s) => s.toggleSidebar)
  const badges = useBadges()
  const sections = navFor(user)
  const collapsed = collapsedPref && !mobileOpen
  const appName = org?.branding.appName || PRODUCT_NAME

  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        aria-label={t('Main navigation')}
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-surface transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          collapsed ? 'w-[72px]' : 'w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className={cn('flex h-16 items-center gap-2.5 border-b border-border px-4', collapsed && 'justify-center px-2')}>
          {org?.branding.logoDataUrl ? (
            <img src={org.branding.logoDataUrl} alt="" className="h-8 w-8 rounded-lg object-contain" />
          ) : (
            <TayMark size={32} />
          )}
          {!collapsed && (
            <div className="min-w-0 flex-1">
              {org ? <p className="truncate text-sm font-semibold text-fg">{appName}</p> : <TayWordmark className="block truncate pb-0.5 text-[15px]" />}
              <p className="truncate text-xs text-subtle">{org ? org.name : t('Personal workspace')}</p>
            </div>
          )}
          <button onClick={onClose} className="rounded-md p-1 text-subtle lg:hidden" aria-label={t('Close navigation')}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-3">
          <Link to="/app/capture" onClick={onClose}>
            <Button className="w-full" icon={<Mic className="h-4 w-4" />} size={collapsed ? 'icon' : 'md'} aria-label={t('Capture a task by voice')}>
              {!collapsed && t('Capture task')}
            </Button>
          </Link>
        </div>

        <nav className="scroll-thin flex-1 space-y-5 overflow-y-auto px-3 pb-4">
          {sections.map((s, i) =>
            s.collapsible && !collapsed ? (
              <NavSectionDropdown key={i} section={s} badges={badges} onNavigate={onClose} />
            ) : (
            <div key={i}>
              {s.title && !collapsed && <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-subtle uppercase">{t(s.title)}</p>}
              <div className="space-y-0.5">
                {s.items.map((item) =>
                  item.children ? (
                    <NavGroup key={item.to} item={item} collapsed={collapsed} badges={badges} onNavigate={onClose} />
                  ) : (
                    <NavEntry key={item.to} item={item} collapsed={collapsed} badge={item.badgeKey ? badges[item.badgeKey] : undefined} onNavigate={onClose} />
                  ),
                )}
              </div>
            </div>
            ),
          )}
        </nav>

        <button onClick={toggle} className="hidden items-center gap-2 border-t border-border px-5 py-3 text-xs text-subtle hover:text-fg lg:flex" aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}>
          <ChevronsLeft className={cn('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
          {!collapsed && t('Collapse')}
        </button>
      </aside>
    </>
  )
}

function ThemeToggle() {
  const { t } = useT()
  const theme = useUiStore((s) => s.theme)
  const setTheme = useUiStore((s) => s.setTheme)
  const next: Record<ThemePref, ThemePref> = { light: 'dark', dark: 'system', system: 'light' }
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : SunMoon
  const name: Record<ThemePref, string> = { light: t('Light'), dark: t('Dark'), system: t('System') }
  return (
    <Button variant="ghost" size="icon" onClick={() => setTheme(next[theme])} aria-label={t('Theme: {theme}. Switch to {next}', { theme: name[theme], next: name[next[theme]] })} title={t('Theme: {theme}', { theme: name[theme] })}>
      <Icon className="h-5 w-5" />
    </Button>
  )
}

function SyncIndicator() {
  const { t } = useT()
  const online = useSyncStore((s) => s.online)
  const flushing = useSyncStore((s) => s.flushing)
  const pending = useSyncStore(selectPendingCount)
  const conflicts = useSyncStore((s) => selectConflicts(s).length)
  if (online && !pending && !conflicts && !flushing) return null
  return (
    <Link to="/app/sync" className={cn('hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium sm:inline-flex', !online ? 'bg-warning-soft text-warning' : conflicts ? 'bg-danger-soft text-danger' : 'bg-info-soft text-info')}>
      {online ? <RefreshCw className={cn('h-3.5 w-3.5', flushing && 'animate-spin')} /> : <CloudOff className="h-3.5 w-3.5" />}
      {!online ? (pending ? t('Offline · {pending} queued', { pending }) : t('Offline')) : conflicts ? t('{count, plural, one {# conflict} other {# conflicts}}', { count: conflicts }) : flushing ? t('Syncing…') : t('{pending} to sync', { pending: pending })}
    </Link>
  )
}

function UserMenu() {
  const { t } = useT()
  const { user, logout } = useAuthStore()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  if (!user) return null
  const roleLabel = { individual: t('Individual'), admin: t('Administrator'), manager: t('Manager'), employee: t('Employee') }[user.role]
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full p-0.5 hover:bg-surface-2" aria-haspopup="menu" aria-expanded={open} aria-label={t('Account menu')}>
        <Avatar name={user.name} color={user.avatarColor} size={34} />
      </button>
      {open && (
        <div role="menu" className="animate-slide-in absolute right-0 z-50 mt-2 w-60 rounded-xl border border-border bg-surface p-1.5 shadow-[var(--shadow-pop)]">
          <div className="border-b border-border px-3 py-2.5">
            <p className="truncate text-sm font-medium text-fg">{user.name}</p>
            {user.designationName && <p className="truncate text-xs text-muted">{user.designationName}</p>}
            <p className="truncate text-xs text-subtle">{contactOf(user)}</p>
            <p className="mt-1 text-xs text-brand-strong">{roleLabel}</p>
          </div>
          {[
            [t('Settings'), '/app/settings'],
            [t('Support center'), '/app/help/support'],
            [t('Terms of use'), '/app/help/terms'],
            [t('Privacy policy'), '/app/help/privacy'],
          ].map(([label, to]) => (
            <button key={to} role="menuitem" onClick={() => (setOpen(false), navigate(to))} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-muted hover:bg-surface-2 hover:text-fg">
              {label}
            </button>
          ))}
          <button role="menuitem" onClick={() => void logout().then(() => navigate('/login'))} className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-danger hover:bg-danger-soft">
            <LogOut className="h-4 w-4" /> {t('Sign out')}
          </button>
        </div>
      )}
    </div>
  )
}

function GlobalSearch() {
  const { t } = useT()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <form
      role="search"
      className="relative hidden max-w-md flex-1 md:block"
      onSubmit={(e) => {
        e.preventDefault()
        navigate(`/app/tasks?q=${encodeURIComponent(q.trim())}`)
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden />
      <input
        ref={input}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('Search tasks, numbers, tags…')}
        aria-label={t('Search tasks')}
        className="h-9 w-full rounded-lg border border-border bg-surface-2 pr-14 pl-9 text-sm text-fg placeholder:text-subtle focus:border-brand focus:bg-surface focus:outline-none"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border px-1.5 text-[10px] text-subtle">{t('Ctrl K')}</kbd>
    </form>
  )
}

function OfflineBanner() {
  const { t } = useT()
  const online = useSyncStore((s) => s.online)
  const simulated = useSyncStore((s) => s.simulatedOffline)
  const setSim = useSyncStore((s) => s.setSimulatedOffline)
  if (online) return null
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warning-soft px-4 py-2 text-center text-sm text-warning">
      <CloudOff className="h-4 w-4" aria-hidden />
      <span>{t('You’re offline. New tasks, voice captures and accounts entries are saved on this device and will sync automatically.')}</span>
      {simulated && (
        <button className="font-semibold underline" onClick={() => setSim(false)}>
          {t('Go back online')}</button>
      )}
    </div>
  )
}

function MobileTabs() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  // The bar keeps its own order (Home, Tasks, ...) whatever order the sidebar lists the items in.
  const items = ALL_WORKSPACE_ITEMS.filter((i) => MOBILE_TABS.includes(i.to)).sort((a, b) => MOBILE_TABS.indexOf(a.to) - MOBILE_TABS.indexOf(b.to))
  void user
  return (
    <nav aria-label={t('Primary')} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      {items.slice(0, 2).map((i) => (
        <MobileTab key={i.to} item={i} />
      ))}
      <Link to="/app/tasks/new" className="flex flex-col items-center justify-center" aria-label={t('Add task')}>
        <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-brand text-brand-fg shadow-[var(--shadow-pop)]">
          <Plus className="h-6 w-6" />
        </span>
      </Link>
      {items.slice(2).map((i) => (
        <MobileTab key={i.to} item={i} />
      ))}
    </nav>
  )
}

function MobileTab({ item }: { item: NavItem }) {
  const { t } = useT()
  const Icon = item.icon
  return (
    <NavLink to={item.to} end={item.end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-brand-strong' : 'text-subtle')}>
      <Icon className="h-5 w-5" aria-hidden />
      {t(item.label).split(' ')[0]}
    </NavLink>
  )
}

export function AppShell() {
  const { t } = useT()
  const [mobileOpen, setMobileOpen] = useState(false)
  const loadLookups = useLookupStore((s) => s.load)
  const online = useSyncStore((s) => s.online)
  const badges = useBadges()
  const location = useLocation()

  useEffect(() => {
    void loadLookups(true)
  }, [loadLookups, online])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only z-50 rounded bg-brand px-3 py-2 text-brand-fg focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        {t('Skip to content')}</a>
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t('Open navigation')}>
            <Menu className="h-5 w-5" />
          </Button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1.5">
            <SyncIndicator />
            <Link to="/app/tasks/new" className="hidden sm:block">
              <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />}>
                {t('Add task')}</Button>
            </Link>
            <ThemeToggle />
            <Link to="/app/notifications" className="relative rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-fg" aria-label={badges.notifications ? t('Notifications, {count} unread', { count: badges.notifications }) : t('Notifications')}>
              <Bell className="h-5 w-5" />
              {badges.notifications > 0 && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-danger" aria-hidden />}
            </Link>
            <UserMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-6 pb-28 sm:px-6 lg:pb-10">
          <Outlet />
        </main>
        {env.useMock && <p className="hidden pb-3 text-center text-[11px] text-subtle lg:block">{t('Demo mode · mock API · data stored in this browser')}</p>}
      </div>
      <MobileTabs />
    </div>
  )
}
