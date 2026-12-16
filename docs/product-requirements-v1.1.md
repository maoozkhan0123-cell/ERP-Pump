# Petroleum Retail ERP — clarified product requirements v1.1

## Purpose

Operate one or more Pakistan petrol stations from nozzle to ledger, with branch-specific permissions and a traceable source for every material number. Manual operation is the first delivery target. Hardware, FBR, OGRA, and WhatsApp use adapters after business and technical details are confirmed.

## Users and success

The first release serves shift supervisors, forecourt operators, cashiers, branch managers, owners, and auditors. A successful first release can open a shift, record readings and a delivery, attribute fuel sales, count cash, close with explicit exceptions, calculate tank variance, and let a separate supervisor review it. Managers can trace report totals to source records. Routine work must support English and Urdu, including RTL for Urdu.

## Release 1 scope

1. Tenant, legal entity, branch, users, roles, products, tanks, nozzles, calibration points, and effective-dated mappings.
2. Shift opening and closing; manual meter and tank readings; approved meter tests; confirmed fuel receipts; cash and credit sale attribution; denomination count.
3. Reconciliation by tank/product/shift and daily rollup with observed liters as the confirmed stock basis. Corrected liters remain stored and reported separately. Supplier settlement basis still needs confirmation.
4. Variance thresholds, investigation, independent review, immutable lock, audit timeline, and operational reports.
5. An explicitly provisional accounting preview. General-ledger posting is Phase 2.

## Critical behavior

- Each physical movement has one source identity and one tank allocation. Imports and retries are idempotent.
- Meter gross liters equal adjusted closing totalizer minus opening totalizer. Approved meter tests and approved non-sale movements are removed once to calculate meter-based sale liters. Rollover requires the meter modulus and supervisor confirmation.
- Reconciliation subtracts **net dispenser sale liters** and separately subtracts only tests or issues that physically left the tank and were not already included in another movement. See `reconciliation-rules.md`.
- Confirmed receipts increase stock once; advice, purchase order, and unconfirmed delivery do not.
- Shift close requires all active nozzle and tank closing readings, a cash count, payment totals, and resolved or approved exceptions. A closed shift can enter review; lock follows review. Corrections after lock create a linked adjustment or reversal.
- High-risk adjustments require a different approver. All overrides, approvals, posting actions, reversals, exports, and privileged views are audited.
- Money and liters use exact decimal storage and arithmetic. Timestamps are UTC; operational dates use the confirmed 06:00 Pakistan-time boundary by default, configurable by branch.
- A report's sales and stock figures must come from the same persisted movements as reconciliation. No sample KPI is presented as live data.

## Deferred scope

Full accounting, bank reconciliation, expense processing, automated price approvals, FBR production submission, OGRA transmission, hardware adapters, WhatsApp delivery, fleet cards, payroll, maintenance, and compliance workflows are later phases. Their contracts and schema boundaries may be prepared earlier.

## Acceptance gate

Using seeded data for two branches, an operator and supervisor can complete the flow in `phase-1-issues.md`. A second branch user cannot read or mutate its records. A high variance creates a review requirement. The stock report recomputes to the same closing liters as the reconciliation. A locked record cannot be overwritten. English and Urdu critical forms are keyboard usable.

## Unresolved business decisions

The questions, safe defaults, and effect on implementation are in `open-decisions.md`. These are explicit product decisions, not implied regulatory facts.

## Pakistan office expansion (11 December 2026)

The user expanded the working scope to the daily modules used at a Pakistani pump. See pakistan-pump-scope.md for the implementation/status addendum: cashbook/banking, denominations, expenses, linked non-fuel purchases/sales, rate history, staff attendance and maintenance reminders now have working local flows. This supersedes their blanket deferred status above only for the specifically listed local behavior. Full general ledger, payroll, bank reconciliation, production integrations and production controls retain their phase gates.
