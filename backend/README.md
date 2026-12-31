# tay.co.in — Backend API

Node.js/Fastify backend for multi-tenant task management: dynamic RBAC, AI task intake (Google Gemini with a built-in fallback), an expenses rough book, birthdays & work anniversaries, notifications and scheduled automation.

It implements **contract v1**, the REST API the React client in `../web` calls. The contract is documented in `../docs/04-API-SERVICE-CONTRACTS.md`, and `npm run contract:check` verifies that every client endpoint is routed.

## Run locally

1. **Configure.** Copy `.env.example` to `.env`. Set the MySQL connection and replace both secrets:
   - `JWT_SECRET`: 32 or more random bytes.
   - `FIELD_ENCRYPTION_KEY_BASE64`: a base64-encoded 32-byte key, e.g. from `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
2. **Start MySQL (5.5 or newer).** Use `docker compose up -d`, or point `.env` at an existing server, then run `npm run db:create`. Redis is **optional**: leave `REDIS_URL` empty to run the API without background jobs.
3. **Install:** `pnpm install` (or `npx pnpm@11 install`).
4. **Create the schema and demo data:** `npm run db:migrate`, then `npm run db:seed:demo` (Acme demo data). `npm run db:seed` is the production bootstrap seed (see "Production").
5. **Start the API:** `npm run dev`. Swagger UI is at http://localhost:3000/docs and the health check at `/health`.
6. **Start the worker (optional, needs Redis):** `npm run worker`. Run a single job once without Redis with `npm run job -- refresh-overdue`.
7. **Point the web client at the API.** In `../web/.env.local` set `VITE_API_BASE_URL=http://localhost:3000/api/v1`, then run `npm run dev` in `../web`.

## Gemini API key (AI task understanding)

The API uses **Google Gemini** to turn voice/text into structured tasks (`POST /ai/extract`), to polish a rough task typed into the form (`POST /ai/polish-task`), to choose who an organisation task is for (`POST /ai/suggest-assignees`) and to read expenses ("I had an expense of 450 for a taxi", `POST /ai/parse-expense`). Without a key everything still works through the built-in rules engine.

