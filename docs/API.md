# API Contract (backend ⇄ frontend)

Base URL: `http://localhost:4000/api`. The frontend calls `/api/*` on its own origin (port 3001), and Next.js rewrites those calls to the backend, so cookies stay same-origin.

## Conventions
- Auth: httpOnly cookie `access_token` (set by `/auth/login`). `Authorization: Bearer <token>` also works.
- Station scope: every endpoint except `/auth/*`, `GET /stations`, `POST /stations` and `/users*` needs the **`X-Station-Id`** header. If the user has no access to that station, the API returns **403**.
- Dates are `YYYY-MM-DD` strings (business dates). Instants are ISO date-times. The UI displays `DD-MM-YYYY`.
- Money and liters are **strings** in JSON, both in requests and responses (for example `"1234.50"`). Don't parse them to floats for math in the UI; use decimal.js for any client-side arithmetic.
- Errors are `{ statusCode, message }`. 400 is a validation or business-rule error, 403 is no access or a locked date, and 409 is a duplicate.
- Posted documents follow the same pattern:
  - `GET /x` accepts `?from&to&search` and returns an array. Deleted documents are excluded unless `?includeDeleted=true`.
  - `GET /x/:id` returns one document with its lines and `journal` (with lines + account names).
  - `POST /x` creates the document and posts it. The response includes `id`, `docNo`, and `journalId`.
  - `PUT /x/:id` edits it: the old journal is reversed and the new one posted, in one transaction.
  - `DELETE /x/:id?reason=...` soft-deletes it and posts a reversal journal. It also writes an AuditLog with action DELETE.

## Auth / stations / users (done, in src/auth, src/stations)
- `POST /auth/login {username,password}` → `{accessToken, user:{id,username,name,role,stations:[{station:{id,code,name}}]}}`
- `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`
- `GET /stations` returns the stations the user can access. `POST /stations` creates a station (admin only); it seeds the chart of accounts and the shift templates.
- `GET /stations/current` returns the station with its settings. `PATCH /stations/current/settings` accepts `{shortExcessMode, creditLimitMode, dipFrequency, dipTolerancePct, postDipVariance, name, address, phone, ntn}`.
- `GET/POST /users`, `PUT /users/:id`, `PUT /users/:id/permissions/:stationId`, `DELETE /users/:id` (admin only)

## Operations (src/operations/*)
- `GET /products?category=FUEL|LUBRICANT` · `POST /products` · `PUT /products/:id` · `DELETE /products/:id`
  Product: `{id,name,code,category,unit,brand,packSize,barcode,reorderLevel,avgCost,stockQty,sellingRate,purchaseRate,active}`. Creating a fuel product also creates its Fuel Sales and Fuel Inventory ledgers.
- `GET /rates?productId=` returns the rate history. `POST /rates {productId,sellingRate,purchaseRate,effectiveAt(ISO),remarks, snapshots?:[{nozzleId,meter}]}`
  If an OPEN shift has nozzles of that product, `snapshots` is required for those nozzles. The current reading segment is closed at the snapshot and a new segment starts at the new rate.
  `GET /rates/current` returns `[{productId,name,category,sellingRate,purchaseRate,effectiveAt}]`.
- `GET /tanks` (includes product, stockQty, capacity, fill %) · `POST /tanks` · `PUT /tanks/:id` · `DELETE /tanks/:id`
- `GET /tanks/:id/calibration` · `PUT /tanks/:id/calibration {rows:[{mm,liters}]}` · `POST /tanks/:id/calibration/import` (multipart `file`, CSV or XLSX with columns mm, liters) · `GET /tanks/:id/convert?mm=` returns `{mm,liters}`
- `GET /nozzles` (includes product and tank) · `POST /nozzles` · `PUT /nozzles/:id` · `DELETE /nozzles/:id` · `POST /nozzles/:id/meter-update {newMeter,reason}`
- `GET /employees` · `POST /employees` (creates a linked EMPLOYEE ledger account) · `PUT /employees/:id` · `DELETE /employees/:id`
- `GET /shift-templates` · `PUT /shift-templates/:id {name,startTime,endTime,active}`
- Shifts:
  - `GET /shifts?from&to&status` returns a list with template name, status, totals.
  - `GET /shifts/open` returns the currently open shifts.
  - `GET /shifts/next` suggests the next shift to open: `{templateId, businessDate, nozzles:[{nozzleId,unitNo,product,tank,openingMeter,lastEmployeeId}]}`.
  - `POST /shifts/open {templateId,businessDate,assignments:[{nozzleId,employeeId}]}`. Opening meters fill automatically from the last closing meter.
  - `GET /shifts/:id` returns the full shift: readings grouped by product with subtotals, plus dips, denomination, and reconciliation.
  - `PUT /shifts/:id/readings {readings:[{id,closingMeter,testLiters,employeeId}]}` saves the meter reading and (re)posts the METER_SALE journal.
  - `GET /shifts/:id/reconciliation` returns `{meterValue,creditValue,cardBankValue,cashSaleValue,cashExpected,cashCounted,shortExcess, missing:{nozzles:[],tanks:[],denomination:bool}}`.
  - `POST /shifts/:id/close {counts:{"5000":n,...,"coins":"amount"}, remarks, chargeEmployeeId?}` saves the denomination, checks the requirements, and posts the SHIFT_CLOSE journal.
  - `POST /shifts/:id/reopen {reason}` (admin only) reverses the close journal and is audited.
- Tank dip: `GET /tank-dips?from&to&tankId` · `POST /tank-dips {tankId,businessDate,shiftId?,dipMm}` returns `{dipLiters,bookStock,varianceL,variancePct,flagged}` · `DELETE /tank-dips/:id`

