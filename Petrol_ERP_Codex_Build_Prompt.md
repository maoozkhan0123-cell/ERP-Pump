# Codex Build Prompt: Petroleum Retail ERP and Forecourt Management Platform

## Role and delivery objective

Act as a principal product engineer, petroleum retail domain architect, ERP designer, and security-conscious full-stack developer. Build a production-oriented, multi-branch petroleum retail ERP for Pakistan that combines forecourt operations, wet-stock control, sales, purchasing, accounting, credit customers, lubricants, payroll, maintenance, compliance, and reporting in one coherent system.

Do not recreate the dated tile-based reference UI. Preserve the useful business concepts from it, but implement a modern, responsive, role-aware interface. The platform must support manual operations on day one and be ready for ATG, dispenser, FBR, OGRA, and WhatsApp integrations through well-defined adapters.

The application is not a generic inventory demo. Its central operational truth is the daily reconciliation of physical tank stock, dispenser meter movement, deliveries, transfers, tests, returns, and sales by product, tank, nozzle, shift, station, and date.

## Assumptions to make explicit in the README

- Primary market is Pakistan.
- Base currency is PKR, with configurable currency and number formatting.
- UI languages are English and Urdu. Support right-to-left layout for Urdu.
- A tenant can operate one legal entity with many branches, or several legal entities with branches.
- Fuel products include petrol grades and diesel. Non-fuel products include lubricants, grease, packaged oils, filters, and convenience-store items.
- Manual meter and dip entry must work without hardware.
- Hardware integration is implemented through an edge gateway and adapter contracts, not direct browser access.
- FBR and OGRA integrations must initially include sandbox/mock adapters and a clear production configuration path.
- WhatsApp communication must use the official WhatsApp Business Platform, with approved templates where required.
- The system uses double-entry accounting. Posted financial documents are never silently edited or deleted.

## Recommended technical architecture

Create a pnpm monorepo with Turborepo:

```text
apps/
  web/                 Next.js 16 App Router, React 19, TypeScript
  api/                 NestJS modular monolith, REST API, OpenAPI
  worker/              BullMQ jobs for integrations, exports, alerts
  edge-gateway/        Node.js service for ATG/dispenser adapters and offline queue
packages/
  ui/                  shared accessible design system
  database/            Prisma schema, migrations, seeds
  contracts/           Zod schemas, API DTOs, event contracts
  auth/                permissions and policy helpers
  accounting/          posting rules and ledger helpers
  reconciliation/      deterministic wet-stock calculation engine
  config/              lint, TypeScript, Tailwind, test configuration
```

Use PostgreSQL as the source of truth, Redis for queues, locks, caching, and rate limiting, and S3-compatible object storage for documents. Use Docker Compose for local development. Keep the first release a modular monolith with reliable boundaries, not premature microservices.

Use decimal database types for liters, rates, tax, money, temperature, and density. Never calculate commercial totals with JavaScript floating-point arithmetic. Store timestamps in UTC and display them in the branch timezone. Use immutable UUIDs internally and human-readable branch-scoped document numbers externally.

## Product architecture and navigation

Use a left navigation with a compact top bar, global search, branch selector, shift status, notifications, language toggle, and user menu.

Primary modules:

1. Home
2. Forecourt
3. Shifts
4. Wet Stock
5. Sales
6. Purchases
7. Inventory
8. Customers and Fleet
9. Cash and Banking
10. Accounting
11. Expenses
12. HR and Payroll
13. Maintenance and Compliance
14. Reports
15. Integrations
16. Administration

Every list view must support server-side pagination, sorting, saved filters, column selection, date range, branch filtering, CSV/XLSX/PDF export where appropriate, and permission-aware bulk actions.

## Design system and UX direction

- Professional ERP appearance, optimized for fast daily entry.
- Dense but readable data tables with sticky headers and totals.
- Neutral white and slate surfaces, deep navy navigation, emerald success, amber warning, red critical, and blue information states.
- Use cards only for summaries and actions, not as a substitute for tables.
- Desktop-first operations with complete tablet support and usable mobile approval, dashboard, alert, and quick-entry flows.
- Keyboard-friendly forms with predictable tab order, numeric keypad optimization, auto-focus, and clear validation.
- English and Urdu copy must come from translation files. Do not hardcode translated labels inside components.
- Meet WCAG 2.2 AA for contrast, focus states, labels, and keyboard navigation.

