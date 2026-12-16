# Local commercial API

`GET/POST /api/branches/:branchId/commercial` manages customer receivables.
`GET/POST /api/branches/:branchId/payables` manages supplier payables.

GET requires branch read permission and returns accounts and chronological entries. POST requires sale permission for customers and receipt-post permission for suppliers. The local demo still uses `x-demo-user`; this is not production authentication.

POST actions:

- `CUSTOMER`: name, optional phone and vehicle/reference. The action creates an account in the endpoint's customer or supplier register.
- `BILL`: customerId (account ID), reference, date (YYYY-MM-DD), product, quantity (decimal string, 3 places), rate (decimal string, 2 places), optional remarks.
- `RECEIPT`: customerId, reference, date, amount (decimal string, 2 places), optional remarks. In the supplier register this is a payment.

Bills increase the respective receivable/payable; receipts/payments reduce it. Bills round the extended amount to two places using half-up exact integer arithmetic. A repeated reference with identical data returns the same data; conflicting data is rejected. All entries are immutable and audited. Stock is changed only by the separate operational workflow.

This is an operational subledger. General-ledger posting, fiscal tax treatment, reversal/credit-note workflows and production identity remain separate required work.

## Bill images

`POST /api/branches/:branchId/(commercial|payables)/:billId/attachments` accepts raw JPG/PNG/WebP bytes, the matching image content type, and URL-encoded `x-file-name`. Maximum 5 MB per image, 5 images per bill. File signature and declared type must match. Repeated identical content is deduplicated by SHA-256. Branch write permission and an existing bill are required.

`GET` on that path followed by `/:imageId` streams the stored bytes after branch-read and bill ownership checks. Viewing and attaching images are audited. Ledger responses include attachment metadata, never embedded image bodies. Images are stored inside the local SQLite database and included in its backup.

The bill form posts the financial record first, then uploads selected images. An upload failure explicitly reports that the bill is saved and retains form inputs for a retry; the reference prevents duplicate financial posting. Images can also be attached to existing bills.
