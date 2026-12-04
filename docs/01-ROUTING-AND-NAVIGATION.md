# 01 · Application Routing & Navigation Map (with Role Gates)

| | |
|---|---|
| **Scope** | Web client (`web/`), React 19 + React Router data router |
| **Source of truth** | `web/src/routes/router.tsx`, `web/src/routes/guards.tsx`, `web/src/routes/nav.ts`, `web/src/store/authStore.ts`, `web/src/components/layout/AppShell.tsx` |
| **Related tasks** | TM-010 (role onboarding & role-aware navigation), TM-011 (RBAC engine), TM-008 (design system), TM-079 (legal/support screens), TM-022/TM-024 (task views & detail), TM-043 (AI confirmation), TM-055/TM-056 (dashboards) |
| **Contract version** | v1 |

---

## 1. Overview

The app has six route areas:

1. **Guest/auth flow:** login, registration, OTP, password recovery. Only signed-out users can use it.
2. **Public static pages:** About, Contact, Terms, Privacy, Support. Anyone can open them.
3. **Onboarding:** signed-in users who haven't yet picked Individual or Business.
4. **Workspace `/app/*`:** the personal and employee workspace, for every onboarded user.
5. **Admin portal `/admin/*`:** business accounts only, with a permission gate on every route.
6. **Company join link `/join/*`:** public pages (no guard) that work signed in or out. Employees open the link their admin shared, register (or use their current account) and pick their post. See §12.

Every authenticated screen is rendered inside `AppShell`, which provides the sidebar, header, offline banner and mobile tab bar. Each screen is a lazily loaded chunk.

## 2. Route tree

```mermaid
graph TD
  ROOT["/ (HomeRedirect)"]
  ROOT -->|anonymous| LOGIN
  ROOT -->|authenticated| HOME["homePathFor(user)"]

  subgraph JOIN["Public join link (no guard)"]
    JOINT["/join/:token"]
    JOINS["/join/submitted"]
  end

  subgraph GUEST["GuestOnly → AuthLayout"]
    LOGIN["/login"]
    REG["/register"]
    OTP["/verify-otp"]
    FORGOT["/forgot-password"]
    RESET["/reset-password"]
  end

  subgraph PUBLIC["PublicLayout (no auth)"]
    ABOUT["/about"]
    CONTACT["/contact"]
    TERMS["/terms"]
    PRIV["/privacy"]
    SUP["/support"]
  end

  subgraph AUTH["RequireAuth"]
    ONB["/onboarding (AuthLayout wide)"]
    subgraph ONBOARDED["RequireOnboarded → AppShell"]
      subgraph WS["Workspace /app/*  (all onboarded users)"]
        APP["/app"]
        TASKS["/app/tasks"]
        TNEW["/app/tasks/new"]
        TID["/app/tasks/:id"]
        TEDIT["/app/tasks/:id/edit"]
        CAP["/app/capture"]
        REV["/app/capture/review"]
        FU["/app/follow-ups"]
        EXP["/app/accounts"]
        EXT["/app/extensions"]
        INS["/app/insights"]
        NTF["/app/notifications"]
        SYNC["/app/sync"]
        SET["/app/settings"]
        HELP["/app/help/:doc"]
      end
      subgraph ADM["Admin /admin/*  (RequirePermission accountType=business)"]
        A0["/admin · task.view_all"]
        A1["/admin/tasks · task.view_all | task.assign"]
        A2["/admin/tasks/assign · task.assign"]
        A3["/admin/tasks/bulk · task.bulk"]
        A4["/admin/extensions · extension.approve"]
        A5["/admin/reports · report.view"]
        A5b["/admin/celebrations · employee.manage | task.view_all"]
        A6["/admin/employees · employee.manage"]
        A7["/admin/teams · employee.manage"]
        A8["/admin/roles · role.manage"]
        A9["/admin/categories · category.manage"]
        A10["/admin/notification-rules · notification_rules.manage"]
        A11["/admin/organization · org.manage | branding.manage"]
        A12["/admin/hierarchy · role.manage | employee.manage"]
      end
      NF["* → NotFoundPage (inside shell)"]
    end
  end

  CATCH["* (top level) → Navigate '/'"]
```

