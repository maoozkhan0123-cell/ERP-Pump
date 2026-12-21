# Accountant cutover and rollback checklist

This is a gate for future production activation, not approval to activate it. The owner must explicitly approve a dated cutover after the accountant signs the reconciliations. Keep the paper books during a parallel period and retain source scans.

## Before a cutover date is proposed

- Record the legal company and branch for each station. Confirm every user's branch and role; remove unrelated access.
- Take a consistent PostgreSQL backup and application/file attachment backup. Restore both into an isolated environment and verify login, balances, documents and attachments. Record restore time and responsible person.
- Reconcile opening trial balance, cash and bank balances, customer and supplier ledgers, employee advances, fuel tanks, opening nozzle meters, lubricant quantities and values. Sign each source register page and ERP total.
- Run the manual-register templates through a reviewed import workflow only after one is built. The current CSV files are preparation templates; they are not an import feature.
- Verify invoice/slip/PDF printouts, numbering, reversals, audit trail, exports, day close and permission-denial tests with staff roles.
- Train shift operators, cashier, stock clerk and accountant on a complete practice day in the isolated preview. Record corrections and repeat until their totals agree.

## Parallel operations

For each business day, enter transactions in both the paper book and ERP. Compare shift sales, meter totals, tank stock, credit slips, customer receipts, supplier bills, cash counts, bank movements, inventory and the trial balance. The accountant records every variance, source page, owner and resolution. Do not stop paper records while any unexplained variance or missing document remains.

## Production activation

After owner approval, freeze the cutover opening numbers and take a fresh verified backup. Apply additive migrations in the approved window, verify row counts and balances, then enable staff access. Keep the prior application release and its configuration available. Monitor posting errors, authorization denials, backup completion and daily closing. Never seed demo records in production.

## Rollback if validation fails

Stop new ERP postings, preserve request and audit logs, and return staff to the paper process. Restore the prior application release. Restore the pre-cutover database only if no valid production postings need preservation; otherwise use a reviewed forward correction or export-and-replay plan. A database restore can erase post-backup transactions, so the accountant and owner must approve the exact recovery point. Reconcile restored balances and documents against the paper records before reopening ERP entry.
