# Seed-data plan

Seeds must be deterministic, clearly marked as demonstration data, and contain no real credentials or customer personal data. Use stable fixture IDs so tests can reference exact records. Production installation never runs demonstration seeds.

| Fixture | Minimum content | Purpose |
| --- | --- | --- |
| Organization | One tenant, two legal entities, five branches in Pakistan | Consolidation and isolation. |
| Users | Admin, manager, supervisor, operator, cashier, accountant, auditor; branch assignments | Permission and maker-checker tests. |
| Forecourt | Petrol and diesel products, tanks, certified sample calibration points, dispensers/nozzles | Normal and mapping exception cases. |
| Operations | Three operational days, open and closed shifts, readings, one multi-tank receipt, meter tests with dispositions | End-to-end and report comparison. |
| Commercial | Cash, card, credit, unmetered direct, lubricant sale; two customers and one supplier | Tender and stock attribution. |
| Exceptions | Missing reading, rollover, duplicate source ID, high wet-stock loss, cash shortage, stale device reading | Error, warning, and investigation states. |
| Finance | Sample account codes and provisional posting profiles | Preview only until accounting policy signed off. |

The first executable fixture should be deliberately small: one branch, one tank, one nozzle, one verified delivery, and one shift with a known −30.000 L variance from `reconciliation-rules.md`. Later seeds expand to the full five-branch dataset.