## 3. Full route table

Legend for the role columns. ✅ means the item is reachable and in the navigation. 🔗 means the route is reachable by URL but has no nav entry for that role. ⛔ means the route renders `Forbidden` (403). These columns use the default seeded permission sets in §6.2. Custom roles get whatever permissions they carry.

| Path | Screen (file under `web/src/features/`) | Layout / guards | Required permission (any-of) / account type | Individual | Employee | Manager | Admin |
|---|---|---|---|---|---|---|---|
| `/` | `HomeRedirect` (guards.tsx) | none | none (redirects) | → `/app` | → `/app` | → `/admin` | → `/admin` |
| `/login` | `auth/LoginPage` | GuestOnly → AuthLayout | signed-out only | guest | guest | guest | guest |
| `/register` | `auth/RegisterPage` | GuestOnly → AuthLayout | signed-out only | guest | guest | guest | guest |
| `/verify-otp` | `auth/VerifyOtpPage` | GuestOnly → AuthLayout | signed-out only | guest | guest | guest | guest |
| `/forgot-password` | `auth/ForgotPasswordPage` | GuestOnly → AuthLayout | signed-out only | guest | guest | guest | guest |
| `/reset-password` | `auth/ResetPasswordPage` | GuestOnly → AuthLayout | signed-out only | guest | guest | guest | guest |
| `/join/:token` | `join/JoinPage` (own branded `JoinShell` layout) | none (public; signed-in users join with their current account) | none — `GET/POST /join/:token` | ✅ | ✅ | ✅ | ✅ |
| `/join/submitted` | `join/JoinSubmittedPage` | none (public) | none (reached after a join that needs approval) | 🔗 | 🔗 | 🔗 | 🔗 |
| `/about` | `static/AboutPage` | PublicLayout | none | ✅ | ✅ | ✅ | ✅ |
| `/contact` | `static/ContactPage` | PublicLayout | none (posts `/support/tickets`) | ✅ | ✅ | ✅ | ✅ |
| `/terms` | `static/TermsPage` | PublicLayout | none | ✅ | ✅ | ✅ | ✅ |
| `/privacy` | `static/PrivacyPage` | PublicLayout | none | ✅ | ✅ | ✅ | ✅ |
| `/support` | `static/SupportPage` | PublicLayout | none | ✅ | ✅ | ✅ | ✅ |
| `/onboarding` | `auth/OnboardingPage` | RequireAuth → AuthLayout(wide) | authenticated (not required to be onboarded) | 🔗 | 🔗 | 🔗 | 🔗 |
| `/app` | `dashboard/PersonalDashboardPage` | RequireAuth → RequireOnboarded → AppShell | authenticated + onboarded | ✅ | ✅ | ✅ | ✅ |
| `/app/tasks` | `tasks/TasksPage` (List / Kanban / Calendar) | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/tasks/new` | `intake/TaskFormPage` (create) | same | none (assignee picker & number override need `task.assign`) | ✅ | ✅ | ✅ | ✅ |
| `/app/tasks/:id` | `tasks/TaskDetailPage` | same | none (server returns 404 if the task isn't visible) | ✅ | ✅ | ✅ | ✅ |
| `/app/tasks/:id/edit` | `intake/TaskFormPage` (edit) | same | none (server: owner or `task.assign`; assignees can only change status) | ✅ | ✅ | ✅ | ✅ |
| `/app/capture` | `intake/VoiceCapturePage` | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/capture/review` | `intake/ReviewExtractionPage` | same | none (needs intake state; see doc 03) | 🔗 | 🔗 | 🔗 | 🔗 |
| `/app/follow-ups` | `followups/FollowUpsPage` | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/accounts` (`/app/expenses` redirects here) | `expenses/AccountsPage` | same | none. Views via `?view=my-expenses` (default) `\|my-income\|team-expenses\|team-income`; team views: business + `expense.view_all`, read-only | ✅ | ✅ | ✅ | ✅ |
| `/app/extensions` | `tasks/MyExtensionsPage` | same | nav only: `accountTypes:['business']`, `roles:['employee','manager']` | 🔗 | ✅ | ✅ | 🔗 |
| `/app/insights` | `dashboard/InsightsPage` | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/notifications` | `notifications/NotificationsPage` | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/sync` | `intake/SyncCenterPage` | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/settings` | `settings/SettingsPage` | same | none | ✅ | ✅ | ✅ | ✅ |
| `/app/help/:doc` | `static/InAppDocPage` (`support`, `terms`, `privacy`, …) | same | none (linked from the user menu) | 🔗 | 🔗 | 🔗 | 🔗 |
| `/admin` | `admin/AdminDashboardPage` | AppShell → RequirePermission | business + `task.view_all` | ⛔ | ⛔ | ✅ | ✅ |
| `/admin/tasks` | `admin/AdminTasksPage` | same | business + `task.view_all` \| `task.assign` | ⛔ | ⛔ | ✅ | ✅ |
| `/admin/tasks/assign` | `admin/AssignTaskPage` | same | business + `task.assign` | ⛔ | ⛔ | ✅ | ✅ |
| `/admin/tasks/bulk` | `admin/BulkUploadPage` | same | business + `task.bulk` | ⛔ | ⛔ | ✅ | ✅ |
| `/admin/extensions` | `admin/ExtensionApprovalsPage` | same | business + `extension.approve` | ⛔ | ⛔ | ✅ | ✅ |
| `/admin/reports` | `admin/ReportsPage` | same | business + `report.view` | ⛔ ¹ | ⛔ | ✅ | ✅ |
| `/admin/celebrations` | `admin/CelebrationsPage` (birthdays & work anniversaries) | same | business + `employee.manage` \| `task.view_all` | ⛔ | ⛔ | ✅ | ✅ |
| `/admin/employees` | `admin/EmployeesPage` | same | business + `employee.manage` | ⛔ | ⛔ | ⛔ | ✅ |
| `/admin/teams` | `admin/TeamsPage` | same | business + `employee.manage` | ⛔ | ⛔ | ⛔ | ✅ |
| `/admin/roles` | `admin/RolesPage` | same | business + `role.manage` | ⛔ | ⛔ | ⛔ | ✅ |
| `/admin/categories` | `admin/CategoriesPage` | same | business + `category.manage` | ⛔ | ⛔ | ⛔ | ✅ |
| `/admin/notification-rules` | `admin/NotificationRulesPage` | same | business + `notification_rules.manage` | ⛔ | ⛔ | ⛔ | ✅ |
| `/admin/organization` | `admin/OrganizationPage` | same | business + `org.manage` \| `branding.manage` | ⛔ | ⛔ | ⛔ | ✅ |
| `/admin/hierarchy` (`?tab=hierarchy` \| `link` \| `requests`, optional `&welcome=1`) | `admin/HierarchyPage` | same | business + `role.manage` \| `employee.manage` (the Join link and Join requests tabs need `employee.manage`) | ⛔ | ⛔ | ⛔ | ✅ |
| `*` (signed-in) | `static/NotFoundPage` inside AppShell | RequireAuth → RequireOnboarded → AppShell | none | ✅ | ✅ | ✅ | ✅ |
| `*` (top level) | `<Navigate to="/" replace />` | none | none | see note ² | | | |

