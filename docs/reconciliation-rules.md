# Wet-stock reconciliation rules v1

## Units and cutoff

All formula inputs are nonnegative decimal liters with at most three fractional digits. The engine uses exact scaled integer arithmetic and emits three-decimal strings. Each reconciliation covers one tank, one product assignment, and one shift cutoff. Source event times must be within the configured interval and interpreted in UTC; an event on the boundary belongs to the interval starting at that boundary. The database owns event selection and prevents the same source movement from being selected twice.

## Meter and tests

`gross nozzle liters = closing totalizer − opening totalizer`, after an explicitly approved rollover adjustment using a configured modulus. `net nozzle sale liters = gross − approved test liters − other approved non-sale nozzle liters`. Negative net is invalid. Imported transaction liters are a cross-check while meter totals are authoritative (D03). Do not add transaction liters to meter liters.

Every test has one physical disposition:

- **Returned to source tank:** included in gross meter movement but not in sale; no net tank issue.
- **Removed from site:** excluded from sale and included once as `approvedTestsOut`.
- **Transferred to another tank:** excluded from sale, included once as `transfersOut` at source and `transfersIn` at destination.
- **Unknown:** reconciliation is blocked.

Nozzle sales must be allocated to the effective source tank. A direct sale already included in a nozzle total is a commercial classification, not an additional physical issue. Unmetered direct sales are `directSales`.

## Formula

```text
bookClosing = opening + verifiedReceipts + transfersIn + returnsIn
            - netDispenserSales - unmeteredDirectSales
            - transfersOut - approvedTestsOut - approvedOtherIssues
varianceLiters = physicalClosing - bookClosing
throughput = netDispenserSales + unmeteredDirectSales
           + approvedTestsOut + approvedOtherIssues
variancePercent = null if throughput = 0, else varianceLiters / throughput × 100
```

Percent is rounded half away from zero to four decimal places for display. Threshold decisions compare unrounded exact values by cross multiplication. A breach occurs if either configured absolute-liter threshold or percentage threshold is exceeded; zero throughput is tested only against liters. The threshold must be stored with the calculation snapshot.

## Observed and corrected volume

The first release computes the book reconciliation using **observed liters**. Temperature-corrected liters are stored with their method/version and shown separately; never combine observed and corrected inputs. This is a working assumption pending D05 and D07.

## Validation and lifecycle

Opening and closing physical readings must be verified, product assignment must match, receipts must be posted, and no movement may be duplicated. Missing closing physical volume or unclassified test prevents a complete calculation. A calculation stores input IDs/hashes, rule version, thresholds, result, and creator. A new input creates a new draft calculation. A material breach moves to Needs Review and creates an investigation; a different authorized person approves adjustment. Approval does not silently change stock. A separate stock adjustment posts any accepted gain/loss.

## Worked example

Opening 10,000 L + receipt 4,000 L − net nozzle sales 3,000 L − removed test 20 L = book closing 10,980 L. Verified physical closing 10,950 L gives −30 L variance. Throughput is 3,020 L, so displayed variance is −0.9934%. The 20 L test is not removed from sale **and** subtracted twice from stock.