## Finance (src/finance/*)
- Accounts:
  - `GET /accounts?type&search&leafOnly=true` returns `[{id,code,name,type,nature,isGroup,isSystem,parentId,phone,cnic,vehicleNumbers,creditLimit,balance}]`.
  - `GET /accounts/tree` · `POST /accounts` · `PUT /accounts/:id` · `DELETE /accounts/:id`. Only non-system accounts with no postings can be deleted.
  - `GET /accounts/:id/ledger?from&to` returns `{account, opening, rows:[{date,voucherRef,narration,debit,credit,balance}], closing}`.
  - `GET /accounts/finder?q=` returns `[{account,balance,lastTransactions:[...10]}]`.
- `/purchases` lines: `[{productId,tankId?,qty,rate,dipBeforeMm?,dipAfterMm?}]`, plus `supplierId,invoiceNo,businessDate,tankerNo,freight,tax,remarks`.
- `/credit-sales` fields: `customerId,vehicleNo,slipBookNo,slipNo,productId,liters,rate?,shiftId?,employeeId?,businessDate,remarks`. Use `GET /credit-sales/check-limit?customerId&amount` to check the credit limit.
  `customerId` may point to a customer or worker ledger.
- `GET /khata` lists customer and worker ledgers with current due balances. `POST /khata/people {name,phone?,vehicleNo?}` opens a customer khata; workers are added through `POST /employees` and receive their own ledger.
- `GET /khata/:accountId?from&to` returns daily fuel totals, credit slips, cash received, due/advance and the account's uploaded bills. `POST /khata/:accountId/payments {businessDate,amount,note?}` posts a Cash IN voucher against that khata.
- `POST /khata/:accountId/attachments` accepts multipart `file` (JPG, PNG, WebP or PDF, max 4 MB), `businessDate` and optional `note`. `GET /khata/:accountId/attachments/:id/file` retrieves it after station/account authorization; `DELETE /khata/:accountId/attachments/:id` removes it.
- `/collections` fields: `type(CASH_SALE|CARD|BANK),accountId,amount,reference,shiftId?,businessDate,remarks`.
- `/lube-sales` fields: `paymentMode(CASH|CREDIT|BANK),customerId?,bankAccountId?,businessDate,shiftId?,discount,lines:[{productId,qty,rate}]`.
- `/direct-sales` fields: `paymentMode,customerId?,partyName,vehicleNo,tankId,liters,rate,businessDate,shiftId?,remarks`.
- `/cash-vouchers` fields: `type(CASH_IN|CASH_OUT|EXPENSE|BANK_DEPOSIT|BANK_WITHDRAWAL|BANK_TRANSFER),accountId,counterAccountId?,amount,chequeNo,businessDate,narration`, plus multipart `receipt` for expenses.
  - CASH_IN: Dr Cash / Cr account. CASH_OUT: Dr account / Cr Cash. EXPENSE: Dr expense head / Cr Cash or bank (counterAccountId). BANK_DEPOSIT: Dr bank / Cr Cash. BANK_WITHDRAWAL: Dr Cash / Cr bank. BANK_TRANSFER: Dr to-bank (accountId) / Cr from-bank (counterAccountId).
- `/journal-vouchers` fields: `businessDate,narration,lines:[{accountId,debit,credit,narration}]`.
- `/supply/lots` fields: `lotNo,supplierId,productId,qty,rate,freight,otherExpense,vehicleNo,businessDate`. `/supply/deliveries` fields: `lotId,customerId,qty,rate,freight,vehicleNo,businessDate`. `GET /supply/lots/:id/profit` returns the lot's profit.
- `GET /denominations?date` · `POST /denominations {businessDate,counts,remarks}` (end-of-day count) · `GET /denominations/system-cash?date`
- Day close:
  - `GET /day-close/status?date` returns `{date,closed,openShifts:[...],pumpSalesControl,canClose}`.
  - `POST /day-close {businessDate,remarks}` · `POST /day-close/reopen {businessDate,reason}` (admin only) · `GET /day-close?from&to`
- `GET /opening-balances` · `POST /opening-balances {asOfDate,accounts:[{accountId,amount,type:DR|CR}],tanks:[{tankId,qty,rate}],lubricants:[{productId,qty,rate}],meters:[{nozzleId,meter}]}`
- `GET /bank-reconciliation?bankAccountId&from&to` · `POST /bank-reconciliation {lineIds:[],clearedAt}` · `POST /bank-reconciliation/unclear {lineIds}`
- `GET /financial-years` · `POST /financial-years/:id/close`

## Reports & dashboard (src/reports/*)
- `GET /dashboard` returns `{today:{salesByProduct:[{product,liters,amount}],totalSales}, shifts:{open:[...],lastClosed}, cashInHand, receivables, payables, tanks:[{id,name,product,stockQty,capacity,pct}], lowStock:[...], salesTrend:[{date,amount,liters}] (30 days)}`
- `GET /reports` returns the catalogue `[{key,title,filters:[...]}]`.
- `GET /reports/:key?from&to&...filters&format=json|pdf|xlsx&consolidated=true`
  - JSON returns `{title, subtitle, columns:[{key,label,align,type:'text'|'money'|'qty'|'date'}], rows:[...], totals?:{...}}`.
  - PDF and XLSX return a file download.
  - Report keys: `general-ledger, trial-balance, balance-sheet, income-statement, stock, purchases, sales, credit-sheet, daily-cash, shift, nozzle-man, delete-history, missing-slips, supply-in, supply-out, supply-profit, credit-sales-profit, direct-sales, lube-profit, dip-variance, meter-reading, customer-aging, customer-statement, rate-history, cash-book`
