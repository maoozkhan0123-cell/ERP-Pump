# Northstar ERP transformation audit

Date: 2026-12-20 (local). This is an implementation record, not a go-live approval. The local `petrol_pump_erp_test` database was used for automated tests. The local `petrol_pump_erp` database was queried read-only for the private station and cash reports in `local-reports/`.

| Module | Existing functionality | Bug | Missing feature | Severity | Proposed fix | Implementation status | Test result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pump workspace | Company launcher and station-based pump dashboard | Launcher opened empty generic company books before fuel operations | Confirmed legacy station mapping for any unlinked stations | Critical | Open linked station directly; block new generic pump book writes | Implemented for linked companies; legacy mapping remains manual | Organization API suite passes; frontend typecheck passes |
| Day Close | Shift check, Pump Sales Control balance, audit log | Nonzero control balance could be written off with remarks; date could close without a shift or physical cash count | Controlled variance approval workflow and complete closing checklist | Critical | Require a recorded closed shift, zero control balance and physical cash matching the current cash book | Strict checks implemented | Finance regression verifies missing count and mismatched count block close; 48 tests pass |
| Credit Sales | Slip-based postings and customer account validation | List API omitted customer names | Foreign key and historical orphan repair procedure | High | Return station-scoped customer names; flag orphan rows | Implemented | Finance list assertion passes |
| Customer and Worker Ledgers | Shared khata listing | Summary combined customer receivables and employee balances | Dedicated worker advance report | High | Separate totals and labels by account type | UI totals separated | Frontend typecheck and lint pass; accounting totals need live reconciliation |
| Dashboard units | Fuel and lubricant sales by product | Lubricants appeared under a Liters heading | Full unit conversion model | Medium | Return product unit and display quantity with unit | Implemented | Dashboard unit regression added |
| Tank Dip dates | API emits dip business date as `YYYY-MM-DD`; UI formats date | Shift object omitted business date, so `shiftLabel` rendered `undefined-undefined` | None for this mapping | Medium | Include normalized shift date and guard incomplete labels | Implemented | Isolated API date assertion added |
| Physical cash | Cash account and denomination records | Demo preview cash book is negative | Verified real opening and physical count | Critical | Reconcile opening plus each journal and physical count before correction | Read-only reports generated; dashboard and count warning added | Local PUMP cash is PKR 600.00; isolated demo LUCKY closes at PKR -1,007,409.90 |
| Accounting reports | Trial Balance and statements | Consolidation could include unrelated legal entities; prior preview balance cannot establish transaction accuracy | Line-level subledger and stock valuation checks | Critical | Limit consolidation to one mapped company; reconcile each journal, AR/AP, stock, cash and bank | Company scope implemented; accounting verification pending | Cross-company consolidation tests added; prior PKR 46,426,412.15 figure was not reproduced locally |
| Company isolation | Company memberships, branch grants, station grants | Generic company books and pump books were separate | Common posting engine across all industries and broader direct-ID tests | Critical | Preserve legal entity boundaries and migrate only after mapping | New pump generic writes blocked; other packs remain separate | Existing organization tests pass |
| Manual register migration | Opening balance API and attachment support in khata | No guided historical import | CSV templates, validation, approval, reconciliation, restore test | Critical | Build accountant-reviewed import workflow | Pending | Not tested |
| Spare parts, asphalt, contractor | Generic company account, item, stock and job records | Industry packs are incomplete; retail and services copy used unrelated industry labels | Wholesale order flow, asphalt BOM/batches, contractor BOQ/billing | High | Implement complete vertical slices per industry | Retail and services copy corrected; industry workflows pending | Existing company isolation tests cover only current generic APIs |
| Design and responsive UI | Shared pump shell and business hub | Two pump destinations and generic copy | Full design validation across all screens and target sizes | Medium | Use one pump route, then improve entry forms and reports | Pump navigation and tablet/mobile dashboard header fixed; broader redesign pending | Typecheck and lint pass; targeted browser screenshots pass |

## Architecture findings

- Pump station financial transactions use `Account`, `Journal`, `JournalLine`, `PostingService`, and `StockMovement`, scoped by `stationId`.
- Generic company transactions use separate `BusinessAccount`, `BusinessLedgerEntry`, and `BusinessStockMove` tables, scoped by `companyId`. These are not interchangeable pump books. New generic pump writes are now rejected; existing rows remain readable for reconciliation.
- A mapped station must have a branch, company membership, branch membership, and station grant. Unmapped legacy stations remain available only through existing station grants until their legal ownership is confirmed.
- The local station inventory contains one mapped station (`PUMP`). Its generic pump company has six setup accounts and zero generic entries or stock moves. The private report holds the identifiers and mapping details.

