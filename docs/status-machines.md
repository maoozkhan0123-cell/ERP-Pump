# Controlled status machines

Every transition records actor, UTC timestamp, previous/new state, reason when required, and policy version. The API rejects any transition not listed here. Lock and posted states are immutable; corrections create linked records.

| Object | Allowed path | Special guard |
| --- | --- | --- |
| Shift | Draft → Open → Closing → Needs Review → Closed → Locked | Closing checks required readings, cash, payments, unconfirmed receipts. Needs Review can return to Closing with reason. A locked shift never reopens in place. |
| Meter reading | Draft → Verified → Locked | Decrease requires confirmed rollover; after lock use correction record. |
| Tank reading | Draft → Verified → Locked | Calibration/source and timestamp required before verification. |
| Goods receipt | Draft → Inspecting → Accepted → Posted | Exception can branch from Inspecting; approved exception returns to Accepted. Posted receipt reverses through a new linked stock movement. |
| Reconciliation | Draft → Calculated → Needs Review → Investigating → Approved → Locked | Calculated may go directly to Approved only below threshold; high-risk approval requires independent reviewer and resolved investigation. Recalculation from Calculated/Needs Review produces a new version. |
| Purchase advice | Draft → Submitted → Approved → Ordered → Closed | Submitted may be Rejected → Draft; Draft/Submitted may be Cancelled with reason. Receipt/bill statuses belong to their own documents. |
| Invoice | Draft → Confirmed → Posted → Partially Paid → Paid | FBR submission is a separate compliance status, not a financial status. Posted invoice correction uses credit note/reversal. |
| Journal | Draft → Posted → Reversed | Reversal creates a separate balanced entry. |

`Cancelled`, `Rejected`, `Exception`, and `Reversed` are terminal or explicit branches, never silent edits. A user may not approve their own material adjustment, reversal, or exception.