¹ Individuals hold `report.view`, but every `/admin/*` route also requires `accountType === 'business'`. Individuals get their analytics at `/app/insights`.
² The signed-in `*` route is declared first and sits under pathless layout routes, so an anonymous visitor to an unknown URL hits `RequireAuth` and is sent to `/login?next=/unknown`. In practice the top-level catch-all is a fallback that is almost never reached.

**Custom-role example from the seed.** "HR Lead" (`role_hr_lead`, base role `employee`) holds `task.create`, `task.assign` and `report.view`. That role:

- sees the admin section, because `canUseAdminPortal` is true via `report.view`;
- can open `/admin/tasks`, `/admin/tasks/assign` and `/admin/reports`;
- lands on `/app`, because base role `employee` → `homePathFor` returns `/app`.

## 4. Guard pipeline

```mermaid
flowchart LR
  REQ[Navigation] --> RA{RequireAuth<br/>status?}
  RA -- booting --> L1[PageLoader]
  RA -- anonymous --> LG["Navigate /login?next=&lt;path+search&gt;"]
  RA -- authenticated --> RO{RequireOnboarded<br/>user.onboarded?}
  RO -- false --> OB[Navigate /onboarding]
  RO -- true --> SH[AppShell<br/>sidebar · header · Outlet]
  SH --> RP{RequirePermission<br/>accountType & any-of perms}
  RP -- denied --> FB["Forbidden (403 empty state)"]
  RP -- allowed --> PG["page() → Suspense → lazy chunk"]
```