## Core roles and authorization

Implement RBAC plus record-level policies. Initial roles:

- Owner and Group Administrator
- Company Administrator
- Branch Manager
- Shift Supervisor
- Forecourt Operator
- Cashier
- Sales Manager
- Purchase Manager
- Storekeeper
- Accountant
- CFO and Finance Approver
- HR and Payroll Officer
- Maintenance Engineer
- Auditor and Read Only

Permissions must be granular by module, action, branch, amount threshold, document status, and sensitive field. Support approval delegation with start and end dates. Record every approval, rejection, delegation, configuration change, login, export, posting, reversal, and privileged data view in the audit trail.

## Required domain model

Model the following entities with audit fields and tenant isolation:

- Tenant, LegalEntity, Branch, Warehouse, FiscalPeriod, NumberSequence
- User, Employee, Role, Permission, UserBranch, ApprovalPolicy, ApprovalStep, Delegation
- Product, ProductCategory, FuelGrade, UnitOfMeasure, Packaging, PriceList, PriceRule, TaxCode, HSCode
- Tank, TankCalibrationPoint, TankProductAssignment, ATGDevice, TankReading, WaterReading, TemperatureReading, TankAlarm
- Dispenser, Hose, Nozzle, MeterReading, MeterTest, NozzleTransaction, DeviceHeartbeat
- Shift, ShiftAssignment, ShiftOpening, ShiftClosing, ShiftCashCount, ShiftVariance
- Supplier, Customer, FleetAccount, Vehicle, Driver, RFIDCard, CreditLimit, CreditTerm
- PurchaseAdvice, PurchaseOrder, GoodsReceipt, DeliveryCompartment, SupplierInvoice, PurchaseReturn
- SaleAdvice, POSOrder, SaleInvoice, SaleLine, CreditSale, SaleReturn, Payment
- StockMove, StockLedger, StockAdjustment, Transfer, BatchLot, InventoryCount
- WetStockReconciliation, ReconciliationLine, VarianceInvestigation, CorrectiveAction
- CashAccount, BankAccount, CashIn, CashOut, BankTransfer, DepositSlip, DenominationCount
- Journal, Account, JournalEntry, JournalLine, Reconciliation, CostCenter, Budget
- ExpenseClaim, ExpenseCategory, RecurringExpense, Attachment
- EmployeeAttendance, PayrollPeriod, SalaryRule, Payslip, Advance, Deduction
- Asset, MaintenanceWorkOrder, CalibrationRecord, Incident, InspectionChecklist, ComplianceDocument
- Notification, AlertRule, WhatsAppTemplate, MessageLog, IntegrationConnection, WebhookDelivery
- AuditEvent, ImportJob, ExportJob, FileAttachment

Use effective-dated records for price, tax, tank-product assignment, employee salary, and approval policy. Do not overwrite historical values.

## Essential business workflows

### 1. Branch and shift opening

- User chooses an authorized branch.
- Supervisor opens a shift with date, start time, assigned operators, opening cash, pump assignment, meter openings, and tank opening readings.
- If the previous shift is not closed, require a supervisor decision and record the reason.
- Opening readings can come from manual entry, previous verified closing, or device data.
- Highlight stale, duplicated, decreasing, or implausible readings.

### 2. Meter readings and dispenser sales

- Capture opening and closing totalizer readings for every active nozzle.
- Calculate gross liters as closing minus opening.
- Subtract approved test liters and approved non-sale movements.
- Detect meter rollover and require explicit confirmation.
- Map every nozzle to a dispenser, tank, and fuel grade for the effective period.
- Support automated transaction import with nozzle ID, dispenser ID, liters, value, price, and timestamp.
- Lock the meter reading after shift close. Corrections require a reversal or approved adjustment.

### 3. Tank dip and ATG readings