1. Get a key from Google AI Studio (https://aistudio.google.com/apikey).
2. Put it **only** in `backend/.env` (never in the web client or in git; `.env` is git-ignored):
   ```
   AI_PROVIDER=gemini
   GEMINI_API_KEY=paste-your-key-here
   # optional
   GEMINI_MODEL=gemini-3.6-flash      # default: the current stable Flash model
   GEMINI_TIMEOUT_MS=12000            # per request; one retry on 429/5xx
   ```
3. Restart the API (`npm run dev` / `npm start`). The startup log prints `AI provider ready` with the provider and model (never the key).
4. Verify: `curl http://localhost:3000/health` should show `"ai": { "provider": "gemini", "model": "gemini-3.6-flash", "keyConfigured": true }`. Every AI response also carries `provider: "gemini"` (or `"heuristic"` when the fallback answered).

**Fallback.** If the key is missing, `AI_PROVIDER` is not `gemini`, or a call times out, hits a quota/network error, is blocked or returns invalid JSON, the request is answered by the heuristic extractor (`provider: "heuristic"`) — users never see an error. The failure code (e.g. `GEMINI_TIMEOUT`, `GEMINI_QUOTA`, `GEMINI_HTTP_400` for an invalid key) is stored in `ai_intake_runs.error_code`, and the run row records the provider and model that actually answered.

**Data privacy.** With a key configured, the text users dictate or type for tasks and expenses, the workspace's category names and the user's timezone, and for organisation tasks the names, posts, roles, departments and teams of the people under the user (never their ids, emails or phone numbers), are sent to Google's Gemini API. Check that this is acceptable for your organisation and Google's data-use terms for your API tier. Logs contain only lengths, status codes and latency — never the key or the user's text. Inputs are stored encrypted in `ai_intake_runs`.

Demo accounts after seeding all use the password `Demo@1234`:

| Email | Role |
|---|---|
| `admin@acme.test` | Administrator |
| `manager@acme.test` | Manager |
| `employee@acme.test` | Employee |
| `individual@demo.test` | Individual |
| `rohit@acme.test` | Pending join request: cannot sign in until an admin approves it |

The seed also prints the Acme **join link** (`Join link: http://localhost:5173/join/<token>`). The token is random on every seed; admins can view it again under the join-link settings (`GET /org/invite`).

In development the API also returns OTP codes as `devCode`, so you don't need an email provider.

`npm run db:reset` (= `node src/scripts/reset.js --yes --demo`) drops every table, re-migrates and loads the demo data. Without `--demo`, `reset.js` loads the production seed instead (needs the `SEED_*_PASSWORD` variables). It is for development only and refuses to run when `NODE_ENV=production`.

**E2E smoke test:** run `node src/scripts/reset.js --yes --demo`, start the API with `RATE_LIMIT_ENABLED=false` (the test signs in many times), then `npm run test:e2e` (`API_URL` defaults to `http://localhost:3000/api/v1`).

## Scripts

| Script | Purpose |
|---|---|
| `dev` / `start` | API server |
| `worker` | BullMQ worker: overdue refresh, carry-forward, escalation, due notifications, celebrations (08:00) |
| `db:migrate` | Apply `db/migrations/*.sql` in order |
| `db:seed` | Production bootstrap seed: org "tay.co.in" + one login per role (passwords from `SEED_*_PASSWORD`; safe in production) |
| `db:seed:demo` | Acme demo data (dev only) |
| `db:reset` | Wipe, migrate and load the demo data (dev only) |
| `db:export-sql` | Export the current DB as one MySQL 8 SQL file (`../deploy/database/tay_database.sql`) for RDS |
| `db:backfill-hierarchy` | After migrating an existing DB to 004: give older business orgs default posts and a join link (idempotent) |
| `test` | Unit tests (`node --test`): Gemini provider (mocked `fetch`), production config validation, rate-limit envelope, mailer templates and OTP delivery (fake transport), S3 driver (mocked client), production app (no /docs, headers, 503s), migration/export helpers |
| `test:e2e` | End-to-end smoke test (63 checks across all roles: hierarchy and join link, AI, expenses, celebrations) against a running API and seeded DB |
| `db:create` | Create the configured database (utf8mb4) |
| `routes` | Print the route table (no DB needed) |
| `contract:check` | Verify every endpoint used by `web/src/api/services.ts` is routed |
| `job <name>` | Run one automation job once without Redis (e.g. `npm run job -- celebrations`) |

## Layout

```
src/
  app.js            Fastify setup (CORS, JWT, multipart, Swagger, error envelope), routes under /api/v1
  server.js         Wires dependencies { config, db, cipher, queues, storage, aiProvider }
  worker.js         BullMQ workers + repeatable schedules
  http/             errors.js (contract error envelope, zod → 422 field errors), auth.js (JWT → request.auth, permission guards),
                    session.js (sessions + OTP delivery), rateLimit.js (limits + RATE_LIMITED envelope), logger.js (pino options, redaction)
  domain/           users (contract User + permissions), tasks (read model + visibility), taskCommands (create/assign/…),
                    activity (audit log + in-app notifications), provision (orgs, default roles/categories/rules/posts/join link),
                    hierarchy (posts tree, join link tokens, join notifications), mappers
  routes/           auth, tasks, extensions, files, ai, insights (dashboards/reports), org, people (+ celebrations), notifications,
                    hierarchy (public join link, posts, join-link settings, join requests), expenses (rough book)
  ai/               provider factory, GeminiAiProvider (REST, JSON schema, zod validation, heuristic fallback),
                    HeuristicAiProvider (rules + chrono-node; tasks, polish, expenses), AiIntakeService (runs + feedback)
  automation/       jobs.js — refresh-overdue, carry-forward, escalate-overdue, due-notifications, celebrations
  lib/              crypto (AES-256-GCM field encryption), storage (local disk + HMAC URLs, or S3 + presigned URLs), mailer (SMTP/SES),
                    mail-templates (branded HTML + text emails), ids, timezone, dates (YYYY-MM-DD helpers)
db/migrations/      001 initial schema · 002 auth sessions · 003 contract v1 · 004 hierarchy & join link · 005 expenses & celebrations
```

## Database compatibility

The schema and queries run on **MySQL 5.5.x up to 8.x**. The local development server is 5.5.44. To support 5.5:

- **UUID functions.** `UUID_TO_BIN`/`BIN_TO_UUID` are provided as deterministic stored functions (`db/migrations/000_mysql55_compat.sql`). On MySQL ≥ 8.0.13 `npm run db:migrate` skips 000 (records it as applied) and the native functions are used. Native `UUID_TO_BIN` rejects malformed ids (ER 1411); the API maps that to 404 instead of 500.
- **Triggers & binary logging.** 001 creates `BEFORE INSERT` triggers. With binary logging on (MySQL 8 default; RDS with automated backups) a non-SUPER user needs `log_bin_trust_function_creators = 1` (RDS parameter group; `docker-compose.yml` sets it). `migrate.js` prints this hint on ER 1419.
- **JSON.** JSON data is stored in `TEXT` columns and parsed by the application. No `JSON_*` SQL functions are used.
- **Timestamps.** They have second precision. `created_at` on tables that also have `updated_at` is filled by a `BEFORE INSERT` trigger.
- **Charsets.** Tables use `utf8mb4`. Indexed email columns use `utf8` to fit 5.5's 767-byte index limit.
- **Session settings.** Every connection runs `time_zone = '+00:00'` and strict `sql_mode` (`src/db.js`).

MySQL 5.5 has been end-of-life since 2018. Use MySQL 8 in production (Amazon RDS MySQL 8.0/8.4).

## Key behaviour

- **Tenancy.** Every user works inside an organisation. Individual accounts get a personal workspace organisation at onboarding, and the JWT carries `orgId`. Tasks are visible to their creator and assignees, or to anyone holding `task.view_all`.
- **RBAC.** Permission codes match the client: `task.create`, `task.assign`, `task.bulk`, `task.delete_any`, `task.view_all`, `extension.approve`, `employee.manage`, `role.manage`, `category.manage`, `org.manage`, `branding.manage`, `notification_rules.manage`, `report.view`, `report.export`, `expense.view_all`. Roles are per organisation and editable, and changes apply on the next request.
- **Sessions.** Access tokens last 15 minutes; refresh tokens last 30 days, are rotated and single-use, and are revoked on logout and on password reset.
- **Offline-safe writes.** `POST /tasks` is idempotent on `clientId`. Task writes need the current `version`; a mismatch returns 409 `VERSION_CONFLICT` with the server's copy.
- **AI.** Extraction returns editable drafts only (tasks and detected expenses); nothing is saved until the client confirms by creating the task or expense. Runs and user corrections are stored in `ai_intake_runs` and `ai_feedback` for accuracy KPIs. Gemini is used when configured (see above), else the heuristic.
- **Expenses (rough book).** `GET/POST /expenses`, `PATCH/DELETE /expenses/:id`, `GET /expenses/summary`. Anyone can log their own entries (`POST` is idempotent on `clientId`). `scope=team` needs a business account and `expense.view_all` (system Administrator and Manager roles) and is read-only: only the owner can edit or delete an entry. Amounts are `DECIMAL(12,2)`, returned as JSON numbers; the default currency is `organizations.currency` (`PATCH /org { currency }`, default INR).
- **Birthdays & work anniversaries.** `users.date_of_birth` and `organization_memberships.joined_on` (set via `PATCH /me`, `/employees`, the join link; `joined_on` defaults to the approval/creation day). `GET /people/celebrations?days=30` (needs `employee.manage` or `task.view_all`) lists upcoming occurrences in the org timezone without birth years. The daily `celebrations` job notifies admins and managers in-app.
- **Security.** Descriptions, completion notes, extension reasons, support messages and AI inputs are encrypted at rest. Files are served only through HMAC-signed, time-limited URLs.

## Organisation hierarchy & join link

- **Posts are not access roles.** Business orgs keep a tree of posts (`designations`, e.g. Director → Manager → Executive; new orgs get this default, and the creator holds the top post). Each post may map to an access role. The mapping is applied only when an admin approves or edits a member.
- **Join link.** Each org has one active link, `{web}/join/{token}`. The token is 24 random bytes. It is stored AES-GCM-encrypted (so admins can view it again) plus a SHA-256 hash for lookup. Regenerating revokes the old token. Unknown and disabled tokens return a generic 404.
- **Approval (default on).** Joiners become *pending* members (inactive) and cannot sign in. Login says their request is waiting. An admin with `employee.manage` approves the request and picks the access role (default: the post's mapped role, else the link's default).
- **Approval off.** Joiners are admitted immediately with the link's default role only, never the role of the post they picked. That default role may not carry `employee.manage`, `role.manage` or `org.manage`.
- **New posts.** Posts that joiners add are `pending_review` and hidden from the join page. Same-named posts (case- and whitespace-insensitive) are reused. Admins approve these posts or merge them into existing ones.
- **New accounts** stay unverified until the email OTP is entered. Admins are notified, and the request becomes visible, only after verification.
- **Upgrading an existing database:** run `npm run db:migrate`, then `npm run db:backfill-hierarchy`. The migration alone also keeps the API working: the link is created on first `GET /org/invite`, and members without a post are fine.

See `docs/04-API-SERVICE-CONTRACTS.md` §17a for the endpoints.

## Production (AWS: EC2 + RDS MySQL 8 + S3)

Deployment artefacts live in `../deploy/` (Nginx, systemd units, production env template, deploy scripts, IAM policy, CloudFront SPA error pages). Notes on non-obvious details: `docs/DEPLOY-AWS.md`.

- **Fail-fast config.** With `NODE_ENV=production` the API refuses to start when `JWT_SECRET` is missing/default/shorter than 32 chars, `FIELD_ENCRYPTION_KEY_BASE64` is missing or the all-zero dev key, MySQL settings are missing, `CORS_ORIGINS` is empty, `TRUST_PROXY` is missing/invalid, or `STORAGE_DRIVER=s3` lacks `S3_BUCKET`/`AWS_REGION`. It warns about non-https `API_PUBLIC_URL`/`APP_URL`, localhost CORS origins and a missing `SMTP_HOST`. `devCode` is never returned in production.
- **Hardening.** `@fastify/helmet` (no CSP for the JSON API; HSTS in production; `Cross-Origin-Resource-Policy: cross-origin` so the web app can embed files). `@fastify/rate-limit`: 300 req/min per IP globally; login 10/min per IP+email; register, password forgot, OTP resend and join-link POST 5/min per IP; OTP verify 10/min per IP. A 429 is `{ error: { code: 'RATE_LIMITED', message, requestId } }`. Limits are per process (in memory). Swagger UI `/docs` only outside production or with `ENABLE_API_DOCS=true`. JSON logs at `LOG_LEVEL`, with authorization/cookies/passwords/tokens/OTP codes redacted and join-link tokens and file signatures stripped from logged URLs.
- **Email (SMTP, e.g. Amazon SES).** OTPs (sign-up, password reset), join request received / approved / declined, and a welcome email for employees added by an admin (they set a password through `${APP_URL}/forgot-password`; outside production such accounts keep the `Demo@1234` password). Without SMTP, development logs the OTP and returns `devCode`; production answers 503 `SERVICE_UNAVAILABLE` on OTP endpoints. A failed OTP send also answers 503 and leaves no usable challenge. `/health` reports `email.configured` and `storage.driver`.
- **Storage.** `STORAGE_DRIVER=s3` stores uploads in a private bucket (SSE AES256, key `${S3_PREFIX}<id>`) using the EC2 instance role; attachment URLs are presigned GETs (1 h).
- **Production seed.** `SEED_ADMIN_PASSWORD=… SEED_MANAGER_PASSWORD=… SEED_EMPLOYEE_PASSWORD=… SEED_INDIVIDUAL_PASSWORD=… npm run db:seed` creates org "tay.co.in" (Asia/Kolkata, INR) with `admin@tay.co.in` (Administrator, Director), `manager@tay.co.in` (Manager), `employee@tay.co.in` (Employee, Executive, reports to the manager) and `individual@tay.co.in` (personal workspace). It refuses if any of them exists (`--force` creates only missing accounts and resets existing passwords). Passwords are never printed.
- **SQL export.** `npm run db:export-sql` writes a MySQL 8 import file: schema (001–005), `schema_migrations` rows for all migrations, and data for every table except refresh_tokens, otp_challenges, password_reset_tokens, organization_invites, ai_intake_runs, ai_feedback, notification_deliveries, support_tickets and notifications. It refuses to export encrypted (`*_encrypted`) values unless `--allow-encrypted` is passed.

### Environment variables added for production

| Variable | Default | Purpose |
|---|---|---|
| `LOG_LEVEL` | `info` | pino level |
| `HOST` | `0.0.0.0` | listen address (`127.0.0.1` behind Nginx) |
| `TRUST_PROXY` | `false` | trusted proxy hop count (e.g. `1` for one Nginx proxy); `false` ignores forwarded IP headers, and `true` is rejected |
| `APP_URL` | `https://tay.co.in` in production, else the first CORS origin | links and logo in emails |
| `ENABLE_API_DOCS` | `false` | Swagger UI in production |
| `MYSQL_SSL` / `MYSQL_SSL_CA` / `MYSQL_POOL_SIZE` | off / – / 20 | `rds` = verify with the Amazon RDS CA bundled in mysql2 |
| `RATE_LIMIT_ENABLED` | `true` | `false` disables all limits (tests) |
| `RATE_LIMIT_GLOBAL_MAX` / `RATE_LIMIT_LOGIN_MAX` / `RATE_LIMIT_SENSITIVE_MAX` / `RATE_LIMIT_OTP_VERIFY_MAX` / `RATE_LIMIT_WINDOW_MS` | 300 / 10 / 5 / 10 / 60000 | limits |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | – / 587 / true only on 465 | SMTP (STARTTLS required on 587) |
| `MAIL_FROM` / `MAIL_REPLY_TO` | `tay.co.in <no-reply@tay.co.in>` / – | sender |
| `STORAGE_DRIVER` / `S3_BUCKET` / `S3_PREFIX` / `AWS_REGION` / `FILE_URL_TTL_SECONDS` | `local` / – / `uploads/` / – / 3600 | file storage |
| `SEED_ADMIN_PASSWORD`, `SEED_MANAGER_PASSWORD`, `SEED_EMPLOYEE_PASSWORD`, `SEED_INDIVIDUAL_PASSWORD` | – | production seed only |

## Not yet implemented

- Push and SMS sending adapters. Task notification deliveries are queued in `notification_deliveries`; the transactional emails above are sent directly.
- A speech-to-text provider. `/ai/transcribe` returns 503 unless the client sends a browser transcript.
- Google/Outlook calendar sync.
- A shared rate-limit store: limits are per API process. With several instances, configure a Redis store for `@fastify/rate-limit`.