| Guard | File | Rule | Redirect / output |
|---|---|---|---|
| `HomeRedirect` | `guards.tsx` | Handles `/` | booting → `PageLoader`; authenticated → `homePathFor(user)`; otherwise → `/login` |
| `GuestOnly` | `guards.tsx` | Auth pages are for guests only | booting → `PageLoader`; authenticated → `homePathFor(user)` (a freshly registered user lands on `/onboarding`) |
| `RequireAuth` | `guards.tsx` | Must have a session | anonymous → `/login?next=${encodeURIComponent(pathname + search)}` (replace) |
| `RequireOnboarded` | `guards.tsx` | `user.onboarded` must be true | → `/onboarding` (replace) |
| `RequirePermission` | `guards.tsx` | `user.accountType === accountType` (when given) **and** `hasPermission(user, perms)` (any-of) | renders `<Forbidden/>` in place. This is not a redirect, so the URL stays put and the shell stays visible |

### 4.1 Redirect rules

- **`?next=`.** `RequireAuth` keeps the original target. After a successful login, `LoginPage` must navigate to `next` when it is a same-origin relative path: it starts with `/` and not with `//`. Otherwise it falls back to `homePathFor(user)`. This prevents open redirects.
- **Onboarding redirect.** `RequireOnboarded` sends any user with `onboarded === false` to `/onboarding`. That covers new registrations and invited users who have never onboarded. `/onboarding` itself has no reverse guard (see §11).
- **Role-based landing (`homePathFor`, `authStore.ts`):**

  ```ts
  if (!user) return '/login'
  if (!user.onboarded) return '/onboarding'
  if (user.role === 'admin' || user.role === 'manager') return '/admin'
  return '/app'   // individual, employee, and custom roles based on 'employee'
  ```

  The landing decision uses the **system/base role** (`user.role`), not permissions. A custom role with base `manager` therefore lands on `/admin`. That role must keep `task.view_all`, or `/admin` will render `Forbidden`.
- **401 anywhere.** `http.ts` calls `setUnauthenticatedHandler` for every 401 except `/auth/login`. The handler clears the tokens and sets `status: 'anonymous'`, and `RequireAuth` then redirects to `/login?next=…`.

## 5. Bootstrap & auth status

`App.tsx` resets branding, calls `useAuthStore.bootstrap()`, and starts the sync engine (`useSyncStore.init()`).

| `status` | Meaning | Guard behaviour |
|---|---|---|
| `booting` | Token present, `/me` in flight | Loaders everywhere |
| `authenticated` | `/me` succeeded, **or** it failed with a retryable error (offline) and a cached profile (`localStorage.tm_profile`) exists | Normal routing |
| `anonymous` | No token, or `/me` failed with a non-retryable error | Guest routes only |

Offline boot means `/app/*` is fully reachable with no network, so offline capture keeps working (TM-049). Permissions in that mode come from the cached profile until the next successful `/me`.

## 6. Permission model

### 6.1 Permissions (`PERMISSIONS` in `web/src/types/models.ts`)

