# Accounting posting rules

Phase 1 shows an **accounting preview only**. Phase 2 enables atomic posting after the chart of accounts, tax treatment, costing method, and fiscal calendar are approved. A preview cannot be represented as a posted journal.

| Source event | Debit | Credit | Timing and guard |
| --- | --- | --- | --- |
| Cash/card fuel sale | Cash or settlement clearing | Fuel revenue; output tax if applicable | Sale confirmed; tender split preserved. |
| Credit fuel sale | Customer receivable | Fuel revenue; output tax if applicable | Credit authorization and invoice confirmation. |
| Cost of sold fuel | Cost of goods sold | Fuel inventory | Same posting transaction as sale, using approved cost policy. |
| Confirmed fuel receipt | Fuel inventory | Goods received not invoiced | Receipt posted once; quantity and valuation basis configured. |
| Supplier bill | Goods received not invoiced; input tax/variance as configured | Supplier payable | Three-way match or approved tolerance exception. |
| Customer receipt | Cash/bank | Customer receivable | Allocation to invoice/statement. |
| Supplier payment | Supplier payable | Bank/cash | Authorized payment. |
| Approved stock loss | Stock loss expense | Fuel inventory | Separate approved adjustment, never hidden in reconciliation. |
| Approved stock gain | Fuel inventory | Stock gain account | Separate approved adjustment. |
| Bank deposit | Bank | Cash in transit/cash | Deposit verified; avoid duplicate cash recognition. |
| Expense/payroll | Expense accounts | Payable or cash/bank | Phase 2/4 policy and period checks. |

Every posting profile is scoped to legal entity, branch or product category, effective interval, and source event. Posted lines use exact decimal amounts, balance per legal entity and currency, and preserve source ID, rate/tax/cost snapshots, fiscal period, and idempotency key. Locked periods reject posting. Corrections create reversal plus corrected entry. Tax and fuel costing details remain open under D11.
