# Pakistan petrol pump ERP — expanded scope and delivery gates

Updated 11 December 2026 from the original PRD/build prompt, the supplied photographs, and confirmed user decisions. This is an implementation checklist, not a claim that the entire ERP is production ready.

## Confirmed operating rules

- Pakistan time (`Asia/Karachi`), PKR, and a 06:00 operating-day boundary. New office forms default to that business date; calendar due dates remain calendar dates.
- Observed litres are the stock basis. Shift meter totals are the authoritative fuel sales volume; device transactions must not be added to them.
- Customer credit bills and supplier purchase bills are separate books. Both support uploaded bill images and printable statements.
- A fuel financial bill does not move tank stock again. Non-fuel inventory purchase/sale documents create their stock and financial records together.

## Working local modules

| Area | Current workflow | Route |
| --- | --- | --- |
| Forecourt | Open shift, meter opening/closing, test dispositions, tank observed litres, fuel receiving, close checks | `/shifts` |
| Daily registers | Product-grouped meter/testing and tank dip/stock sheets, print | `/forecourt/daily` |
| Wet stock | Exact book/physical reconciliation, variance investigation and independent review | `/wet-stock/reconciliation` |
| Customer credit | Accounts, vehicle reference, bills, recoveries, date filters, bill book and monthly statement | `/customers` |
| Supplier payable | Separate supplier accounts, purchase bills and payments | `/purchases/bills` |
| Bill evidence | JPEG/PNG/WebP uploads, protected preview/download, five images per bill, 5 MB each | Both bill books |
| Cash & banking | Cash, bank and mobile-wallet accounts; receipts/payments; transfers/deposits/withdrawals; opening and running balances | `/cash-banking` |
| Expenses | Categorized cash/bank expense vouchers and manager reversals retaining the original | `/cash-banking` |
| Cash counting | PKR note/coin counts, exact total, variance reason, persisted shift count | `/cash-banking` |
| Lubricants & shop | SKU/pack-size catalogue, reorder levels, stock report, linked purchases and cash/credit sales, manager stock adjustments | `/inventory` |
| Fuel prices | Manager-entered effective-time rate history, current recorded rate, immutable bill rates | `/station` |
| Staff | Directory, job title, contact, daily attendance and monthly attendance totals; correction audit | `/station` |
| Maintenance | Due/overdue checks, calibration and license-renewal reminders, completion evidence | `/station` |
| Reporting | Operational stock, commercial ledgers, monthly statements, cashbook, inventory movement and station registers | Module print/report actions |

Accounts, cash and inventory use exact scaled integer calculations. Transfers conserve combined funds. Source funds and chronological stock cannot become negative. Duplicate references either return the existing identical result or reject a conflict. Cash inventory sales write stock, customer bill, receipt and treasury entry in one transaction. Supplier inventory purchases write stock and payable bill together.

Commercial payments entered through the UI require a settlement account. Older account-only payments remain marked **Legacy entry — no treasury posting**; they are not silently recreated as cash movements. The API retains compatibility with those account-only records. A future import endpoint should replace that compatibility path before production.

## Remaining phases — full pump scope

