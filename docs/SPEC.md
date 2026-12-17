# Petrol Pump Management System: Product & Technical Specification

## 0. GOAL
A complete, production-ready filling station management system for Pakistani fuel stations.
Every module must work end-to-end: real DB, real double-entry postings, real reports.
NO dummy data in the UI, NO placeholder charts, NO TODO stubs, NO mocked API responses.
UI reference screenshots of the client's current software go in docs/reference/.

## 1. TECH STACK (fixed)
- Two separate apps (no monorepo tooling):
  - `backend/`: NestJS 10 + TypeScript + Prisma 6 + PostgreSQL (bundled via embedded-postgres on :5434, or any PostgreSQL via DATABASE_URL)
  - `frontend/`: Next.js 15 (App Router) + TypeScript + Tailwind + shadcn-style components + TanStack Table/Query
- Money: DECIMAL(18,2); liters: DECIMAL(18,3); use Prisma.Decimal / decimal.js, NEVER JS floats. The API serialises decimals as strings.
- Auth: JWT access + refresh tokens (httpOnly cookies, plus Bearer header support), bcrypt, RBAC guards in NestJS
- Validation: Zod on both sides
- Reports: server-side PDF (A4, print-ready, station header) + Excel (exceljs)
- API docs: Swagger at /api/docs
- Tests: Jest + Supertest (API)
- Locale: PKR, DD-MM-YYYY, timezone Asia/Karachi
- Responsive (usable on a tablet at the pump); a clean REST API so a mobile app can be added later

## 2. MULTI-STATION
- One user can access many stations (e.g. Lucky F/S, Hussain F/S, Sindh F/S, Baloch F/S, Haji Shah).
- After login: a station picker (cards). The selected station is shown in the top bar and switchable.
- Every business table has stationId; scoping is enforced by the global AuthGuard using the `X-Station-Id` header.
- Per station: chart of accounts, tanks, nozzles, rates, voucher sequences, financial year, shifts.
- Admin: consolidated reports across stations.

## 3. MASTER DATA
- Products: Fuel (Super/Premium, Hi-Octane, HSD) and Lubricants/Items (brand, pack size, unit, barcode, reorder level).
- Tanks: name, product, capacity L, dead stock, dip calibration chart (mm → liters rows, import from Excel/CSV).
- Dispensers & Nozzles ("Units"): unit no, product, linked tank, active, current meter.
- Accounts Registration (Chart of Accounts): tree Assets/Liabilities/Equity/Income/Expense → groups → ledgers.
  Types: Customer, Supplier/OMC, Bank, Cash, Employee, Expense, Partner.
  Fields: name, phone, CNIC, address, vehicle numbers (credit customers), credit limit, opening balance Dr/Cr.
- Employees / Nozzle men: linked employee ledger account (for advances, salary, shortages).
- System accounts (seeded, non-deletable): Cash in Hand, Pump Sales Control, Fuel Sales (per product), Lubricant Sales,
  Fuel Inventory (per product), Lubricant Inventory, COGS, Stock Gain/Loss, Cash Short/Excess, Retained Earnings.
- Rate Update: selling + purchase rate per product with an effective date-time; full history.

## 4. SHIFTS (morning/night)
- Shift master per station, configurable: e.g. Morning 06:00–18:00, Night 18:00–06:00.
- Business date: a night shift that crosses midnight belongs to the business date it STARTED on.
- Lifecycle: OPEN → readings/sales entered → CLOSED (locked) → reopen by Admin only (audited).
- Shift open: assign nozzle men to nozzles; opening meters auto-fill from the previous shift's closing.
- Shift close requires: (1) closing meter for every active nozzle, (2) tank dip for every tank (setting: per shift or per day),
  (3) cash handover with denomination count, (4) reconciliation: meter sales value − (credit + card/bank + direct collections) = cash expected;
  cash counted − cash expected = shift short/excess.
- Short/excess handling (setting): post to Cash Short/Excess, OR charge to the responsible nozzle man's employee account.
- A rate change during a shift forces a meter snapshot at the change time; that shift's sales split into old-rate and new-rate segments.
- Day close is allowed only when all shifts of that business date are closed.

## 5. OPERATIONAL MODULES (every save goes through ONE PostingService → balanced journal)
5.1 Meter Reading — header Date, Shift, auto Invoice No. Grid grouped by product with subtotals:
    Unit | Product | Nozzle Man | M.Opening | M.Closing | Test | Sales L | Rate | Amount | Tank.
    Sales L = Closing − Opening − Test; Closing ≥ Opening. "Meter Update" for reset/rollover/repair with mandatory reason (audited).
    Test liters return to the tank: no stock reduction, no revenue.
    Posting: Dr Pump Sales Control / Cr Fuel Sales[product]; Dr COGS / Cr Fuel Inventory[product] at weighted-average cost.
5.2 Tank Dip — mm → liters via linear interpolation; book stock = opening + receipts − meter sales; variance L and %, flagged above tolerance;
    optional posting Stock Gain/Loss ↔ Fuel Inventory at avg cost.
