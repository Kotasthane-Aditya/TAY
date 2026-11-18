# Technical Documentation: AI Task Manager Web Client

These are the documents for the React 19 + TypeScript client in `web/`. They are written against contract **v1** and the developer plan's task IDs (TM-001 to TM-082).

| # | Document | What it covers |
|---|---|---|
| 01 | [Routing & Navigation Map](./01-ROUTING-AND-NAVIGATION.md) | Every route with its guards and its required permission or account type, plus which role sees it. Also covers the guard pipeline and redirects, the permission model with dynamic RBAC, sidebar and mobile navigation, deep links, and 403 handling. |
| 02 | [State & Offline Architecture](./02-STATE-AND-OFFLINE-ARCHITECTURE.md) | The Zustand store map and the IndexedDB (Dexie) schema. Covers the offline outbox (FIFO, idempotency, id remapping, conflicts), sync triggers, the voice/text intake state machine, auth bootstrap, theming and branding, sequence diagrams, and Flutter equivalents. |
| 03 | [AI Confirmation Screen Spec](./03-AI-CONFIRMATION-SCREEN-SPEC.md) | Component-level UI/UX spec for `/app/capture/review`. Includes layout, wireframes, field mapping, validation, states, keyboard and accessibility rules, the copy deck, feedback events, edge cases, and the step-by-step flow. |
| 04 | [API Service Contracts](./04-API-SERVICE-CONTRACTS.md) | REST conventions and the error envelope. For every endpoint: permission, request and response schemas with JSON examples, errors, and the server-side rules a backend must reproduce. Also maps the frontend service layer and explains how to switch from the mock to a real backend. |

Where the code is the source of truth:

- **Types:** `web/src/types/models.ts` and `web/src/api/contracts.ts`
- **Endpoint behaviour:** `web/src/api/mock/server.ts`
- **Routing:** `web/src/routes/*`
- **State:** `web/src/store/*` and `web/src/offline/*`

Each document ends with a "known gaps / inconsistencies" section listing the places where the code and the intended behaviour differ.
