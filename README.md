# tay.co.in — Web Client (React)

**tay.co.in** (https://tay.co.in) is an AI-powered task manager. This repository holds the complete client layer (Individual, Employee, Manager and Business Admin roles), built from *Task Management Application Development V1.3* and the developer plan / task list (TM-001 … TM-082).

```
web/     React 19 + TypeScript + Vite app
backend/ Node.js Fastify API + MySQL (implements the client contract) — see backend/README.md
docs/    Technical deliverables (routing map, state/offline architecture, AI confirmation spec, API contracts)
```

## Quick start

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. In development with no backend configured, the app runs against a **built-in mock API**. The mock persists to the browser, so every flow works end to end. The mock ships with these demo accounts for local development:

| Role | Email | Lands on |
|---|---|---|
| Business Admin | `admin@acme.test` | `/admin` |
| Manager | `manager@acme.test` | `/admin` |
| Employee | `employee@acme.test` | `/app` |
| Individual | `individual@demo.test` | `/app` |

Every mock demo account uses the password `Demo@1234`, and the OTP code is always `123456`. The login screen no longer shows one-click demo logins; type the credentials.

### Running against the real backend

1. Follow `backend/README.md`: configure `.env`, then run `npm run db:create`, `npm run db:migrate`, `npm run db:seed` and `npm run dev`. The API runs on port 3000.
2. Create `web/.env.local` containing `VITE_API_BASE_URL=http://localhost:3000/api/v1`, then restart `npm run dev` in `web/`.

The production seed creates one account per role (Business Admin, Manager, Employee, Individual); see `backend/README.md` for how they are configured. In development the API returns the OTP code on the verification screen. Without `VITE_API_BASE_URL`, the dev server (`npm run dev`) falls back to the built-in mock API.

### Production build

Copy `web/.env.production.example` to `web/.env.production` (or set the variable in CI) so that `VITE_API_BASE_URL=https://api.tay.co.in/api/v1`, then run `npm run build` in `web/`. A production build **never** falls back to mock data silently: without `VITE_API_BASE_URL` it renders a "tay.co.in is not configured" page. Set `VITE_USE_MOCK=true` only for a deliberate in-browser demo build. Source maps are not emitted.

## Stack

| Concern | Choice |
|---|---|
| UI | React 19, TypeScript, Tailwind CSS v4. Design tokens are CSS variables, which gives dark/light mode and per-org branding. |
| Routing | React Router v8 data router, with role/permission guards and per-route code splitting |
| State | Zustand stores: auth, ui, sync, tasks, intake, lookups |
| Offline | IndexedDB via Dexie: outbox queue, task cache, voice/text drafts, idempotent sync, conflict resolution |
| Voice | Web Speech API (continuous dictation, multi-language), MediaRecorder + Web Audio analyser visualizer, server STT fallback |
| Charts / export | Recharts; SheetJS (CSV/Excel import and export); jsPDF + autotable (PDF reports) |

## Feature map

- **Auth & onboarding:** login, registration, OTP verification, forgot/reset password, Individual vs Business onboarding (business creates the org, default roles and a category).
- **Static pages:** About, Contact (support ticket), Terms, Privacy, and a Support center with FAQ. These are public and also available inside the app.
- **AI intake:**
  - Voice assistant with a live visualizer, continuous dictation and a language picker.
  - Typed intake.
  - AI extraction, followed by a confirmation screen with confidence scores, ambiguity resolution, a follow-up suggestion and per-field correction tracking. Nothing is saved without confirmation.
- **Structured task form:** title, description, category, priority, due date, reminder, tags, attachments and follow-up. Users with assign rights also get assignees and a number override.
- **Workspace:**
  - Dashboard: today, overdue, upcoming, follow-ups and productivity.
  - Task views: List, Kanban (drag and drop) and Calendar (drag to reschedule).
  - Task detail with snooze/reschedule, an extension request, completion with proof upload, an activity log, deadline history and comments.
  - Follow-ups, My extension requests, Productivity insights, Notifications, Settings, and a Sync center.
- **Admin portal:**
  - Organisation dashboard: workload, alerts, and escalate/reassign actions.
  - Org task manager with bulk actions.
  - Multi-employee/team assignment.
  - CSV/Excel bulk upload with dry-run validation.
  - Extension approvals.
  - Reports with PDF/Excel export.
  - Employees, Teams, Roles & permissions (dynamic RBAC), Categories & auto-numbering (e.g. `HR-0001`), Notification rules and escalation, and Organisation branding/whitelisting/carry-forward.

## Testing offline behaviour

Open **Settings → Developer tools**, or the **Offline & sync** page, and switch on *Simulate offline*. Then:

1. Create tasks and capture voice/text. The tasks are queued on the device, and the captures become drafts.
2. Switch back online. The queue syncs and the drafts are extracted and appear under **Pending review**.

**Reset demo data** in Settings restores the seed data.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check and production build |
| `npm run typecheck` | TypeScript only |
| `npm run lint` | oxlint |