| Phase | Required capability | Acceptance gate |
| --- | --- | --- |
| A — complete daily settlement | Rate segments across price changes; nozzle-attendant assignment; fuel cash/card/wallet/credit classification; missing-slip report; direct-sale attribution; tank transfer and return documents; dip-height calibration/water records | One station day ties meter litres to sales value, payment mix, counted cash and closing stock without double counting. |
| B — purchasing & finance | Purchase orders/advice, tanker/compartment/seal data, challan-to-receipt-to-bill matching, shortages/freight/OMC adjustments, customer credit limits and ageing, receipt allocation, linked credit notes/returns, bank-statement reconciliation | A purchase and a sale can be traced to approved source documents, settlement, correction and outstanding balance. |
| B — general ledger | Configurable chart of accounts, balanced journal posting, cost-of-sales and inventory costing, tax mapping, expense approvals, period locks, trial balance, profit/loss and balance sheet | All subledger control accounts reconcile; every posted journal balances; reversals preserve history. Do not derive profit from stock volume alone. |
| C — people & assets | Employee shifts, attendance approval, salary/overtime rules, advances and recovery, payslips, asset register, preventive servicing, breakdown cost, document-expiry reminders | Approved attendance produces a reviewable payroll and accounting entries; equipment history and due work remain traceable. Current attendance is not payroll. |
| D — connected station | ATG/dispenser adapters, offline outbox/replay, device status, FBR integration, OGRA interface, official WhatsApp templates, payment-provider reconciliation | Sandbox/device tests prove stable IDs, retry protection and visible failure recovery; production acceptance uses real provider responses. |
| E — production & usability | NestJS/PostgreSQL migration, real login and branch permissions, database isolation, audit viewer, safe backup/restore drills, multi-branch consolidation, Urdu/RTL, keyboard entry, pagination, CSV/XLSX/PDF exports | Existing workflow tests still pass, restored data reconciles, access isolation passes, critical forms work in English/Urdu and device/browser review is complete. |

Phase E foundations (identity, persistence and backups) must be delivered before real operational deployment; they are not postponed until after live financial use.

## Pakistan integration references

FBR's official FAQ directs implementers to its technical assistance and licensed-integrator resources. Use the station's actual registration and current technical contract before a production integration; this local app has not submitted an accepted tax invoice. [FBR FAQ](https://ipv6.fbr.gov.pk/faqs/173967/173969), [technical assistance](https://fbr.gov.pk/di-technical-assistance/173967/173970).

OGRA's official standards catalogue lists ATG and nozzle-sale automation standards, and its published document addresses retail equipment and digital-platform integration. Device selection, calibration evidence and transmission contracts therefore belong in the integration acceptance checklist. This implementation does not claim device or regulatory certification. [OGRA standards](https://www.ogra.org.pk/index.php/standards), [published ATG/nozzle standards](https://www.ogra.org.pk/download/19086).

## Current limitations that affect interpretation

- Local SQLite development API with demo identity selection, not production authentication or a deployed multi-tenant service.
- Cashbook, AR and AP are subledgers, not double-entry general ledger. Banking means book entries and transfers, not imported bank-statement matching or live wallet connectivity.
- Shift expected cash is still explicitly entered, not automatically calculated from a complete payment settlement. Saving denomination counts does not create cash income.
- Rate history is a manual reference register; it does not automatically reprice meter segments or historical bills.
- Maintenance completion is an operator record, not a certified inspection. Staff registration does not grant application login.
- Non-fuel sales have one SKU per document in this slice. Returns/credit notes, product batches, expiry dates, costing and margin reporting are outstanding.
- Linked commercial treasury entries cannot be reversed in isolation. Complete linked commercial reversal is a finance-phase requirement.
- Fuel report reconciliation history is currently bounded to the latest 200 results. Full historical pagination/period reports remain outstanding.
- UI is currently English. Urdu/RTL, visual browser verification, production PDF templates and complete accessibility testing remain open.

## Verification and local review

18 automated tests passed after the office expansion: 11 domain/policy checks and seven API workflow tests. They cover stock/review, separate bills, protected images, treasury transfer/reversal/retry, denomination counts, atomic non-fuel posting/overselling, and station controls. Next production build and TypeScript compilation pass. A real-browser visual pass has not completed in this environment.

Run `npm.cmd run dev`, then open `http://127.0.0.1:3000`. Select the manager to open cash/bank accounts, register products/staff, record rates and schedule checks. Supervisors can enter daily transactions, attendance and completion evidence. Sample office records from `node apps/local-erp/seed-office.mjs` are explicitly labelled DEMO; this seed never supplies an official fuel price.
