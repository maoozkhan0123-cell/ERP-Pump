# Domain glossary

| Term | Meaning and boundary |
| --- | --- |
| Tenant | Security and data-isolation boundary for one customer organization. |
| Legal entity | Registered business that owns accounting and tax records. |
| Branch | Physical station with its own timezone, day boundary, stock, shifts, and permissions. |
| Operational day | Branch-local reporting day determined by its configured boundary, which may differ from calendar date. |
| Shift | Time-bounded operating period at one branch; may cross midnight. |
| Tank | Physical fuel container. A product assignment is effective-dated. |
| Nozzle | Metered outlet mapped to a tank and product for a dated interval. |
| Totalizer | Cumulative nozzle volume counter. A rollover is valid only with a known modulus and approval. |
| Meter test | Fuel dispensed for calibration/testing with explicit disposition: returned to source tank, transferred, or removed. |
| Observed liters | Volume as measured at its actual temperature. Initial book-stock basis. |
| Corrected liters | Volume normalized to a reference temperature by an approved method; separately stored. |
| Dip | Manual measurement of liquid height, converted through a certified tank calibration table. |
| ATG | Automatic tank gauge supplying readings and alarms through an edge adapter. |
| Ullage | Available safe fill capacity, based on the same volume basis as the tank reading. |
| Goods receipt | Verified delivery that posts a stock increase exactly once. Purchase advice or a delivery draft does not. |
| Stock movement | Signed, immutable physical change attributed to one tank, product, source, and effective time. |
| Dispenser sales | Net fuel movement classified as sale, derived from the authoritative meter or transaction source. |
| Direct sale | Bulk or other sale outside the normal nozzle flow; only separate stock movement when unmetered. |
| Book closing | Expected stock from opening stock plus and minus approved movements. |
| Physical closing | Verified tank volume at the reconciliation cutoff. |
| Variance | Physical closing minus book closing; positive means apparent gain. |
| Throughput | Sold and issued liters used as the variance percentage denominator; zero yields no percentage. |
| Investigation | Assigned review of a threshold breach, with evidence, cause, action, and resolution. |
| Posting | Irreversible accounting or stock commitment; changes use reversal and new posting. |
| Effective-dated | Record is valid over a defined time interval, preserving past mappings and prices. |
| Accounting preview | Provisional journal lines produced before Phase 2 posting is enabled. |
