import {
  BarChart3,
  Bell,
  BellRing,
  Building2,
  Cake,
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  FolderTree,
  Hourglass,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  Mic,
  Network,
  RefreshCw,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react'
import type { Permission, User } from '@/types/models'
import { canUseAdminPortal, hasPermission } from '@/store/authStore'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Any-of permission check. Omit for items every signed-in user sees. */
  perms?: Permission[]
  /** Restrict to account types. */
  accountTypes?: User['accountType'][]
  roles?: User['role'][]
  end?: boolean
  badgeKey?: 'notifications' | 'sync' | 'extensions' | 'joinRequests'
}

export interface NavSection {
  title?: string
  items: NavItem[]
}

/** Single source of truth for navigation; route guards use the same permission lists. */
export const WORKSPACE_NAV: NavSection = {
  title: 'My work',
  items: [
    { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/app/tasks', label: 'Tasks', icon: ListChecks },
    { to: '/app/capture', label: 'Voice assistant', icon: Mic },
    { to: '/app/follow-ups', label: 'Follow-ups', icon: CalendarClock },
    { to: '/app/expenses', label: 'Expenses', icon: Wallet },
    { to: '/app/extensions', label: 'My extension requests', icon: Hourglass, accountTypes: ['business'], roles: ['employee', 'manager'] },
    { to: '/app/insights', label: 'Productivity', icon: TrendingUp },
    { to: '/app/notifications', label: 'Notifications', icon: Bell, badgeKey: 'notifications' },
    { to: '/app/sync', label: 'Offline & sync', icon: RefreshCw, badgeKey: 'sync' },
  ],
}

export const ADMIN_NAV: NavSection[] = [
  {
    title: 'Organisation',
    items: [
      { to: '/admin', label: 'Admin dashboard', icon: BarChart3, perms: ['task.view_all'], end: true },
      { to: '/admin/tasks', label: 'Task manager', icon: ClipboardCheck, perms: ['task.view_all'] },
      { to: '/admin/tasks/assign', label: 'Assign tasks', icon: UserPlus, perms: ['task.assign'] },
      { to: '/admin/tasks/bulk', label: 'Bulk upload', icon: FileSpreadsheet, perms: ['task.bulk'] },
      { to: '/admin/extensions', label: 'Extension approvals', icon: Hourglass, perms: ['extension.approve'], badgeKey: 'extensions' },
      { to: '/admin/reports', label: 'Reports & analytics', icon: TrendingUp, perms: ['report.view'] },
      { to: '/admin/celebrations', label: 'Birthdays & anniversaries', icon: Cake, perms: ['employee.manage', 'task.view_all'], accountTypes: ['business'] },
    ],
  },
  {
    title: 'Setup',
    items: [
      { to: '/admin/employees', label: 'Employees', icon: Users, perms: ['employee.manage'] },
      { to: '/admin/teams', label: 'Teams', icon: UsersRound, perms: ['employee.manage'] },
      { to: '/admin/hierarchy', label: 'Hierarchy & join link', icon: Network, perms: ['role.manage', 'employee.manage'], badgeKey: 'joinRequests' },
      { to: '/admin/roles', label: 'Roles & permissions', icon: ShieldCheck, perms: ['role.manage'] },
      { to: '/admin/categories', label: 'Categories & numbering', icon: FolderTree, perms: ['category.manage'] },
      { to: '/admin/notification-rules', label: 'Notification rules', icon: BellRing, perms: ['notification_rules.manage'] },
      { to: '/admin/organization', label: 'Organisation & branding', icon: Building2, perms: ['org.manage', 'branding.manage'] },
    ],
  },
]

export const ACCOUNT_NAV: NavSection = {
  items: [{ to: '/app/settings', label: 'Settings', icon: Settings }],
}

export function itemVisible(user: User | undefined, item: NavItem) {
  if (!user) return false
  if (item.accountTypes && !item.accountTypes.includes(user.accountType)) return false
  if (item.roles && !item.roles.includes(user.role)) return false
  if (item.perms && !hasPermission(user, item.perms)) return false
  return true
}

export function navFor(user: User | undefined): NavSection[] {
  const sections = [WORKSPACE_NAV, ...(canUseAdminPortal(user) ? ADMIN_NAV : []), ACCOUNT_NAV]
  return sections.map((s) => ({ ...s, items: s.items.filter((i) => itemVisible(user, i)) })).filter((s) => s.items.length)
}

/** Items shown in the mobile bottom bar. */
export const MOBILE_TABS = ['/app', '/app/tasks', '/app/capture', '/app/notifications']
