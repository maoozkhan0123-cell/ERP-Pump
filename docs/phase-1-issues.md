# Phase 1 issue breakdown and acceptance criteria

Each issue includes API authorization, validation, audit, English/Urdu copy, loading/empty/error states, fixtures, and contract documentation. Dependencies are sequential unless noted.

| ID | Work item | Acceptance criteria |
| --- | --- | --- |
| F0-01 | Workspace and services | `pnpm` install/build/test and Docker Compose start on a clean machine; environment validation fails clearly; CI runs migration and tests. |
| F0-02 | Identity and branch scope | A user signs in, sees assigned branches, and receives 403 for another branch in API and direct URL tests. |
| F0-03 | Audit and idempotency | All controlled commands emit actor, source, timestamp, old/new status and reason; repeated idempotency key returns the same result. |
| P1-01 | Masters and effective mappings | Tank/nozzle/product mappings resolve at event time; overlaps and unmapped events are rejected. |
| P1-02 | Shift opening | Authorized supervisor records branch, operators, opening float and readings; overlapping active shift requires explicit policy resolution. |
| P1-03 | Meter and tank readings | Operator enters readings with source and time; decrease requires approved rollover; missing calibration prevents auto-volume conversion. |
| P1-04 | Meter tests and sales | Every test has disposition; sale liters equal gross less approved non-sale liters; transaction imports do not double count. |
| P1-05 | Fuel receipt | Accepted multi-compartment receipt allocates to tanks; confirmed posting increases stock once; duplicate source is rejected. |
| P1-06 | Sales and cash | Cash/credit/direct/lube transactions attach to shift; direct metered sale does not create duplicate tank issue; denominations compute expected/actual variance. |
| P1-07 | Shift close | Close checks mandatory readings, payments, receipts, cash; an exception requires authorized reason and review; locked shift rejects mutation. |
| P1-08 | Reconciliation | Formula and threshold rules match `reconciliation-rules.md`; missing physical close blocks approval; high variance creates investigation. |
| P1-09 | Independent review | Material adjustment cannot be approved by its creator; approval and reason are auditable; stock changes only through separate adjustment. |
| P1-10 | Reports and dashboard | Meter register, delivery, date-wise stock, shift and variance reports agree with source movements; every KPI drills into filtered records. |
| P1-11 | Accounting preview | Preview displays balanced illustrative lines under configured profile and clear provisional label; no journal is posted. |
| P1-12 | End-to-end gate | Supervisor completes open → readings → receipt → sales/cash → close → variance → review → reports with English/Urdu keyboard access. |

First executable target: F0-01 through F0-03, then P1-01 through P1-03. The calculation package and schema created in Phase 0A are foundations for P1-08.
