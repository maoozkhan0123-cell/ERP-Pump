# Manual register to ERP mapping

These templates are for preparing and reviewing opening data. The application does not yet import them automatically. An accountant must compare every prepared row with the paper register and approve the totals before any posting. Keep the original books and scans during a parallel verification period.

| Paper register | ERP destination | Opening data required |
| --- | --- | --- |
| Meter register | Shifts and meter readings | Station, nozzle, business date, opening meter, previous closing meter |
| Tank stock book | Tanks, calibration, opening balances, dips | Tank, product, capacity, measured liters, cost rate |
| Customer khata | Customer accounts and credit sales | Account code, name, contact, opening debit/credit, slips and receipts |
| Supplier register | Supplier accounts and purchases | Supplier code, name, opening payable or advance, unpaid invoices |
| Cash register | Cash book and denomination | Cash opening balance, physical count, responsible cashier |
| Bank book | Bank accounts and reconciliation | Account number, bank statement balance, uncleared items |
| Lubricant stock book | Products and inventory movements | SKU, unit, pack size, opening quantity and value |
| Worker register | Employees and employee accounts | Employee ID, role, advances and deductions kept separate from customers |
| Daily closing sheet | Day Close | Shift close, Pump Sales Control, cash count, stock variance, approvals |
| Expense register | Expense vouchers and general ledger | Expense date, account, amount, receipt and payment source |

Templates in `docs/import-templates/` contain headers only. Use one company and one branch per file. `opening_balance_side` is `DR` or `CR`; do not enter the same amount again as a historical transaction. Preserve the paper page reference and source document ID. No uploaded OCR value should be posted without human review.

Migration sequence: inventory the books, confirm legal company and branch mapping, take a database backup, validate CSV columns and duplicate references in an isolated copy, reconcile opening totals, receive accountant approval, import, compare ERP reports to paper reports each day, then test a full restore. Record every correction as a new audited adjustment rather than editing historical posted entries.
