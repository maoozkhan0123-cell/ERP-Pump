# Local office API

Development requests use `x-demo-user`. All routes enforce the authenticated demo user's assigned branch and action permission. Money, rates and quantities are decimal strings; dates are explicit business dates. These endpoints are not production authentication or regulatory integrations.

## Cash and banking

`GET /api/branches/:branch/treasury` returns `accounts`, `events`, `denominations`. Accounts include exact current balances. Events include source/destination names and reversal links.

`POST` accepts:

- `ACCOUNT`: `name`, `kind` (`CASH`, `BANK`, `WALLET`), `opening`. Manager/finance permission required.
- `CASH_IN`: `reference`, `date`, `destinationId`, `amount`, optional `remarks`.
- `CASH_OUT` / `EXPENSE`: `reference`, `date`, `sourceId`, `amount`, `remarks`; expenses require `category`.
- `TRANSFER`: same fields with both account IDs. Accounts must differ and belong to the branch.
- `REVERSAL`: `reference`, `date`, `reversalOf`, `remarks`. Manager/finance permission and reason required; original remains immutable. Linked commercial settlements cannot be reversed independently.

Posting checks current and chronological balances. Reusing identical voucher data is idempotent; conflicting data is 409. Account creation has a unique name constraint, so duplicate creation rejects rather than creating a second account.

`POST /api/shifts/:id/cash` additionally accepts `denominations` as a map of PKR denomination strings to integer count strings, plus `expected` and `reason`. `GET /api/shifts/:id` returns the saved denomination map. Shift counts are observations, not treasury transactions.

Commercial `RECEIPT` commands accept `treasuryAccountId`. Customer receipts credit the cash/bank balance; supplier payments debit it. Commercial and treasury records commit together. Older unlinked entries remain visible and are not automatically migrated.

## Non-fuel inventory

`GET /api/branches/:branch/inventory` returns `items` with stock/reorder indicators and `movements`.

`POST` accepts:

- `ITEM`: `sku`, `name`, `unit` (`BOTTLE`, `PACK`, `PIECE`, `LITER`, `KG`), `reorderLevel`. Manager only.
- `PURCHASE`: `itemId`, `reference`, `date`, `quantity`, `rate`, `partyId` (supplier), `remarks`.
- `SALE`: same fields, customer `partyId`, `paymentMode` (`CASH`, `CREDIT`); cash sales require `treasuryAccountId`.
- `ADJUST_IN` / `ADJUST_OUT`: item, reference, date, quantity and reason. Manager only.

Packaged units require integer quantities. Stock must remain nonnegative throughout the chronological register. Purchases and sales create `INV/<reference>` bills in the relevant commercial book. Cash sales additionally create `PAY/<reference>` customer receipts linked to treasury. A failure rolls back every record. Adjustments change quantity only and do not pretend to supply inventory valuation or GL accounting.

## Station controls

`GET /api/branches/:branch/station` returns fuel products, rates, staff, attendance and tasks.

`POST` accepts:

- `RATE`: `product`, `rate`, `effectiveAt` (Pakistan local `YYYY-MM-DDTHH:mm`), `reference`. Manager only; persisted UTC time. Historical entries are permitted as a manual rate register and do not reprice bills.
- `STAFF`: `code`, `name`, `jobTitle`, optional `phone`. Manager only.
- `ATTENDANCE`: `staffId`, `date`, `status` (`PRESENT`, `ABSENT`, `LEAVE`, `HALF_DAY`), `remarks`. Changing existing status requires a correction reason; audit preserves prior values.
- `TASK`: `reference`, `title`, `category`, `dueDate`, `notes`. Manager only.
- `COMPLETE_TASK`: `taskId`, `completionNote`. Supervisors/managers may record completion once. Identical retry succeeds; different completed evidence conflicts.

Auditors can read; operators cannot mutate these office modules. API integration tests exercise role and cross-branch rejection.