| Permission | Meaning | Client usage | Server enforcement (mock `server.ts`) |
|---|---|---|---|
| `task.create` | Create own tasks | (implicit for all users) | **Not checked** by `POST /tasks` (see §11) |
| `task.assign` | Assign or reassign tasks to others, edit org tasks, override numbers, move deadlines on org tasks | `/admin/tasks`, `/admin/tasks/assign`, assignee picker in the task form and AI review | `POST /tasks` with other assignees or `numberOverride`; `PATCH /tasks/:id` `assigneeIds`; `POST /tasks/:id/assign`; `canEditTask` for org tasks; deadline snooze on org tasks |
| `task.bulk` | Bulk CSV/Excel creation | `/admin/tasks/bulk` | `POST /tasks/bulk` |
| `task.delete_any` | Delete tasks created by others | Delete action in admin task manager | `DELETE /tasks/:id` |
| `task.view_all` | See every task in the org | `/admin` dashboard, org scope in task lists | `visibleTasks`; `GET /tasks?scope=org`; `GET /dashboard/admin`; org scope in `/reports` |
| `extension.approve` | Approve/reject deadline-extension requests | `/admin/extensions`, sidebar badge | `GET /extensions` (org list), `POST /extensions/:id/decision`; decides who gets "Extension requested" notifications |
| `employee.manage` | Add, update or deactivate employees; manage teams | `/admin/employees`, `/admin/teams` | `/employees*`, `POST/PATCH/DELETE /teams*` |
| `role.manage` | Create/edit/delete custom roles | `/admin/roles` | `POST/PATCH/DELETE /roles*` |
| `category.manage` | Manage categories and numbering prefixes | `/admin/categories` | `POST/PATCH/DELETE /categories*` (business accounts only) |
| `org.manage` | Organisation profile, timezone, carry-forward policy | `/admin/organization` | `PATCH /org` (non-branding fields) |
| `branding.manage` | App name, colour, logo, source-app whitelist (TM-063) | `/admin/organization` | `PATCH /org` when `branding` or `whitelist` is present |
| `notification_rules.manage` | Channel, lead time and escalation rules | `/admin/notification-rules` | `PUT /notification-rules/:id` |
| `report.view` | View reports & analytics | `/admin/reports`; also `ADMIN_PORTAL_PERMS` | `GET /reports` |
| `report.export` | Export reports as PDF/Excel | Export buttons on `/admin/reports` | **Not checked** server-side (export is generated on the client) |
| `expense.view_all` | View team accounts (read-only) | Team views on `/app/accounts` | `GET /expenses?scope=team`, `GET /expenses/summary?scope=team`, `GET /income?scope=team`, `GET /income/summary?scope=team`; edits/deletes stay owner-only |

### 6.2 Default permission sets per system role (`web/src/api/mock/db.ts`)

| Role (`SystemRole`) | Seed role id | Permissions |
|---|---|---|
| `admin` | `role_admin` ("Administrator", system) | **all 14** (`[...PERMISSIONS]`) |
| `manager` | `role_manager` ("Manager", system) | `task.create`, `task.assign`, `task.bulk`, `task.view_all`, `extension.approve`, `report.view`, `report.export` |
| `employee` | `role_employee` ("Employee", system) | `task.create` |
| `individual` | none (no org) | `task.create`, `report.view` |
| custom example | `role_hr_lead` ("HR Lead", base `employee`) | `task.create`, `task.assign`, `report.view` |

When a business is onboarded (`POST /me/onboarding` with `accountType: 'business'`), the server creates three **system** roles for the new org. Administrator and Manager copy the template sets above, and Employee gets `task.create`. The onboarding user becomes `role: 'admin'` with the admin permissions.

### 6.3 Custom roles & dynamic RBAC (TM-011)

- `RoleDef` = `{ id, orgId, name, description?, baseRole: 'admin'|'manager'|'employee', permissions[], system }`.
- `baseRole` sets `user.role`, which drives landing (`homePathFor`), role labels and the `roles` nav filter. `permissions` drives every gate.
- **Propagation.** `PATCH /roles/:id` rewrites `permissions` and `role` on every user with that `roleId` straight away. Changing an employee's role (`PATCH /employees/:id { roleId }`) copies the role's permissions onto the user. The server **resolves permissions and echoes them** on `User.permissions`. The client never computes permissions from roles.
- **How the client picks changes up.** The client reads permissions from `authStore.user`. They refresh on the next `GET /me`: at app boot, or through `useAuthStore.refresh()`, which RolesPage/EmployeesPage should call after editing the current user's own role. Until then a user may still see a nav item, and the server answers `403 FORBIDDEN`. Screens must handle that (see §9).
- System `admin` roles can't be edited, and no system role can be deleted. A role that still has members can't be deleted either (`409 DUPLICATE`).

