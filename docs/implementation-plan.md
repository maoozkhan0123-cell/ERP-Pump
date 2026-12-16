# Petroleum ERP delivery plan

Source: `Petroleum_Retail_ERP_PRD.docx` and `Petrol_ERP_Codex_Build_Prompt.md`, reviewed 11 December 2026. The Word file remains the original business input. `product-requirements-v1.1.md` records the clarified build scope.

## Delivery rule

Each phase ends with a working, reviewable slice, migrations, real sample data, API contracts, role checks, and evidence from tests. No dashboard value may be fabricated. The first slice uses manual data and a deterministic reconciliation engine; device and regulator connections remain adapter boundaries until their specifications and credentials are confirmed.

| Phase | Build | Exit gate |
| --- | --- | --- |
| 0A: Domain baseline | Glossary, architecture, policy matrix, state machines, posting rules, reconciliation rules, open decisions, schema, API skeleton, seed plan | Cross-document rules agree and the initial schema/migration are reviewable. |
| 0B: Executable foundation | pnpm workspace, NestJS API, Next.js shell, PostgreSQL, authentication, tenant and branch authorization, audit, migrations, CI | A seeded user can sign in and access only an authorized branch; unauthorized access is rejected by the API. |
| 1A: Forecourt day | Masters, shift opening, nozzle and tank readings, meter tests, fuel delivery | Manual records persist, validate, and retain source, actor, time, and branch. |
| 1B: Closing and control | Fuel sale attribution, cash count, close checks, reconciliation, investigations, supervisor review | One complete day closes with explainable liters and cash; high variance cannot be silently approved. |
| 1C: Operational reporting | Shift report, meter register, delivery report, stock report, filtered dashboards | Every figure links to source records; reports reproduce the same totals as the domain engine. |
| 2: Finance | Posting engine, AR/AP, banking, expenses, price approvals, locks | Balanced entries and reversal path; operational and financial totals reconcile. |
| 3: Integrations | FBR, WhatsApp, edge mock simulator, OGRA adapter, device health | Sandbox flows are idempotent, logged, and observable. |
| 4: Enterprise | Fleet cards, payroll, maintenance, compliance, advanced analytics | Role-specific workflows operate across branches. |

## Dependencies and scope boundaries

- Phase 1 includes an **accounting preview** derived from configured posting rules. Actual general-ledger posting and financial statements are Phase 2. The preview must say that it is provisional.
- A shift may have multiple receipts and sales, but every movement must be assigned to a tank and an effective product mapping before tank-level reconciliation.
- Meter-based aggregate sales and dispenser transaction sales are two sources for the **same** fuel movement. The system must choose a configured authoritative source and use the other for cross-checking; never add both.
- A tank reconciliation needs a physical closing volume. If absent, it remains incomplete rather than inventing a value.
- Any Pakistan-specific regulatory requirement is treated as a verification task with the client's adviser and current official specifications before production submission.

## Current progress

The Next.js interface and local SQLite API now cover forecourt shifts, reconciliation, separate customer/supplier bills and images, cashbook/expenses/transfers, denomination counts, non-fuel stock with linked billing/payment, rates, attendance and maintenance reminders. See [Pakistan pump scope](pakistan-pump-scope.md) for the precise implemented/remaining matrix and [office API](office-api.md) for commands.

18 automated checks pass, and the Next production build compiles. Demo identity is not production authentication. General ledger, complete shift-value/payment settlement, bank reconciliation, payroll, Urdu/RTL and live integrations remain open. The PostgreSQL schema/migration still needs validation, and production identity/database isolation is a deployment gate. The expanded local slice does not mark those foundation gates complete.
