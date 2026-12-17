# AWS deployment: notes (draft input for the full guide)

> **These are notes**, collected while making the backend production-ready. They list the details that are
> easy to miss. They are not the full deployment guide.

## MySQL 8 / Amazon RDS

- **Parameter group first.** Create a custom DB parameter group with `log_bin_trust_function_creators = 1`
  *before* the first `db:migrate` or SQL import. RDS turns on binary logging when automated backups are on, and
  the RDS master user has no `SUPER`. Without the setting, `CREATE TRIGGER` in `001_initial_schema.sql` fails
  with **ERROR 1419**. A failed 001 leaves some tables behind. Drop and re-create the database, then run the
  migration again. `migrate.js` prints this hint.
- **Migration 000 is skipped** on MySQL ≥ 8.0.13. `UUID_TO_BIN`/`BIN_TO_UUID` are native, and the migration is
  recorded in `schema_migrations` as applied. MariaDB is treated as 5.5-style and still gets 000.
- **Native `UUID_TO_BIN` is strict.** It raises ER 1411 on a malformed id. The 5.5 stored function returned
  garbage and matched nothing. The error handler maps 1411 to 404 `NOT_FOUND`, so bad ids never become 500s.
  Most routes check `isUuid` first anyway.
- **sql_mode.** Every pooled connection sets `STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION`, which drops RDS's
  default `ONLY_FULL_GROUP_BY` (there are no `GROUP BY` queries; aggregation happens in JS) and `NO_ZERO_DATE`.
  The SQL export sets the same mode for its session.
- **Reserved words.** Reviewed every identifier in the migrations and queries: `event`, `source`, `status`,
  `type`, `kind`, `language`, `action` and `uses` are keywords but **not reserved** in MySQL 8, and none of
  `rank`, `groups`, `window`, `rows`, `system`, `lead` or `lag` is used as an identifier. No changes were needed.
- **`LIMIT ?` with prepared statements.** This fails on 8.0.22+ when you use `pool.execute`. The code always
  inlines numeric `LIMIT`/`OFFSET`. Keep it that way.
- **Charsets and collations.** Tables are `utf8mb4`, so on MySQL 8 the collation is `utf8mb4_0900_ai_ci`. That
  collation is case- and accent-insensitive like before, but uses NO PAD (trailing spaces count). The app trims
  input, so this has no effect. The `email`/`destination` columns use `utf8` (= `utf8mb3`). On MySQL 8 that only
  gives a deprecation warning; on 8.0.30+ `SHOW CREATE TABLE` shows `utf8mb3`. This is expected and harmless.
- **TIMESTAMP columns.** Sessions run in UTC (`time_zone = '+00:00'`). The export writes UTC values and sets
  `time_zone` the same way.
- **TLS and authentication.** MySQL 8.4 uses `caching_sha2_password` by default, and mysql2 supports it. Set
  `MYSQL_SSL=rds` to verify the server with the RDS CA bundle that ships with mysql2 (`aws-ssl-profiles`).
  Recommended, and required if the parameter group sets `require_secure_transport=ON`.
- **App user.** Create a dedicated user, e.g. `tay_app`, with the usual DML and DDL on the `tay` schema plus
  `TRIGGER` and `CREATE ROUTINE`. Don't run the API as the master user.

## SQL export → RDS

- Run the production seed (`SEED_*_PASSWORD` set), then `npm run db:export-sql`. This writes
  `../deploy/database/tay_database.sql`.
- Import into an **empty** database with `mysql --default-character-set=utf8mb4 tay < tay_database.sql`. The
  file header has the steps. Afterwards, `npm run db:migrate` reports "up to date".
- The export refuses to include `*_encrypted` values. The production seed creates none: there are no tasks, and
  it doesn't create a join link. So production can and should use a **new** `FIELD_ENCRYPTION_KEY_BASE64`.
- `organization_invites` is not exported. `GET /org/invite` creates a new link the first time an admin opens
  the join-link settings (`ensureInvite`; verified locally against the seeded DB). If an invite token can't be
  decrypted because the key changed, the API now issues a fresh link with the same settings instead of
  answering 500.
- Tested: import into a scratch database succeeds, permissions are not duplicated (the schema's permission
  catalogue is replaced by the exported rows), and there are no orphan `role_permissions`.