## Local reconciliation evidence

- `local-reports/station-mapping.json` is a private, ignored, read-only snapshot.
- `local-reports/pump-reconciliation.json` shows the cash opening balance and each posted cash movement, Pump Sales Control movements, and latest denomination count. Local `PUMP` cash closes at PKR 600.00 and Pump Sales Control at PKR 0.00. There is no saved physical count. This is insufficient to explain a negative figure observed on a different preview or database.
- `local-reports/preview-pump-reconciliation.json` contains the isolated demo preview. Cash has no direct account opening amount, an opening journal of PKR 250,000, shift handovers of PKR 12,938,990.10, lubricant receipts of PKR 127,600, and cash-in of PKR 150,000. These were exceeded by bank transfers/deposits of PKR 9,748,000, cash-out of PKR 4,500,000, expenses of PKR 177,000, supply-in of PKR 39,000, and a journal outflow of PKR 10,000. The first deficit arose on 2026-12-19 at cash-out voucher `CO-2026-27-00001` (PKR 4,500,000); a bank voucher on 2026-12-20 drove the balance negative again. The saved physical count for 2026-12-20 was PKR 0 against system cash PKR -1,009,059.90 at that time. The subsequent PKR 1,650 lubricant sale explains the later dashboard balance of PKR -1,007,409.90. These are demo records; no historical balance was changed.
- Neither local report changes balances, mappings, or historical records.

## Browser evidence

The isolated Cloudflare preview was opened in headless Chrome with the demo account. Screenshots under ignored `local-reports/screenshots-final/` cover the business hub, pump dashboard at 1920, 1440, 1024, 768 and 390px, and meter entry, tank dips, credit sales, purchases, customer ledgers, denomination, day close, and reports at 1440px. None of those captures had page-level horizontal overflow. Visual inspection of the final 1024, 768 and 390px dashboard captures found a readable header and negative-cash warning. The browser audit exposed the missing credit product label, negative cash presentation, and an oversized mobile assistant button; these were corrected. Tank dip history now shows valid shift dates. This is targeted browser coverage, not a pass for every form at every width.

The public demo login, secure cookie, seven company launchers, pump dashboard, credit labels, dip dates and day-close control were checked through the tunnel. The live API rejected the preview credentials. A concurrent request briefly failed while browser capture was running; a repeat of the full HTTP verification passed. The temporary tunnel needs its local services and connector process to remain running.

## Current module availability

| Business | Available now | Still required before paperless use |
| --- | --- | --- |
| Petrol pump | Existing station shift, meter, tank, fuel purchase, credit, khata, cash, day close and reports; single linked pump route | End-to-end reconciliation, opening import, physical stock and cash checks, variance approval, role audit and daily operator training |
| Auto parts wholesale | Generic company accounts, items, stock moves and basic sales/purchase records | Part fitment, quotations/orders, multi-step receiving and invoicing, returns, costing and wholesale reports |
| Asphalt plant | Generic company accounts, items, stock moves and jobs | BOM, batch production, weighbridge, dispatch, quality, maintenance and batch costing |
| Contractor | Generic company accounts, items, stock moves and jobs | BOQ, site progress, measurement, subcontractors, progress billing, retention and project costing |
| Retail and services | Generic company tools and corrected labels | Dedicated tested workflows and role-specific forms |

## Current permission boundaries

| Area | Enforced today | Gap to close before production rollout |
| --- | --- | --- |
| Pump station API | JWT, explicit station grant; mapped station also requires active company membership, branch grant and fuel module | Audit every endpoint's module/action decorator and direct-ID access |
| Pump roles | Admin full; manager view/add/edit/delete/print; accountant view/add/edit/print; operator view/add on an allowlist of entry modules, unless explicit permissions narrow access | Separate approval rights and least-privilege review of staff grants |
| Company API | Active company membership and active branch grant; owner creates companies, admin creates staff, admin/manager creates branches | Per-action business-role permissions are coarse; operators can write generic company records |
| Generic pump books | Historical reads; new generic financial and stock writes rejected | Reconcile historical rows before a unified posting model |
| Public preview | Isolated demo database and dedicated review credentials | Temporary tunnel is not a production security boundary; deactivate when review ends |

## Go-live gate

Do not replace paper registers yet. Opening balances, physical tanks, opening meters, customer and supplier ledgers, cash counts, backups, restore practice, role permissions, daily closing and exports require accountant sign-off and parallel verification. Production activation requires the owner's explicit approval.
