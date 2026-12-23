import { lazy, Suspense, type ComponentType } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import type { Permission } from '@/types/models'
import { PageLoader } from '@/components/ui/primitives'
import { AppShell } from '@/components/layout/AppShell'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { PublicLayout } from '@/components/layout/PublicLayout'
import { RouteError } from '@/components/layout/RouteError'
import { GuestOnly, HomeRedirect, RedirectTo, RequireAuth, RequireNotOnboarded, RequireOnboarded, RequirePermission } from './guards'

/** Code-split each screen; the shell stays mounted while a page chunk loads. */
function page(loader: () => Promise<{ default: ComponentType }>) {
  const C = lazy(loader)
  return (
    <Suspense fallback={<PageLoader />}>
      <C />
    </Suspense>
  )
}

const gate = (perms: Permission[], el: React.ReactNode) => (
  <RequirePermission perms={perms} accountType="business">
    {el}
  </RequirePermission>
)

export const router = createBrowserRouter([
  { path: '/', element: <HomeRedirect />, errorElement: <RouteError /> },

  // ---- Company join link (public: works signed in or out) ----
  { path: '/join/submitted', element: page(() => import('@/features/join/JoinSubmittedPage')), errorElement: <RouteError /> },
  { path: '/join/:token', element: page(() => import('@/features/join/JoinPage')), errorElement: <RouteError /> },

  // ---- Guest-only auth flow ----
  {
    element: <GuestOnly />,
    errorElement: <RouteError />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', element: page(() => import('@/features/auth/LoginPage')) },
          { path: '/register', element: page(() => import('@/features/auth/RegisterPage')) },
          { path: '/verify-otp', element: page(() => import('@/features/auth/VerifyOtpPage')) },
          { path: '/forgot-password', element: page(() => import('@/features/auth/ForgotPasswordPage')) },
          { path: '/reset-password', element: page(() => import('@/features/auth/ResetPasswordPage')) },
        ],
      },
    ],
  },

  // ---- Public static pages ----
  {
    element: <PublicLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/about', element: page(() => import('@/features/static/AboutPage')) },
      { path: '/contact', element: page(() => import('@/features/static/ContactPage')) },
      { path: '/terms', element: page(() => import('@/features/static/TermsPage')) },
      { path: '/privacy', element: page(() => import('@/features/static/PrivacyPage')) },
      { path: '/support', element: page(() => import('@/features/static/SupportPage')) },
    ],
  },

  // ---- Signed-in ----
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [
      {
        element: <AuthLayout wide />,
        children: [{ path: '/onboarding', element: <RequireNotOnboarded>{page(() => import('@/features/auth/OnboardingPage'))}</RequireNotOnboarded> }],
      },
      {
        element: <RequireOnboarded />,
        children: [
          {
            element: <AppShell />,
            errorElement: <RouteError />,
            children: [
              // Individual + Employee workspace (also available to admins for their own work)
              { path: '/app', element: page(() => import('@/features/dashboard/PersonalDashboardPage')) },
              { path: '/app/tasks', element: page(() => import('@/features/tasks/TasksPage')) },
              { path: '/app/tasks/new', element: page(() => import('@/features/intake/TaskFormPage')) },
              { path: '/app/tasks/:id', element: page(() => import('@/features/tasks/TaskDetailPage')) },
              { path: '/app/tasks/:id/edit', element: page(() => import('@/features/intake/TaskFormPage')) },
              { path: '/app/capture', element: page(() => import('@/features/intake/VoiceCapturePage')) },
              { path: '/app/capture/review', element: page(() => import('@/features/intake/ReviewExtractionPage')) },
              { path: '/app/celebrations', element: page(() => import('@/features/admin/CelebrationsPage')) },
              { path: '/app/follow-ups', element: page(() => import('@/features/followups/FollowUpsPage')) },
              { path: '/app/meetings', element: page(() => import('@/features/meetings/MeetingsPage')) },
              { path: '/app/appointments', element: page(() => import('@/features/appointments/AppointmentsPage')) },
              { path: '/app/accounts', element: page(() => import('@/features/expenses/AccountsPage')) },
              { path: '/app/expenses', element: <RedirectTo to="/app/accounts" /> },
              { path: '/app/extensions', element: page(() => import('@/features/tasks/MyExtensionsPage')) },
              { path: '/app/insights', element: page(() => import('@/features/dashboard/InsightsPage')) },
              { path: '/app/notifications', element: page(() => import('@/features/notifications/NotificationsPage')) },
              { path: '/app/sync', element: page(() => import('@/features/intake/SyncCenterPage')) },
              { path: '/app/settings', element: page(() => import('@/features/settings/SettingsPage')) },
              { path: '/app/help/:doc', element: page(() => import('@/features/static/InAppDocPage')) },

              // Business admin portal — every route is permission-gated
              { path: '/admin', element: gate(['task.view_all'], page(() => import('@/features/admin/AdminDashboardPage'))) },
              { path: '/admin/tasks', element: gate(['task.view_all'], page(() => import('@/features/admin/AdminTasksPage'))) },
              { path: '/admin/tasks/assign', element: gate(['task.assign'], page(() => import('@/features/admin/AssignTaskPage'))) },
              { path: '/admin/tasks/bulk', element: gate(['task.bulk'], page(() => import('@/features/admin/BulkUploadPage'))) },
              { path: '/admin/extensions', element: gate(['extension.approve'], page(() => import('@/features/admin/ExtensionApprovalsPage'))) },
              { path: '/admin/reports', element: gate(['report.view'], page(() => import('@/features/admin/ReportsPage'))) },
              { path: '/admin/celebrations', element: gate(['employee.manage', 'task.view_all'], page(() => import('@/features/admin/CelebrationsPage'))) },
              { path: '/admin/employees', element: gate(['employee.manage'], page(() => import('@/features/admin/EmployeesPage'))) },
              { path: '/admin/teams', element: gate(['employee.manage'], page(() => import('@/features/admin/TeamsPage'))) },
              { path: '/admin/roles', element: gate(['role.manage'], page(() => import('@/features/admin/RolesPage'))) },
              { path: '/admin/hierarchy', element: gate(['role.manage', 'employee.manage'], page(() => import('@/features/admin/HierarchyPage'))) },
              { path: '/admin/categories', element: gate(['category.manage'], page(() => import('@/features/admin/CategoriesPage'))) },
              { path: '/admin/notification-rules', element: gate(['notification_rules.manage'], page(() => import('@/features/admin/NotificationRulesPage'))) },
              { path: '/admin/organization', element: gate(['org.manage', 'branding.manage'], page(() => import('@/features/admin/OrganizationPage'))) },

              { path: '*', element: page(() => import('@/features/static/NotFoundPage')) },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
