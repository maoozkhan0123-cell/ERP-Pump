# Petroleum Retail ERP — working repository

This repository has **Phase 0A domain artifacts** and a working **Next.js operations interface** backed by a development API. The API can use local SQLite or Supabase PostgreSQL. It covers a manual shift from opening through wet-stock review. The planned NestJS production API is still under construction.

See `docs/pakistan-pump-scope.md` for the expanded module checklist, current limits and remaining phase gates. New routes: `/cash-banking`, `/inventory`, `/station`. Optional repeatable office samples are in `apps/local-erp/seed-office.mjs` (all named DEMO); run seed scripts with `node --env-file=apps/local-erp/.env` to target Supabase, or without it to target local SQLite. Customer/supplier payments in the UI now post to the selected cash/bank account; non-fuel inventory sales and purchases post their linked records atomically.

## Read first

1. `docs/product-requirements-v1.1.md` — clarified first-release scope.
2. `docs/implementation-plan.md` — phases and exit gates.
3. `docs/reconciliation-rules.md` — physical fuel movement and variance rules.
4. `docs/open-decisions.md` — unresolved operational and regulatory decisions.
5. `Petrol_ERP_Codex_Build_Prompt_v2.md` — next-build instructions.

## Verify current code

Requires Node.js 24 (the local API uses `node:sqlite`). Run:

```sh
node --test packages/reconciliation/test/*.test.mjs packages/auth/test/*.test.mjs apps/local-erp/test/*.test.mjs
```

The reconciliation package accepts decimal **strings** for liters and returns three-place decimal strings. The auth helper checks tenant, branch, role, assignment dates, locked records, and independent material approval. Both packages have no external runtime dependencies. The API still needs to load real grants from PostgreSQL and scope all queries.

## Start the local operational MVP

Run `npm.cmd install`, `npm.cmd install --prefix apps/web`, then `npm.cmd run dev` on Windows and open `http://127.0.0.1:3000`. This starts the Next.js web app on port 3000 and the API on port 4000. When `apps/local-erp/.env` contains `ERP_DATABASE_URL`, all API reads and writes use the private `erp` schema in Supabase PostgreSQL. Without that variable, the API uses `apps/local-erp/data/local-erp.sqlite`. The web app has working overview, shifts, tanks/nozzles, wet-stock review, and operations report routes. The demo user selector has no passwords and is **not production authentication**. Customer/supplier bills, image evidence, cashbook, expenses, non-fuel inventory, attendance and maintenance registers are available. Payroll calculation, full accounting, live integrations, and the NestJS production API remain to be built.

## Database draft

### Supabase connection

For the supplied Supabase project, local, git-ignored configuration is in `apps/local-erp/.env` (`ERP_DATABASE_URL` for the running API), `packages/database/.env` (`DATABASE_URL` for the separate Prisma draft), and `apps/web/.env.local` (`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). In a database URL, percent-encode reserved password characters such as `@` (`%40`); the square brackets in Supabase's sample connection string mark a placeholder and should not be included. Never put the database password in a `NEXT_PUBLIC_` variable.

The direct database hostname normally resolves to IPv6. If your machine cannot connect over IPv6, copy the **Session pooler** connection string from Supabase's **Connect** dialog (port 5432) into both database env files. Its host and username differ from the direct connection string. The running API connects using TLS with the Supabase CA certificate in `certs/supabase-ca.crt`. Run `npm.cmd run db:check` for a rolled-back read/write check. To move a fresh local SQLite database into an empty Supabase `erp` schema, run `npm.cmd run db:migrate:sqlite`; the script refuses to overwrite an already populated target. The current local database was migrated to this project's `erp` schema on 2026-12-16. Do not run the separate draft Prisma migration against this schema.

In the Supabase Dashboard **Table Editor**, change the schema selector from `public` to `erp` to see the ERP tables. `public` has no ERP tables by design. In **SQL Editor**, `SELECT COUNT(*) FROM erp.branches;` should return `2`. From the project directory, `npm.cmd run db:inspect` prints counts for both schemas.

`packages/database/prisma/schema.prisma` and `packages/database/prisma/migrations/202612110001_initial_core/migration.sql` are a separate production data-model draft and are not used by the current API. Prisma schema validation passes. The Supabase-backed development API retains the existing demo user selector; production authentication, tenant isolation, and deployment controls are still required before public exposure. The `erp` schema is not part of Supabase's default exposed Data API schemas.

For a machine with Docker and pnpm available, copy `.env.example` to `.env`, change the local password in both `POSTGRES_PASSWORD` and `DATABASE_URL`, then run `docker compose --env-file .env up -d`. This command starts only a separate local PostgreSQL database and Redis; it does not change the API database selected by `ERP_DATABASE_URL`. Do not use these example credentials outside a local workstation.

## Local assumptions

The reference-photo enhancement adds `/forecourt/daily`, `/customers`, and `/purchases/bills`: printable meter/testing and dip registers, separate customer and supplier account books, bills, receipts/payments, date filters, and monthly statements. `apps/local-erp/seed-commercial.mjs` adds clearly marked sample ledgers; use `--env-file=apps/local-erp/.env` when running it against Supabase. See `docs/reference-enhancements.md` for implemented and remaining reference features.

- Pakistan is the initial market, PKR the base currency, English and Urdu the target UI languages.
- Confirmed: branch timezone defaults to `Asia/Karachi`, and the operational day boundary is 06:00 local time. Both remain configurable.
- Confirmed: shift meter totals are the authoritative fuel sale source for the first release. Transaction data is cross-check data.
- Confirmed: observed liters are the reconciliation basis; corrected liters are stored separately.
- Accounting preview is provisional in Phase 1. General-ledger posting begins in Phase 2 after accounting policy is approved.
- Regulatory adapters remain mock/sandbox until current official specifications and business registration are confirmed.

See `docs/open-decisions.md` for consequences and questions.