### 6.4 Helpers (`web/src/store/authStore.ts`)

| Helper | Semantics |
|---|---|
| `hasPermission(user, p \| p[])` | any-of |
| `usePermission(p)` | React hook around `hasPermission` |
| `ADMIN_PORTAL_PERMS` | `task.view_all`, `employee.manage`, `category.manage`, `extension.approve`, `report.view`, `org.manage`, `role.manage` |
| `canUseAdminPortal(user)` | `accountType === 'business'` **and** any of `ADMIN_PORTAL_PERMS` |
| `homePathFor(user)` | see §4.1 |

## 7. Navigation composition (`web/src/routes/nav.ts`)

`nav.ts` is the single source of truth for menu items, and it uses the **same permission lists** as the route gates.

```mermaid
flowchart TD
  U[authStore.user] --> NF["navFor(user)"]
  NF --> W["WORKSPACE_NAV ('My work')"]
  NF -->|canUseAdminPortal| A1["ADMIN_NAV[0] 'Organisation'"]
  NF -->|canUseAdminPortal| A2["ADMIN_NAV[1] 'Setup'"]
  NF --> AC["ACCOUNT_NAV (Settings)"]
  W & A1 & A2 & AC --> F["filter items by itemVisible(): accountTypes → roles → perms(any-of)"]
  F --> E["drop empty sections"] --> SB[Sidebar]
```

### 7.1 Sidebar sections

| Section | Item (label → path) | Visibility rule | Badge |
|---|---|---|---|
| **My work** | Dashboard → `/app` (`end`) | all | none |
| | Tasks → `/app/tasks` | all | none |
| | Voice assistant → `/app/capture` | all | none |
| | Follow-ups → `/app/follow-ups` | all | none |
| | Accounts → `/app/accounts` | all | none |
| | My extension requests → `/app/extensions` | `accountTypes:['business']`, `roles:['employee','manager']` | none |
| | Productivity → `/app/insights` | all | none |
| | Notifications → `/app/notifications` | all | `notifications`: unread count |
| | Offline & sync → `/app/sync` | all | `sync`: pending + conflicts + drafts ready for review |
| **Organisation** (admin portal) | Admin dashboard → `/admin` (`end`) | `task.view_all` | none |
| | Task manager → `/admin/tasks` | `task.view_all` \| `task.assign` | none |
| | Assign tasks → `/admin/tasks/assign` | `task.assign` | none |
| | Bulk upload → `/admin/tasks/bulk` | `task.bulk` | none |
| | Extension approvals → `/admin/extensions` | `extension.approve` | `extensions`: pending count |
| | Reports & analytics → `/admin/reports` | `report.view` | none |
| | Birthdays & anniversaries → `/admin/celebrations` | `employee.manage` \| `task.view_all` (business) | none |
| **Setup** (admin portal) | Employees → `/admin/employees` | `employee.manage` | none |
| | Teams → `/admin/teams` | `employee.manage` | none |
| | Hierarchy & join link → `/admin/hierarchy` | `role.manage` \| `employee.manage` | `joinRequests`: pending join requests |
| | Roles & permissions → `/admin/roles` | `role.manage` | none |
| | Categories & numbering → `/admin/categories` | `category.manage` | none |
| | Notification rules → `/admin/notification-rules` | `notification_rules.manage` | none |
| | Organisation & branding → `/admin/organization` | `org.manage` \| `branding.manage` | none |
| *(untitled)* | Settings → `/app/settings` | all | none |

The sidebar also has:

- a primary **"Capture task"** button at the top, linking to `/app/capture`;
- the org logo or initial and the `branding.appName` (fallback "TaskPilot AI");
- a collapse toggle, persisted as `uiStore.sidebarCollapsed`.

