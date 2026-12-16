# Initial permissions matrix

Permissions are additive only within assigned tenant and branches. `Own` means records created or assigned to that user. `Review` never includes self-approval of a high-risk adjustment. Amount and variance thresholds narrow these grants through effective-dated policies.

| Action | Operator | Cashier | Supervisor | Branch manager | Accountant | CFO | Tenant admin | Auditor |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| View branch operations | Assigned | Assigned | Assigned | Assigned | Assigned | Assigned | Assigned | Assigned read-only |
| Open/close shift | — | — | Yes | Yes | — | — | Configurable | — |
| Enter meter/tank reading | Own | — | Yes | Yes | — | — | Configurable | — |
| Confirm fuel receipt | Draft | — | Yes | Yes | — | — | Configurable | — |
| Record sale/payment | — | Yes | Yes | Yes | — | — | Configurable | — |
| Count cash | — | Own | Yes | Yes | — | — | — | — |
| Calculate reconciliation | — | — | Yes | Yes | View | View | Configurable | View |
| Investigate variance | — | — | Assigned | Yes | View | Review | Configurable | View |
| Approve material variance/adjustment | — | — | Policy only | Policy only | — | Yes | Policy only | — |
| Preview accounting | — | — | View | View | Yes | Yes | Yes | View |
| Post/reverse journal (Phase 2) | — | — | — | — | Post within policy | Approve/reverse | Policy only | — |
| Manage roles and branch access | — | — | — | — | — | — | Yes | — |
| Export sensitive reports | — | — | Policy | Policy | Policy | Yes | Yes | Policy |

**Enforcement:** API permission code plus tenant/branch query scope, status, ownership, maker-checker rule, and threshold. UI hides unavailable actions but is never the sole control. Denials and privileged exports are audited. Permission changes and delegation require actor, effective interval, reason, and old/new values.
