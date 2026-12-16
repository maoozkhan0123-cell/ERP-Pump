# Architecture and boundaries

The target is a modular monolith with a separately deployed edge collector. PostgreSQL is the authoritative business database. Browser clients call the API; they do not speak to pump hardware or external regulators. Phase 0A supplies contracts and a core schema; the services in the diagram are planned for Phase 0B onward.

```mermaid
flowchart LR
  Browser[Next.js web and PWA] --> API[NestJS REST API]
  API --> Auth[Identity and policy]
  API --> Ops[Shift and forecourt]
  API --> Stock[Stock and reconciliation]
  API --> Finance[Accounting and posting]
  API --> PG[(PostgreSQL)]
  API --> Files[(S3-compatible files)]
  API --> Queue[(Redis / BullMQ)]
  Queue --> Worker[Integration and export worker]
  Worker --> External[FBR / WhatsApp / OGRA adapters]
  Devices[ATG and dispensers] --> Edge[Edge gateway and durable local queue]
  Edge --> API
```

## Rules across modules

1. Every command carries an authenticated tenant and authorized branch context. The API checks record ownership and status; database access is tenant scoped and indexed. PostgreSQL row-level security is planned as a second isolation layer before production.
2. Writes that affect stock, status, and audit occur in one database transaction. Source IDs and idempotency keys prevent duplicate receipts and device events.
3. Domain arithmetic uses decimal strings or scaled integers. UTC stores instants; branch timezone and day boundary determine operational dates.
4. Effective-dated product, tank, nozzle, price, and policy assignments are resolved at event time. Posted records keep snapshots.
5. The reconciliation module accepts normalized movements and returns deterministic values. It does not query the database or call integrations.
6. The edge gateway signs normalized envelopes; the API validates signature, sequence, timestamp, schema, and duplicate keys before processing.
7. External adapters store requests, responses, retries, and final accepted results. Provider success is never inferred from a queued job alone.

## First implementation layout

```text
apps/web             browser UI (Phase 0B)
apps/api             modular REST API (Phase 0B)
apps/worker          asynchronous jobs (Phase 3)
apps/edge-gateway    local hardware collector (Phase 3)
packages/database    Prisma schema and SQL migration
packages/reconciliation  exact-decimal domain engine
docs                 requirements, contracts, decisions, delivery plan
```

## Operational integrity

The first vertical slice writes raw readings, validated movements, a calculation snapshot, a review event, and an audit event. Recalculation must be reproducible from versioned input IDs and rule version. A changed input creates a new calculation version until lock; a locked result is corrected only by linked adjustment/reversal.