On screens below `lg` the sidebar becomes an off-canvas drawer, opened from the header menu button.

### 7.2 Header

- **Global search.** `Ctrl/⌘ K` focuses the search box. Submitting goes to `/app/tasks?q=…`.
- **SyncIndicator.** Shown only when the app is offline, items are queued, conflicts exist, or a flush is running. It links to `/app/sync`.
- **"New task".** Links to `/app/tasks/new`.
- **Theme toggle.** Cycles light → dark → system.
- **Notification bell.** Links to `/app/notifications`. A red dot appears when the unread count is above zero.
- **User menu:** shows name, post (`designationName`), email and role, then:
  - Settings
  - Support center (`/app/help/support`)
  - Terms (`/app/help/terms`)
  - Privacy (`/app/help/privacy`)
  - Sign out → `/login`

### 7.3 Mobile bottom tabs + centre FAB (`MobileTabs`, below `lg`)

`MOBILE_TABS = ['/app', '/app/tasks', '/app/capture', '/app/notifications']` makes a five-column grid:

| Col 1 | Col 2 | Col 3 (FAB) | Col 4 | Col 5 |
|---|---|---|---|---|
| Dashboard `/app` | Tasks `/app/tasks` | **＋** raised round brand button → `/app/tasks/new` (`aria-label="New task"`) | Voice `/app/capture` | Notifications `/app/notifications` |

Tab labels use the first word of the nav label. Each page's `main` gets `pb-28` so content clears the tab bar. Sticky footers (for example, the AI review footer in doc 03) must sit **above** the tab bar.

### 7.4 Badges (`useBadges` in `AppShell.tsx`)

- **`notifications`.** Unread count from `GET /notifications`.
- **`extensions`.** Length of `GET /extensions?status=pending`. Requested only when the user has `extension.approve`.
- **`joinRequests`.** Length of `GET /join-requests`. Requested only for business users with `employee.manage`.
- **`sync`.** `selectPendingCount + selectConflicts + selectReviewDrafts` from `syncStore`. This is local, so it works offline.

Badges refetch only while the app is online. A refetch happens when `user`, `online`, `taskStore.revision` or `location.pathname` changes. They are best effort: errors are swallowed.

## 8. Deep links

| Source | Link format | Target route | Notes |
|---|---|---|---|
| Notification `AppNotification.link` (assignment, update, completion, extension decision, follow-up due) | `/app/tasks/{taskId}` | Task detail | If the user can't see the task, the server returns `404 NOT_FOUND` and the page shows a "Task not found" empty state |
| Notification "Extension requested" | `/admin/extensions` | Extension approvals | Sent only to users with `extension.approve` in the task's org |
| Global search | `/app/tasks?q=…` | Task list | The query string seeds the list filter |
| Login redirect | `/login?next=/app/tasks/t_2` | Login, then the original target | See §4.1 |
| Push/email (real backend) | Same `link` values as absolute URLs | Same | Unauthenticated → `/login?next=` → target |
| Offline draft review | `/app/sync` → load draft → `/app/capture/review` | AI review | Needs in-memory intake state (doc 03 §3) |

Rule: a notification `link` is always an **app-relative path**. Clients on other platforms (Flutter) map these paths to their own router.

## 9. 403 handling

- **Client.** `RequirePermission` renders `Forbidden` inside the shell. The empty state reads "You don't have access to this page", with a "Go to my dashboard" button pointing to `homePathFor(user)`. There is no redirect, so the user can see which URL failed.
- **Server.** The backend enforces **the same checks** independently. Route gates are UX only. Every screen must expect `ApiError` with `status 403, code 'FORBIDDEN'` on any call and show either the error message as a toast or an inline `Forbidden`. This happens when a role was edited mid-session or when a guard is broader than the API (§11).
- **Not-visible resources.** These return `404 NOT_FOUND`, not 403, so the server doesn't reveal that a task exists.

## 10. Code-splitting

