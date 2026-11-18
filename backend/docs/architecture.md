# Backend architecture

## Trust boundaries

`Client -> TLS termination -> Fastify API -> MySQL/Redis/provider adapters`. TLS is mandatory at the ingress; the API must trust proxy headers only from the load balancer. JWTs are short-lived and contain `sub`, `orgId`, and a membership version. Every tenant-scoped query requires `organization_id`.

Sensitive free text is encrypted with AES-256-GCM before MySQL persistence. Store the base64 32-byte field key in a KMS/secret manager, rotate by adding a key id envelope, and never log plaintext, authorization headers, OTPs, prompts, or transcripts. Object storage uses private buckets, server-side encryption, and time-limited download URLs.

## RBAC

Permissions are capability strings (for example `tasks:create`, `tasks:read:any`, `tasks:assign`, `admin:roles:write`). A membership has roles within one organization; role permissions are evaluated centrally in `requirePermission`. Ownership checks are separate from role checks, allowing `tasks:read:own` without granting organization-wide access.

## Async processing

The API writes transactional state then enqueues an idempotent BullMQ job. A worker has four repeatable jobs: status refresh, reminders/follow-ups, carry-forward, and escalation. Each selects due rows with a state predicate, records an audit event, and uses unique database keys plus BullMQ job ids to make retries safe. Notification delivery is an outbox-style table with exponential retry and per-channel adapters.

## AI contract

STT and LLM implementations implement provider interfaces. The extractor receives timezone, locale, a reference instant, and enabled categories. It must return validated JSON only. A deterministic date parser can resolve simple ISO dates before/after LLM calls. Ambiguous extraction is marked for confirmation, not auto-saved. Persist provider/model/prompt version, confidence, raw result, and user corrections for evaluation.

## Analytics and calendar

Analytics use indexed aggregate queries or a read replica/materialized daily summary once volume warrants it. Calendar synchronization uses a `calendar_connections` + `calendar_event_links` module with OAuth refresh-token encryption, provider cursors, idempotency keys, and conflict policy; it is intentionally adapter-based rather than coupled to task CRUD.