- Capture product level, water level, temperature, observed volume, volume corrected to 15 degrees Celsius, ullage, source, and timestamp.
- Support manual dip conversion from a tank calibration table.
- Support ATG readings through adapter payloads.
- Show opening, deliveries, transfers, sales, expected closing, physical closing, gain or loss, and variance percentage.
- Generate alarms for sudden level drop, high water, high-high level, overfill, communication fault, probe failure, temperature outside range, and unusual movement while the station is closed.

### 4. Wet-stock reconciliation

Implement the deterministic formulas in a tested domain package:

```text
Book closing liters = opening liters + verified receipts + transfers in - dispenser sales - direct sales - transfers out - approved tests - approved issues + returns
Variance liters = physical closing liters - book closing liters
Variance percent = variance liters / relevant throughput * 100
```

Handle zero-throughput safely. Keep observed and temperature-corrected quantities separate. Reconcile by product, tank, shift, day, and branch. Provide daily and rolling cumulative variance. Apply configurable warning and critical thresholds by branch and fuel grade.

A reconciliation can be Draft, Calculated, Needs Review, Investigating, Approved, or Locked. A user cannot approve their own high-risk adjustment. Every variance investigation must capture suspected cause, evidence, owner, due date, corrective action, and final resolution.

### 5. Purchase advice to receipt and supplier bill

Purchase Advice fields must include supplier, OMC or vendor, grade, product, packaging, order unit, quantity, base rate, loose rate, discount, freight, other charges, tax, OTO or commercial adjustment field, remarks, delivery branch, expected date, and attachments.

Workflow:

```text
Draft -> Submitted -> Approved -> Ordered -> In Transit -> Partially Received -> Received -> Billed -> Paid -> Closed
```

For bulk fuel receipt capture delivery challan number, vehicle, driver, seal numbers, source depot, dispatch quantity, compartment quantities, density if available, temperature, invoice liters, received observed liters, received corrected liters, shortage or excess, tank allocation, start and end timestamps, and proof documents.

Post stock only after goods receipt confirmation. Post liability and tax from the supplier bill. Support three-way matching among order, receipt, and bill. Route tolerance breaches for approval.

Allow a purchase advice, PO, receipt, bill, or statement to be shared as PDF through WhatsApp, subject to permission and template rules.

### 6. Sales, POS, and sale advice

Support:

- Cash fuel sales summarized from dispenser movement
- Individual POS transactions when dispenser integration exists
- Credit sales to commercial customers
- Direct or bulk sales
- Lubricant and shop item sales
- Sales advice and quotation before invoice
- Returns and credit notes
- Discounts controlled by role and price list
- Split tenders such as cash, card, bank, wallet, voucher, and fleet account

Invoice fields include customer, vehicle, driver, product, category, packaging, quantity, unit, rate, discount, tax, branch, salesperson, shift, remarks, and supporting reference. Implement credit-limit and overdue controls, with authorized overrides recorded.

Generate a print-ready invoice that can include the FBR invoice number, QR code, and digital invoicing logo when integration is active.

### 7. Price management

- Effective-dated fuel and lubricant prices by branch, customer, and price list.
- Import or enter OMC and official price notifications.
- Maker-checker approval before activation.
- Schedule future price changes.
- Preserve price used on every posted transaction.
- Prevent backdated price edits after a shift is locked.
- Show margin impact and notify branches before activation.

### 8. Cash, denomination, and banking

- Opening float and closing cash by cashier and shift.
- Denomination count with expected versus actual cash.
- Cash in, cash out, bank deposit, safe transfer, and bank transfer.
- Attach deposit slips and reconcile deposits to shift collections.
- Explain every cash variance and route material differences for approval.

### 9. Accounting

Implement double-entry accounting with configurable chart of accounts and posting profiles. At minimum automate entries for:

- Cash and credit sale
- Cost of goods sold and inventory movement
- Fuel stock gain or loss after approved adjustment
- Supplier receipt and supplier bill
- Customer receipt and supplier payment
- Expense and payroll
- Bank transfer and deposit
- Tax and withholding where configured

Provide general ledger, partner ledger, trial balance, profit and loss, balance sheet, cash flow, aged receivable, aged payable, tax reports, inventory valuation, journal report, and audit trail. Posted entries must balance. Corrections use reversal and reposting. Support fiscal period locks.

