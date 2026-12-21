# Multi-business ERP transformation

## Current-state audit (18 December 2026)

The repository is two applications: Next.js 15 in `frontend/` and NestJS 10 with Prisma 6 in `backend/`. PostgreSQL holds the pump records. `PostingService` is the only journal writer and `InventoryService` manages weighted-average stock. The database schema, API, and navigation are centred on `Station`. The global guard validates `X-Station-Id` against `UserStation`, then applies the user's global role and optional station permissions. This protects existing station endpoints, but it does not represent a legal company or workspace, allow a non-pump location, or support independent company membership. The UI has a station switcher and a pump-specific sidebar. Existing reports and accounting can be reused for the fuel pack; they are not a shared cross-industry ledger yet.

`README.md` is absent. `CLAUDE.md`, `docs/SPEC.md`, and `docs/API.md` describe the current pump implementation. A separate future API contract must document shared ERP modules without changing the meaning of existing pump endpoints. The current global `ADMIN` role and unscoped `/users` administration must be replaced with workspace/company authority before multi-tenant production rollout.

## Target information architecture

```text
Workspace (owner and billing account)
  Company (legal books, currency, tax, fiscal year, module selection)
    Branch (location, staff access, warehouses and registers)
      Station (fuel pack only; legacy pump IDs and data retained)
```

The organization foundation is additive. An existing `Station` has an optional, unique `branchId`. Existing stations remain null until their company mapping has been confirmed. New pump businesses create a linked station; retail, wholesale, and service branches do not. Membership is explicit at company and branch level. A company switch clears all client query caches. All new endpoints must derive scope from authenticated membership, and `X-Company-Id`/`X-Branch-Id` are selectors only. Existing pump endpoints continue to use `X-Station-Id`, with company and branch grants required once a station is mapped.

The module registry defines available modules and dependencies. The fuel pack can only be enabled for a petrol pump. Inventory is mandatory for pump, retail, and wholesale; it is optional for services. Backend guards, not menu visibility, authorize access.

## Visual direction

Use a calm, high-contrast business interface with a compact navigation rail, clear company and branch context, dense but legible tables, and prominent task actions. The dashboard should prioritize the selected company's real receivables, cash position, pending work, and operational alerts. Forms should group identity, commercial terms, lines, and posting controls; status and journal impact should be obvious before posting. Build and review one dashboard, list, detail, and transaction form before applying the design system across modules. Desktop and tablet are primary; essential approvals and lookups must work on mobile.

## Safe migration gate

1. Take a consistent database backup and record its restore procedure. Never run `prisma migrate reset`, `db push --force-reset`, or demo seeding against Supabase.
2. Produce a read-only station mapping report with station ID, code/name, existing legal identifiers, user memberships, account count, journal count, stock quantities, and attachments.
3. Ask the owner to assign each existing station to a workspace, legal company, and branch. Do not infer shared legal ownership from an administrator having access to several stations.
4. Apply the additive organization migration in isolated staging, then create the confirmed mapping. Existing primary keys and journal lines remain unchanged.
5. Reconcile pre/post counts, trial balance, account balances, receivables, payables, cash/bank, stock quantities and valuation, pump control balances, attachments, and audit rows. Stop on any mismatch.
6. Run cross-company and cross-branch authorization tests, then deploy an isolated preview with test data. Production migration and promotion require explicit approval after the preview is reviewed.

No organization migration or data backfill in this worktree has been applied to production.

## Vertical-slice roadmap

1. Organization foundation: additive schema, memberships, module registry, organization API, pump branch guard, company/branch selector and onboarding. Prove denial of unauthorized access.
2. Shared catalog, contacts, and double-entry company ledger with document numbering. Keep all monetary arithmetic in `Decimal` and preserve `PostingService` as the posting boundary.
3. Sales quotation, order, invoice, payment and reversal; purchase order, receipt, bill and payment; inventory and POS. Complete retail workflow end to end.
4. Service quotation, approval, project/work execution, invoice, payment and profitability, without stock screens.
5. Reporting, permissions, audit, attachments, responsive design system, and migration reconciliation. Validate pump workflow remains intact.
6. Isolated preview and browser review. Promote only after the owner approves.

## Known foundation limitations

The additive organization schema does not itself make the existing station tables company-scoped. They retain station scope until a confirmed mapping and explicit backfill. The shared ERP core, cross-company reporting, full onboarding, company-specific roles on legacy controllers, and redesigned screens are separate vertical slices and must not be described as complete while pending.
