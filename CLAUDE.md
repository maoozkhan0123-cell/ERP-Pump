# Petrol Pump ERP

Multi-station filling-station ERP for Pakistan. Full spec: `docs/SPEC.md`. API contract: `docs/API.md`.

## Layout (two separate apps, no monorepo tooling)
- `backend/` is NestJS 10 + Prisma 6 + PostgreSQL. API on http://localhost:4000/api, Swagger at /api/docs.
  - `prisma/schema.prisma` holds every model for every phase. Change it with `pnpm migrate --name <x>`.
  - `src/core/` holds the shared services: PostingService, InventoryService (weighted average), AuditService, AccountsSetupService (system accounts via `SYS` keys), BalancesService.
  - `src/common/` holds the guards (AuthGuard: JWT + `X-Station-Id` station access + role + module permission), the decorators (`@ReqCtx()`, `@StationId()`, `@Perm()`, `@Roles()`, `@NoStation()`, `@Public()`), the Zod pipe, and the decimal and date helpers.
  - Feature folders: `src/operations/*` (masters, shifts, meters, dips), `src/finance/*` (accounts, vouchers, sales, purchases, day close), `src/reports/*` (reports, dashboard). Each workstream registers its modules in `src/modules/<name>.module.ts`.
- `frontend/` is Next.js 15 (App Router) + Tailwind + TanStack Query/Table. It runs on http://localhost:3001 and proxies `/api/*` to the backend.

## Run
On Windows, run `start.bat` from the project root. It installs missing packages,
creates the local backend `.env` from the example, starts the bundled database,
applies migrations, generates Prisma Client, creates a clean station, and starts both apps.
For an existing Supabase project, see `docs/SUPABASE.md`; the startup script skips the bundled database when `DATABASE_URL` points to a remote host.

```
cd backend
pnpm db:start            # bundled PostgreSQL on :5434 (postgres/postgres), keep running
pnpm migrate             # apply migrations
pnpm seed                # admin user + clean station; SEED_DEMO=true adds sample data
pnpm dev                 # API :4000
cd ../frontend
pnpm dev                 # UI :3001
```
Tests: `cd backend && pnpm test` (automatically migrates the isolated `_test` database from `DATABASE_URL_TEST`, or the local default; tests create their own stations).

## Accounting rules (non-negotiable)
- Only `PostingService.post/reverse` writes Journal and JournalLine rows. Never call `tx.journal.create` or `tx.journalLine.create` anywhere else.
- Each document save runs inside one `prisma.tx(async tx => ...)`: document, stock movements, journal, and audit log together.
- No hard deletes of posted documents. Use status=DELETED + deletedAt, `posting.reverseSource()` + `inventory.reverseSource()`, and an audit log entry with action DELETE and the before JSON.
- An edit reverses and reposts in the same transaction. The docNo stays the same.
- Stock goes through `InventoryService` (receive, issue, adjust, reverseSource), which uses weighted-average cost.
- Money uses Decimal(18,2), liters Decimal(18,3), and cost rates Decimal(18,4). Use `D()`, `money()`, `liters()`, and `P()` from `src/common/decimal.ts`, never JS floats. The API returns decimals as strings.
- Business dates are `@db.Date` (UTC midnight). Use `toDateOnly()` and `ymd()` from `src/common/dates.ts`. The timezone is Asia/Karachi. A night shift belongs to the date it started.
- Closed days and closed financial years are rejected by PostingService unless the user is an admin.
- Pump Sales Control flow:
  - Meter sales Dr PSC.
  - Credit sales, collections (cash sale, card, bank), and the shift-close cash handover Cr PSC.
  - Short or excess goes to Cash Short/Excess or to the nozzle man's account.
  - After shift close, PSC for the shift is 0.

## Conventions
- Validate bodies with `@Body(new ZodPipe(schema))`. Decimal inputs use `zDec`/`zDecPos`, which give strings.
- Every create, update, and delete calls `audit.log(tx, ctx, ACTION, Entity, id, before, after)`.
- Guard every controller method with `@Perm('<module>', 'view'|'add'|'edit'|'delete'|'print')`.
- No mock data, no TODO stubs, no placeholder UI.