## Email (Amazon SES SMTP)

- Verify the domain `tay.co.in` in SES (Easy DKIM CNAMEs, plus SPF and DMARC records) in the same region as
  `SMTP_HOST` (e.g. `email-smtp.ap-south-1.amazonaws.com`).
- **The SES sandbox only delivers to verified addresses.** Request production access before launch, or sign-up
  OTPs to real users will fail. The API then answers 503 "We couldn't send the verification email…".
- Create SMTP credentials in the SES console. They are not the IAM access keys: the SMTP password is derived from
  them. Put them in `SMTP_USER`/`SMTP_PASS`. Port 587 with STARTTLS is required (`requireTLS`).
- `MAIL_FROM` must be on the verified domain. Emails load the logo from `${APP_URL}/brand/tay-logo-light.png`,
  so that file must be publicly reachable through CloudFront.
- Without `SMTP_HOST`, production still boots. It logs an error, and register, OTP resend, password forgot and
  join-link sign-ups answer 503 `SERVICE_UNAVAILABLE`.

## S3 uploads

- Use a private bucket with Block Public Access on and default encryption SSE-S3. The API also sends
  `ServerSideEncryption: AES256`. Uploads are keyed `uploads/<uuid>`.
- **Bucket CORS is not needed for downloads.** Presigned GET links are opened as `<img src>` or links, not
  fetched with XHR. Add CORS only if the client ever `fetch()`es file URLs.
- Credentials come from the EC2 instance role (`deploy/iam/ec2-instance-policy.json`; replace the bucket name).
  Don't set AWS keys in the env file.
- Presigned URLs expire after 1 h (`FILE_URL_TTL_SECONDS`), so clients must re-fetch tasks to refresh them. That
  is already how local signed URLs work.
- Existing local files (`backend/storage/<2 chars>/<uuid>`) map to `s3://bucket/uploads/<uuid>` if you migrate
  them (flatten the directory level).

## EC2 / Nginx / systemd

- The API binds to `127.0.0.1:3000` (`HOST`). Set `TRUST_PROXY=1` for the supplied single-Nginx proxy setup;
  production startup requires this setting explicitly. The API does not trust forwarded IP headers by default,
  and `TRUST_PROXY=true` is rejected because it trusts client-supplied forwarding chains. Nginx terminates TLS
  and **overwrites** `X-Forwarded-For` with
  `$remote_addr`, so clients can't spoof their IP for rate limits. With an ALB in front, switch to
  `$proxy_add_x_forwarded_for` and set `TRUST_PROXY=2`.
- Rate limits are kept in memory per process. With more than one instance, each instance has its own budget;
  use a Redis store if that matters.
- The `tay-api.service` unit uses `ProtectSystem=strict`, so the local storage driver needs
  `STORAGE_DIR=/var/lib/tay/storage` (listed in `ReadWritePaths`).
- Don't `source` `/etc/tay/backend.env` in bash: `MAIL_FROM` contains `<` and `>`. The deploy script runs
  migrations through `systemd-run -p EnvironmentFile=…`, the same way the services read the file.
- The worker (`tay-worker.service`) needs Redis (e.g. ElastiCache). Without Redis, leave the unit disabled.
- `pnpm-workspace.yaml` now sets `allowBuilds: msgpackr-extract: false`, an optional native accelerator for
  bullmq. The old placeholder value made `pnpm install` exit with `ERR_PNPM_IGNORED_BUILDS`.

## Web (S3 + CloudFront)

- `deploy/scripts/deploy-web.sh` builds with `VITE_API_BASE_URL=https://api.tay.co.in/api/v1`. The web app uses
  npm (`package-lock.json`). Hashed `assets/*` are cached for a year. `index.html`, `site.webmanifest` and
  `robots.txt` are uploaded no-cache, and `brand/*` and icons are cached for one day.
- The SPA routes `/join/<token>`, `/forgot-password`, `/login` and `/app/...` need the 403/404 → `/index.html`
  (200) error responses (`deploy/cloudfront/spa-error-responses.json`). Emails link to `/login` and
  `/forgot-password`.
- `CORS_ORIGINS` must list the exact web origins (`https://tay.co.in`, plus `https://www.tay.co.in` if it is
  served).
