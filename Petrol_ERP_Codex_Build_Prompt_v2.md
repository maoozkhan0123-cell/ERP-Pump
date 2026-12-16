# Petroleum ERP build prompt v2 — phased execution

Use `Petroleum_Retail_ERP_PRD.docx` as the original stakeholder input and `docs/product-requirements-v1.1.md` as the clarified implementation baseline. The domain documents in `docs/` are the current rule set. Where the documents disagree, surface the conflict in `docs/open-decisions.md`; do not silently pick a commercial, accounting, or regulatory rule.

## Mission

Build a production-oriented, multi-branch petroleum retail ERP for Pakistan with manual forecourt operation first and adapter-based FBR, OGRA, WhatsApp, ATG, and dispenser integration later. Prioritize explainable tank stock, nozzle movement, shift cash, approvals, and traceability from source event to report and ledger. Follow `docs/implementation-plan.md` phase by phase. Deliver a reviewable vertical slice at each exit gate before expanding scope.

## Expanded Pakistan pump requirements

Use `docs/pakistan-pump-scope.md` as the current module/acceptance matrix, alongside the original PRD and reference images. Preserve the functioning office flows in `docs/office-api.md`: treasury, denominations, separate AR/AP settlements, non-fuel stock with atomic linked bills/payments, price history, staff/attendance and maintenance reminders. Keep the current 18-test acceptance suite passing while replacing persistence or extending modules.

Implement remaining daily settlement first: meter sales valued by effective rate segments; payment split with credit/card/wallet allocation; attendant assignment; missing-slip controls; expected cash derived from approved settlement. Then complete linked commercial reversals, supplier receipt/bill matching, double-entry posting, costing, bank reconciliation and payroll. Current rate history is a reference register; current attendance is not payroll; current treasury is not general ledger. Add Urdu/RTL with real translation resources. Do not claim these gaps are delivered because a menu exists.

## Immediate next task

Continue Phase 0B in `docs/implementation-plan.md`. A Next.js operations interface and a local SQLite development API now demonstrate the manual shift flow; they are a temporary vertical slice, not the target backend. Next build the NestJS modular API and PostgreSQL persistence, validate and apply the Prisma migration, add real authentication, tenant/branch database isolation, audit/idempotency, CI, and deterministic seeds. Migrate the working shift flow from the local API without losing its acceptance tests. Then complete P1-01 to P1-03 in `docs/phase-1-issues.md`. Do not generate all routes as placeholders.

## Engineering rules

- Use PostgreSQL as the source of truth, exact decimal types for liters/money, UTC instants, and branch-local operational dates. Use Redis/BullMQ and S3-compatible storage only when the first workflow actually needs them; keep interfaces ready.
- Enforce tenant, branch, action, record state, ownership, and threshold in the API. Add database isolation controls before production. UI gating is supplemental.
- Use explicit finite status transitions and append-only audit events. Posted and locked records are immutable; corrections create linked reversals/adjustments.
- Transactional commands must be atomic and idempotent. Effective-dated mappings and price/tax snapshots protect history.
- Treat meter totals as the initial authoritative fuel sale source. Device transactions cross-check it. Distinguish net sale liters from physical test/issue movements exactly as defined in `docs/reconciliation-rules.md`.
- Keep observed and corrected liters separate. Do not claim regulatory or tax compliance until current official specifications, registration, credentials, and accepted provider responses are verified.
- Make English and Urdu translation keys, RTL layout, keyboard access, and clear error/empty/loading states part of each delivered slice.
- Seed realistic but clearly fictional data. Every dashboard number must be calculated from persisted records and link to them.

## Verification per slice

Run the smallest meaningful unit, integration, permission, and end-to-end checks for the changed behavior. Record exact commands and results in the phase handoff. For each issue, show the API route, schema migration, UI flow, role guard, audit event, seed fixture, and acceptance result. If a dependency or credentials block a feature, implement a mock adapter and label it, document the blocker, and continue independent work.

## Handoff format

At each phase gate report: files changed, working user flow, commands/tests and results, remaining gaps, open decisions with safe defaults, and the next issue IDs. Never call a preview posted accounting or a queued invoice FBR-compliant.
