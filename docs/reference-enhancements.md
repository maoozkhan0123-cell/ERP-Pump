# Reference photographs — implementation map

The supplied handwritten note requests daily sales, dip/stock/readings/testing, daily credit sheet, debit billing, bill book and monthly sheet. The user confirmed customer credit billing and supplier purchase billing must be separate.

Implemented in this increment:

- Daily meter register grouped by product, opening/closing totalizers, returned/removed test liters, net sales and tank mapping; links to the existing entry workflow and print.
- Tank dip register with opening, receipts and physical closing in observed liters. Certified calibration data is still required for conversion from dip height.
- Separate customer accounts/receivables and supplier accounts/payables; immutable commercial bills and payment entries, exact quantity/rate arithmetic, duplicate reference protection, branch permissions and audit.
- Daily date-filtered account sheet, bill book, individual bill print, and monthly statement with opening, billed, paid/received and closing balance.
- Stock register columns aligned with the reference: opening, received, excess, short, total, meter sales, direct sales, tests, book/physical closing. Rate/value remain unavailable until costing is configured.

Commercial bills classify financial obligations. They do not deduct nozzle stock or receive fuel a second time. They are not general-ledger journals or FBR-accepted tax invoices.

The next office expansion implements non-fuel inventory purchases/cash/credit sales, cash in/out, deposits/withdrawals, denomination counts, expense vouchers and manager treasury reversals. Bank-statement reconciliation, chart of accounts, GL journal vouchers, trial balance, balance sheet, missing-slip reports and complete linked financial returns/reversals remain in the phase plan. See pakistan-pump-scope.md for the full status. Exact bill-book and monthly-sheet stationery remains pending the promised reference images. No fictitious charts or negative stock from the reference were copied.