5.3 Purchase Invoice — supplier, invoice no, date, tanker no, items, qty, rate, freight, tax; fuel: receiving tank, dip before/after → decantation short/excess.
    Posting: Dr Inventory (freight capitalised) / Cr Supplier. Recalculate weighted-average cost.
5.4 Credit Sales (slip based) — customer, vehicle, slip book no, slip no (unique per book), product, liters, auto rate, amount, shift, nozzle man.
    Credit limit check (warn or block). Posting: Dr Customer / Cr Pump Sales Control.
5.5 Cash Sale / Card / Bank collections — Dr Cash or Bank / Cr Pump Sales Control.
5.6 Lubricant Sale — item-wise, cash or credit, stock check, discount. Dr Cash/Customer / Cr Lubricant Sales; Dr COGS / Cr Lubricant Inventory.
5.7 D Sales (Direct Sale) — bulk fuel sold NOT through meters, deducted from a selected tank. Dr Cash/Customer / Cr Fuel Sales; Dr COGS / Cr Inventory.
5.8 Supply In / Supply Out — separate trading per lot/trip. Lot profit = sale value − purchase cost − freight − other expenses. Separate from tank stock.
5.9 Cash IN / Cash Out / Expense / Bank — Cash IN: Dr Cash / Cr account. Cash Out: Dr account / Cr Cash. Expense: Dr head / Cr Cash or Bank (+receipt image).
    Bank: deposit, withdrawal, inter-bank transfer, cheque no, bank reconciliation screen.
5.10 Journal Voucher — multi-line Dr/Cr, cannot save unless balanced.
5.11 Denomination — notes 5000, 1000, 500, 100, 50, 20, 10 + coins → total; compare to system cash → short/excess.
5.12 Day Close — all shifts closed → Pump Sales Control for the day must be 0 (else difference posted with remarks). Locks the date except for Admin.
5.13 Cash Book & Account Finder — cash book with running balance; finder by name/phone/CNIC/vehicle → balance, last 10 txns, link to ledger.

## 6. REPORTS (date range + station filter + PDF + Excel; consolidated for Admin)
General Ledger · Trial Balance · Balance Sheet · Income Statement · Stock Report · Purchase Report · Sales Report ·
Daily Cash Report · Shift Report · Nozzle Man Performance & Shortage · Delete History · Missing Slip No · Supply In Detail ·
Supply Out · Supply Profit Detail · Credit Sales Profit Detail · Direct Sale Report · Lubricant Profit Detail ·
Tank Dip vs Book Variance · Meter Reading Report · Customer Aging + Customer Statement · Rate History.
Dashboard: REAL data only — today's sales by product, current shift status, cash in hand, receivables, tank levels (% gauge),
low-stock lubricants, last 7/30 days sales chart.

## 7. ACCOUNTING RULES (non-negotiable)
- Strict double-entry: Journal + JournalLine; the DB transaction rolls back if Dr ≠ Cr.
- Business modules NEVER write journal lines directly; only PostingService does.
- No hard deletes of posted documents: soft delete + automatic reversal journal + audit record.
- Editing a posted document = reverse old journal + post new one, inside one DB transaction.
- Weighted-average costing per product per station.
- Voucher numbering: sequential per type/station/financial year, gap-free (sequence table + row lock).
- Financial year close: carry forward balance-sheet balances; P&L → Retained Earnings.
- Opening balances screen for go-live.

## 8. USERS & PERMISSIONS
Roles: Admin, Manager, Accountant, Operator (Operator = shift data entry only). Per-module permissions view/add/edit/delete/print;
per-station access. Audit log on every create/update/delete: user, IP, timestamp, before/after JSON.

## 9. UI/UX
Top bar: logo, station name, user, logout. Collapsible left icon sidebar. Home = module tiles.
Reports page: list of report types → filters → result grid → Print/PDF/Excel.
Keyboard-first entry: Enter → next cell, Ctrl+S saves, Esc cancels. Blue primary theme, light/dark, toasts, confirm dialogs.

## 10. ACCEPTANCE TESTS
1. Super nozzle 1: 240914 → 241653, test 0 → 739 L. Nozzle 2: 610498 → 611688 → 1190 L. Total 1929 L.
2. Diesel: 157784 → 158167 = 383 L; 11521 → 12779 = 1258 L; total 1641 L.
3. Test liters reduce neither stock nor revenue.
4. Morning shift closing meter = night shift opening meter (auto).
5. Night shift 18:00 Dec 10 → 06:00 Dec 11 is reported under business date Dec 10.
6. Shift reconciliation: meter value 500,000; credit 120,000; card 30,000; cash counted 349,500 → short 500, posted per setting.
7. Rate change at 14:00 inside the morning shift splits revenue correctly.
8. Pump Sales Control = 0 after a correct day close.
9. Trial balance balances after a randomized sequence of 200 transactions.
10. Dip interpolation is correct against a sample calibration chart.
11. Missing Slip: slips 101, 102, 104 → 103 reported missing.
12. Deleting a voucher → reversal journal + Delete History row; ledger balance restored.
13. Weighted-average cost updates correctly after two purchases at different rates.
14. A user without access to a station gets 403 on all of that station's endpoints.
15. Day close is blocked while any shift of that date is open.
