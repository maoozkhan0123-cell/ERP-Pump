# BRD and prompt review

Reviewed the original Word PRD and Codex prompt on 11 December 2026. Both describe a coherent petroleum retail scope and a sensible staged architecture. The main implementation risk is not missing modules; it is ambiguous physical movement, accounting timing, and approval rules in the first working day.

## Changes made to the build baseline

| Finding | Why it matters | Resolution in v1.1 |
| --- | --- | --- |
| The original variance formula subtracts dispenser sales and tests but does not state whether dispenser sales are gross or net. | Tests can be subtracted twice or not at all. | Define net sale liters, test dispositions, and the physical movement formula in `reconciliation-rules.md`. |
| Meter transactions and shift totalizers are both requested. | Adding both inflates sales and understates tank stock. | Meter totals are confirmed as authoritative; transactions cross-check them. |
| Observed and corrected liters are requested without an official stock basis. | Mixing them creates apparent gains/losses. | Observed liters are confirmed for stock reconciliation; corrected values remain separate. |
| Phase 1 requests an accounting preview while accounting implementation is scheduled for Phase 2. | A preview might be mistaken for a posted ledger. | Label Phase 1 preview provisional and reserve posting for Phase 2. |
| Purchase advice workflow includes receipt, bill, payment, and close states. | These are different documents with different owners and immutability rules. | Split advice, receipt, invoice, and journal state machines. |
| Invoice FBR pending is mixed with financial invoice status. | A provider retry should not reverse an otherwise valid commercial invoice state. | Treat FBR compliance as a separate integration status. |
| Regulatory and hardware requirements cite standards and protocols but do not supply signed technical specifications or registration details. | Production compliance cannot be inferred from a generic adapter. | Keep mock contracts until current official and vendor details are confirmed. |
| Original first-release page list is much broader than one reviewable operating slice. | Generating placeholders would hide missing controls. | Deliver Phase 0 foundation, then a complete forecourt day and reports. |

## Highest-priority remaining questions

Meter-test disposition and direct-sale attribution (D04, D06) are required before a trusted reconciliation. Calibration and variance thresholds (D07, D08) affect volume conversion and review decisions. Cash exception authority (D09) affects shift closure. See `open-decisions.md` for safe working behavior and the later questions.
