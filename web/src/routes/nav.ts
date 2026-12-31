import {
  BarChart3,
  Bell,
  BellRing,
  Building2,
  Cake,
  CalendarCheck2,
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  FolderTree,
  Hourglass,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  Mic,
  RefreshCw,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Users,
  UsersRound,
  Video,
  Wallet,
} from 'lucide-react'
import type { Permission, User } from '@/types/models'
import { tx } from '@/i18n'
import { canUseAdminPortal, hasPermission } from '@/store/authStore'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Any-of permission check. Omit for items every signed-in user sees. */
  perms?: Permission[]
  /** Hidden for business users holding any of these permissions (they get the same page under the admin menu). */
  hideWithPerms?: Permission[]
  /** Restrict to account types. */
  accountTypes?: User['accountType'][]
  roles?: User['role'][]
  end?: boolean
  badgeKey?: 'notifications' | 'sync' | 'extensions' | 'joinRequests'
}

export interface NavSection {
  title?: string
  items: NavItem[]
  collapsible?: boolean
  headerItem?: NavItem
  icon?: LucideIcon
}

/** Single source of truth for navigation; route guards use the same permission lists. */
export const WORKSPACE_NAV: NavSection = {
  title: tx('My work'),
  items: [
    { to: '/app/tasks', label: tx('Tasks'), icon: ListChecks },
    { to: '/app', label: tx('Dashboard'), icon: LayoutDashboard, end: true },
    { to: '/app/meetings', label: tx('Meetings'), icon: Video },
    { to: '/app/appointments', label: tx('Appointments'), icon: CalendarCheck2 },
    { to: '/app/celebrations', label: tx('Birthdays & anniversaries'), icon: Cake, hideWithPerms: ['employee.manage', 'task.view_all'] },
    { to: '/app/accounts', label: tx('Accounts'), icon: Wallet },
    { to: '/app/extensions', label: tx('My extension requests'), icon: Hourglass, accountTypes: ['business'], roles: ['employee', 'manager'] },
  ],
}

export const SETTINGS_NAV: NavSection = {
  title: tx('Settings'),
  icon: Settings,
  collapsible: true,
  headerItem: { to: '/app/settings', label: tx('Settings'), icon: Settings, end: true },
  items: [
    { to: '/app/capture', label: tx('Voice assistant'), icon: Mic },
    { to: '/app/follow-ups', label: tx('Follow-ups'), icon: CalendarClock },
    { to: '/app/insights', label: tx('Productivity'), icon: TrendingUp },
    { to: '/app/notifications', label: tx('Notifications'), icon: Bell, badgeKey: 'notifications' },
    { to: '/app/sync', label: tx('Offline & sync'), icon: RefreshCw, badgeKey: 'sync' },
  ],
}

export const ADMIN_NAV: NavSection[] = [
  {
    title: tx('Organisation'),
    icon: Building2,
    collapsible: true,
    items: [
      { to: '/admin', label: tx('Admin dashboard'), icon: BarChart3, perms: ['task.view_all'], end: true },
      { to: '/admin/tasks', label: tx('Task manager'), icon: ClipboardCheck, perms: ['task.view_all'] },
      { to: '/admin/tasks/assign', label: tx('Assign tasks'), icon: UserPlus, perms: ['task.assign'] },
      { to: '/admin/tasks/bulk', label: tx('Bulk upload'), icon: FileSpreadsheet, perms: ['task.bulk'] },
      { to: '/admin/extensions', label: tx('Extension approvals'), icon: Hourglass, perms: ['extension.approve'], badgeKey: 'extensions' },
      { to: '/admin/reports', label: tx('Reports & analytics'), icon: TrendingUp, perms: ['report.view'] },
      { to: '/admin/celebrations', label: tx('Birthdays & anniversaries'), icon: Cake, perms: ['employee.manage', 'task.view_all'], accountTypes: ['business'] },
    ],
  },
  {
    title: tx('Setup'),
    icon: FolderTree,
    collapsible: true,
    items: [
      { to: '/admin/employees', label: tx('Employees'), icon: Users, perms: ['employee.manage'] },
      { to: '/admin/teams', label: tx('Teams'), icon: UsersRound, perms: ['employee.manage'] },
      { to: '/admin/roles', label: tx('Roles & permissions'), icon: ShieldCheck, perms: ['role.manage'] },
      { to: '/admin/categories', label: tx('Categories & numbering'), icon: FolderTree, perms: ['category.manage'] },
      { to: '/admin/notification-rules', label: tx('Notification rules'), icon: BellRing, perms: ['notification_rules.manage'] },
      { to: '/admin/organization', label: tx('Organisation & branding'), icon: Building2, perms: ['org.manage', 'branding.manage'] },
    ],
  },
]

export function itemVisible(user: User | undefined, item: NavItem) {
  if (!user) return false
  if (item.accountTypes && !item.accountTypes.includes(user.accountType)) return false
  if (item.roles && !item.roles.includes(user.role)) return false
  if (item.hideWithPerms && user.accountType === 'business' && hasPermission(user, item.hideWithPerms)) return false
  if (item.perms && !hasPermission(user, item.perms)) return false
  return true
}

export function navFor(user: User | undefined): NavSection[] {
  const sections = [WORKSPACE_NAV, ...(canUseAdminPortal(user) ? ADMIN_NAV : []), SETTINGS_NAV]
  return sections
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => itemVisible(user, i)),
      headerItem: s.headerItem && itemVisible(user, s.headerItem) ? s.headerItem : undefined,
    }))
    .filter((s) => s.items.length || s.headerItem)
}

/** Items shown in the mobile bottom bar. */
export const MOBILE_TABS = ['/app', '/app/tasks', '/app/capture', '/app/notifications']