### 10. Credit customers and fleet

- Customer-specific credit limits, payment terms, price rules, and allowed products.
- Vehicle and driver registry.
- Optional RFID or fleet card with PIN, expiry, status, daily limits, product limits, and branch limits.
- Capture odometer, vehicle, driver, liters, amount, branch, pump, nozzle, and timestamp.
- Monthly statements, aging, receipts, allocation, and overdue alerts.
- Customer portal can be a later phase, but design APIs for it.

### 11. Inventory for lubricants and store items

- Barcode-supported sales and receiving.
- Packaging conversions such as carton, pack, bottle, liter, and piece.
- Batch and expiry where relevant.
- Minimum and reorder levels.
- Purchase, receipt, transfer, sale, return, count, and adjustment.
- FIFO or weighted-average valuation configurable by product category.
- Prevent negative stock unless a controlled policy explicitly permits it.

### 12. HR and payroll

- Employee records, branch assignment, attendance import/manual entry, shifts, salary structure, allowances, deductions, advances, overtime, payslips, payroll posting, and salary payment.
- Separate payroll access from normal accounting access.
- Use approval and period locking.

### 13. Maintenance, safety, and compliance

- Assets for tanks, probes, dispensers, nozzles, generators, compressors, fire equipment, and vehicles.
- Preventive schedules, work orders, downtime, parts, cost, and service provider.
- Tank calibration records, certificates, reference height, strapping table, modifications, and recalibration due date.
- Incident and near-miss reporting.
- Inspection checklists and expiring license/certificate alerts.
- Maintain ATG and dispenser communication, fault, maintenance, and configuration history.

### 14. WhatsApp and notifications

- Share authorized PDFs and statements through the official WhatsApp Business Platform.
- Maintain consent, destination number, template, language, status, provider message ID, delivery status, failure reason, sender, and source document.
- Do not use personal WhatsApp automation or browser scraping.
- Support in-app, email, and WhatsApp alert channels through a common notification service.

### 15. FBR digital invoicing adapter

Create an adapter interface with sandbox and mock implementations. Include validate and submit actions, reference-data synchronization, retry policy, idempotency key, full request and response audit, invoice-level and line-level validation errors, FBR invoice number, and QR rendering. Do not mark an invoice compliant unless an accepted response is stored.

### 16. OGRA and forecourt hardware adapter

Create contracts for:

- ATG readings
- Tank alarms
- Device heartbeat
- Nozzle totals
- Nozzle transactions
- Price updates
- Device and calibration metadata
- Transmission acknowledgement

Support RS-485/Modbus, TCP/IP, IFSF, Wayne DART, Gilbarco GVR, Tatsuno, Tokheim, or vendor-specific protocols only through pluggable edge adapters. The cloud API receives a normalized, signed envelope. Queue device data locally during an internet outage and synchronize in order after recovery. Deduplicate using device ID plus sequence number or source transaction ID.

## Required screens and routes

Implement the following page families. Each page must include loading, empty, error, unauthorized, and success states.