- Every screen is wrapped in `page(() => import('@/features/...'))`, which is `React.lazy` plus `<Suspense fallback={<PageLoader/>}>`. Shell, guards and layouts live in the main bundle. Each route has its own chunk, and the shell stays mounted while a chunk loads.
- `RouteError` is the `errorElement` on each area. When a dynamic import fails (message matches `dynamically imported module|Loading chunk`), it shows "A new version is available" with a Reload button. Other errors show the message, plus Reload / Go home.
- The mock server is loaded through dynamic import inside `http.ts`, so it is never in the initial chunk.

## 11. Known gaps & inconsistencies (routing/RBAC)

1. **`/admin/tasks` gate is broader than the API.** The route allows `task.assign` **or** `task.view_all`. If AdminTasksPage queries `GET /tasks?scope=org`, the server requires `task.view_all`, so users like HR Lead (`task.assign` only) get 403. The page should fall back to `scope: 'mine'`, or the gate should be `task.view_all`.
2. **`/onboarding` has no "already onboarded" guard,** and `POST /me/onboarding` doesn't reject onboarded users. Revisiting the page and submitting "Business" would create a second org. Recommendation: redirect onboarded users to `homePathFor`, and have the server return `409` when the user is already onboarded.
3. **`/app/extensions` is nav-filtered but not route-guarded.** Individuals and admins can open it by URL. It is harmless (the list is just empty), but it is inconsistent with the nav rule.
4. **`task.create` is never enforced server-side.** A custom role without it can still create tasks.
5. **`report.export` is client-only.** Exports are produced in the browser from `GET /reports` data, so anyone with `report.view` can technically export.
6. **Landing uses the base role, not permissions.** A custom `manager`-based role without `task.view_all` lands on a `Forbidden` `/admin`.
7. **`ADMIN_PORTAL_PERMS` omits `task.assign`, `task.bulk`, `notification_rules.manage` and `branding.manage`.** A custom role holding only one of these never sees the admin section, even though the matching route would allow it.
8. **Individuals can call `POST/PATCH/DELETE /categories`** (no permission is needed when there is no `orgId`), but no individual route exists for managing categories. Category management for individuals would have to live in Settings.
9. **The top-level `*` → `/` route is effectively unreachable** (see §3, note ²).

## 12. Company join link & hierarchy

Posts (`Designation`) describe positions in the organisation (CEO → Head of HR → HR Manager …). They are separate from access roles (`RoleDef`); each post can map to an access role.

| Step | Route | Behaviour |
|---|---|---|
| Admin shares the link | `/admin/hierarchy?tab=link` | `${origin}/join/${OrgInvite.token}`. After business onboarding the admin lands here with `&welcome=1`. Regenerating the link invalidates the old token. |
| Employee opens it | `/join/:token` | Public, outside `GuestOnly`. Loads `GET /join/:token` (404 → "invalid link" page). The page is branded with the org's logo, app name and colour (applied locally via `.brand-scope`). Signed-in users see "Joining as …" and skip the account fields (the bearer token makes the server use the current account). Only `active` posts are listed; with `allowNewDesignations` the joiner can add a post (created `pending_review`). |
| New email | `/verify-otp` (state `{challenge, purpose:'register', email, joinOrg, joinToken}`) | `POST /auth/otp/verify` returns `session` (approval off → `homePathFor`) or `{kind:'pending'}` → `/join/submitted`. |
| Existing email | — | Password is checked; a 401 is shown on the password field. Returns a session or `pending` directly. |
| Approval required (default) | `/join/submitted` | The account has no access until approved; login returns 403 "…waiting for approval…", shown as an info alert. If the joiner was signed in, the client signs them out. |
| Admin approves | `/admin/hierarchy?tab=requests` | `POST /join-requests/:userId/decision`. The access role is prefilled from the post mapping, else the link's default role. Approving into a pending post also approves the post. |

Un-onboarded users can also pick **"Join my company"** on `/onboarding` and paste the link or code; the client extracts the token and opens `/join/:token`.

Pending members appear on `/admin/employees` with status "Pending approval" and a "Review request" link; they are excluded from `GET /directory` (people pickers).
