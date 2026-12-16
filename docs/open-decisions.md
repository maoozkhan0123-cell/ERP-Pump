# Open business decisions

| ID | Decision needed | Safe working default | Effect if changed |
| --- | --- | --- | --- |
| D01 | One owner, several legal entities, or dealer/OMC network? | One tenant may contain multiple legal entities; branch access is explicit. | Tenant onboarding, consolidation, data-sharing policy. |
| D02 | Shift pattern, midnight crossing, operational day boundary? | **Confirmed:** 06:00 boundary in Pakistan time; shifts may cross midnight under the selected working rule. | Shift uniqueness and daily reporting. |
| D03 | Is fuel sale truth meter totals, dispenser transactions, or both? | **Confirmed:** meter totals are authoritative; transactions are cross-check data. | Sale attribution and discrepancy rules. |
| D04 | Do meter tests return fuel to the same tank, another tank, or leave stock? | A test needs a disposition; unclassified tests block reconciliation. | Physical stock formula. |
| D05 | Is commercial fuel stock and delivery settlement based on observed or temperature-corrected liters? | **Confirmed for stock reconciliation:** observed liters; corrected shown separately. Supplier settlement basis remains to be specified. | Supplier matching and accounting. |
| D06 | Is direct sale metered through a nozzle? | If metered, it is included in nozzle sales and only classified commercially; if unmetered, it is a separate stock issue. | Prevents double counting. |
| D07 | Tank calibration method, interpolation, water deduction, and approved correction factors? | Store certified table and raw readings; do not auto-correct volumes until method is signed off. | Tank conversion and loss calculations. |
| D08 | Allowed variance liters/percent, throughput denominator, and review levels? | Either absolute-liter or percent threshold breach triggers review; percent uses sales + issues, null at zero throughput. Thresholds configurable by branch/product. | Alerts and approvals. |
| D09 | Cash variance threshold and who may authorize missing readings? | Any missing mandatory reading blocks close; any nonzero cash variance needs reason, material variance needs another approver. | Shift close rules. |
| D10 | Meaning and accounting treatment of `OTO` on purchase advice? | Preserve as a named commercial adjustment with no automatic accounting effect. | Purchase totals and posting. |
| D11 | Chart of accounts, taxes, fiscal year, inventory costing? | Configurable mappings; no production posting until signed off. | Phase 2 engine and reports. |
| D12 | Exact FBR registration, integrator, invoice type, and current API? | Mock adapter only. | Production invoicing. |
| D13 | OGRA submission path and installed ATG/dispenser models/protocols? | Normalized edge contracts and simulator only. | Hardware and regulatory integrations. |
| D14 | Required invoice/challan/statement layouts and bilingual master data? | English and Urdu interface labels; bilingual printable templates later. | UI and print layouts. |
| D15 | Hosting, offline duration, backup RPO/RTO, and data retention? | Local development only; no production deployment commitment. | Infrastructure and edge queue. |

Confirmed on 11 December 2026: D02 operational day boundary, D03 meter-source priority, and D05 observed-liter reconciliation basis. Priority still open for the first operational slice: D04 and D06–D09. Decisions D12–D15 can wait until the relevant integration/deployment phase.