```text
/dashboard
/dashboard/operations
/dashboard/finance
/dashboard/group

/forecourt/live
/forecourt/dispensers
/forecourt/dispensers/[id]
/forecourt/nozzles
/forecourt/tanks
/forecourt/tanks/[id]
/forecourt/alarms
/forecourt/device-health

/shifts
/shifts/new
/shifts/[id]
/shifts/[id]/meter-readings
/shifts/[id]/tank-readings
/shifts/[id]/cash-count
/shifts/[id]/close

/wet-stock/reconciliation
/wet-stock/reconciliation/[id]
/wet-stock/variance-investigations
/wet-stock/delivery-monitoring
/wet-stock/trends

/sales/pos
/sales/advice
/sales/invoices
/sales/invoices/[id]
/sales/credit-sales
/sales/returns
/sales/prices
/sales/price-imports

/purchases/advice
/purchases/orders
/purchases/receipts
/purchases/receipts/[id]
/purchases/bills
/purchases/returns

/inventory/products
/inventory/categories
/inventory/stock-ledger
/inventory/transfers
/inventory/counts
/inventory/adjustments
/inventory/reorder

/customers
/customers/[id]
/fleet/vehicles
/fleet/drivers
/fleet/cards
/fleet/transactions
/fleet/statements

/cash/shift-collections
/cash/cash-in
/cash/cash-out
/cash/denominations
/banking/accounts
/banking/deposits
/banking/reconciliation

/accounting/journals
/accounting/journal-entries
/accounting/chart-of-accounts
/accounting/receivables
/accounting/payables
/accounting/fiscal-periods

/expenses
/expenses/new
/expenses/approvals

/hr/employees
/hr/attendance
/payroll/periods
/payroll/payslips

/maintenance/assets
/maintenance/work-orders
/maintenance/calibrations
/compliance/incidents
/compliance/inspections
/compliance/documents

/reports/operations
/reports/sales
/reports/purchases
/reports/stock
/reports/finance
/reports/compliance
/reports/custom

/integrations/fbr
/integrations/ogra
/integrations/whatsapp
/integrations/devices
/integrations/webhooks
/integrations/logs

/admin/business
/admin/legal-entities
/admin/branches
/admin/users
/admin/roles
/admin/approvals
/admin/sequences
/admin/taxes
/admin/units
/admin/imports
/admin/audit-log
/admin/system-health
```

## Dashboard requirements

The operational dashboard must show:

- Sales liters and value today, month to date, and comparison period
- Purchases and deliveries
- Gross margin estimate
- Cash expected, counted, and variance
- Receivables and overdue balances
- Tank stock, ullage, days of cover, and reorder risk
- Product-level wet-stock variance
- Open shift and unclosed shift warnings
- Device health and last heartbeat
- Active critical alarms
- Top products, customers, salespeople, and branches
- Price changes awaiting approval
- Low stock and expiring compliance documents

Every KPI must link to the filtered source records. Do not show decorative charts with fake dataset labels.

## Reports required for the first release

- Date-wise stock report with opening, receipts, excess, shortage, total stock, meter sales, direct sales, closing, rate, and value
- Meter reading register by shift, dispenser, nozzle, and product
- Tank dip and ATG report
- Daily and cumulative wet-stock variance
- Delivery shortage or excess report
- Sales by product, customer, branch, user, shift, hour, and payment method
- Credit sales and collection report
- Customer statement and aging
- Purchase register and supplier statement
- Lubricant profit report
- Stock ledger and inventory valuation
- Cashbook, bank book, and denomination variance
- General ledger, trial balance, profit and loss, balance sheet, and cash flow
- Expense and payroll summaries
- Deleted, reversed, and corrected transaction report
- Device uptime, alarms, calibration, and maintenance report
- User activity and approval audit report

## Status, approval, and audit rules

- Use explicit finite status machines for all controlled documents.
- The API, not only the UI, enforces allowed transitions.
- Store actor, timestamp, previous status, next status, reason, and approval evidence.
- Drafts may be edited. Submitted documents are restricted. Posted and locked documents are immutable.
- Do not hard delete business transactions. Use cancel, reverse, archive, or soft delete as appropriate.
- Show a chronological activity panel on each controlled record.
- Require comments for rejection, override, reversal, backdated entry, tolerance breach, and negative-stock override.

## Security and reliability

- Tenant isolation enforced at the database and application policy layers.
- Argon2id password hashing if credentials are local.
- Optional TOTP MFA, required for privileged roles in production.
- Secure session cookies, CSRF protection, CSP, rate limiting, and brute-force protection.
- Encrypt secrets outside the database and encrypt sensitive integration credentials at rest.
- Signed webhooks with replay protection.
- Append-only audit events with tamper-evident hash chaining for high-risk actions.
- Daily encrypted backups, point-in-time recovery plan, restore test procedure, and documented RPO/RTO.
- Structured logs, metrics, traces, health checks, and alerting.
- No production secrets in source control or seed data.

## Non-functional targets

- Common list and dashboard API p95 under 500 ms for normal branch workloads.
- Transaction posting must be atomic.
- Idempotent external submission and device ingestion.
- Graceful offline behavior for the edge gateway and selected PWA draft forms.
- Minimum six months of local edge data where required by deployment design.
- Horizontal scaling for API and workers.
- Export large reports asynchronously.
- Every table query must be tenant-scoped and indexed for its common filters.

## Testing requirements

Create:

- Unit tests for meter sales, tank conversion, wet-stock reconciliation, pricing, tax, credit limits, accounting postings, and status transitions.
- Property-based tests for reconciliation invariants and balanced journal entries.
- Integration tests with PostgreSQL for posting and locking.
- Contract tests for FBR, OGRA, WhatsApp, ATG, and dispenser adapters.
- End-to-end tests for shift open, readings, delivery, sale, shift close, reconciliation, approval, and accounting impact.
- Permission tests that prove users cannot access unauthorized branches or actions.
- Accessibility tests for critical forms.

Use realistic seed data for two legal entities, five branches, tanks, dispensers, nozzles, employees, suppliers, credit customers, fleet vehicles, products, opening balances, and several days of operations. Include deliberate exceptions so dashboards and investigations are meaningful.

## Implementation sequence

### Phase 0: Foundation

- Monorepo, Docker Compose, CI, lint, tests, environment validation
- Authentication, tenant context, branch selector, RBAC
- Design system, localization, audit framework, file attachments
- Database schema and seed data

### Phase 1: Operational MVP

- Master data
- Shifts
- Meter readings
- Tank readings
- Purchases and receipts
- Cash, credit, and lubricant sales
- Wet-stock reconciliation
- Cash count and shift close
- Essential dashboards and reports

### Phase 2: Finance and controls

- Accounting and posting engine
- Customer and supplier ledgers
- Banking and reconciliation
- Expenses
- Price approvals
- Period locks and full audit reporting

### Phase 3: Integrations and automation

- FBR adapter
- WhatsApp adapter
- Edge gateway with mock ATG and dispenser simulators
- OGRA normalized transmission adapter
- Device health and alarms

### Phase 4: Enterprise modules

- Fleet cards
- HR and payroll
- Maintenance, safety, compliance
- Forecasting, reorder suggestions, and advanced analytics

Do not attempt to generate the whole platform in one unreviewable commit. Complete each phase as an executable vertical slice with migrations, tests, sample data, documentation, and a short verification checklist.

## First implementation task

Start by producing these artifacts before building feature screens:

1. `docs/domain-glossary.md`
2. `docs/architecture.md` with a Mermaid component diagram
3. `docs/permissions-matrix.md`
4. `docs/status-machines.md`
5. `docs/accounting-posting-rules.md`
6. `docs/reconciliation-rules.md`
7. Prisma ER model and initial migration
8. OpenAPI skeleton grouped by module
9. Seed-data plan
10. Phase 1 issue breakdown with acceptance criteria

Then implement Phase 0 and the first complete vertical slice:

```text
Open shift -> record meter readings -> record tank readings -> record one fuel delivery -> close shift -> calculate wet-stock variance -> supervisor review -> view accounting preview and reports
```

## Definition of done for every feature

A feature is not done unless it has:

- Permission enforcement in API and UI
- Server-side validation
- Transaction and idempotency handling where applicable
- Audit event coverage
- Responsive and accessible UI states
- English and Urdu translation keys
- Unit or integration tests
- Error and empty states
- Seed or fixture data
- API documentation
- Acceptance criteria verified

## Prohibited shortcuts

- No fake charts or placeholder KPI values.
- No client-only authorization.
- No money or quantity calculations with binary floating point.
- No hard-coded branch, tank, product, price, tax, or account values.
- No editing posted journal entries in place.
- No deleting operational history to correct a mistake.
- No direct coupling between core business logic and a hardware vendor SDK.
- No browser automation for WhatsApp.
- No generic `status: string` where a finite state is known.
- No single giant service or database table for unrelated modules.

## Final expected output

Deliver a deployable repository, local setup guide, environment template, database migrations, seed data, test suite, API documentation, architecture notes, role matrix, reconciliation formulas, accounting posting rules, integration adapter contracts, and an operator guide for the Phase 1 workflows.

When a business rule is still undecided, do not guess silently. Add it to `docs/open-decisions.md`, implement the safest configurable default, and make the assumption visible in the relevant screen and test.
