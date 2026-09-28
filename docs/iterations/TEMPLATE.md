# RNN: Iteration report

Status: Draft

Owner: Assign before implementation

ADR: Accepted decision path and review

Implementation: PR and full tested commit SHA

## Scope and readiness

Outcome, exclusions, appetite, true dependencies, affected contracts, risks, and each gate ID. Identify the smallest end-to-end slice. Record assumptions and what evidence would invalidate them.

## Gate evidence

For each gate: exact procedure, environment, tested commit, UTC observation time, actual result, durable artifact link, reviewer and review time. Preserve failed attempts and their resolution. Link the matching revision-bound JSON receipt. Do not store secrets. Include boundary-specific browser/crash/upgrade/restore checks as required.

## Compatibility and recovery

Persisted data/API/event compatibility, rollback versus forward repair, pending external operation behavior, and known limitations. Disabling new traffic must not stop callbacks, refunds or reconciliation.

## Outcome and review

Observed outcome versus acceptance criteria; integrator/operator feedback; unresolved defects and disposition. Independent review for money/security/release gates. A green command alone does not prove operational readiness.

## Replanning history

Record blockers, unblocking action, scope/revision changes, invalidated receipts, and dependent work reopened. Preserve failed attempts. At the appetite checkpoint, explain split, stop or continuation. Update manifest state only after actual review.

## Release disposition (when applicable)

Immutable candidate, store cohort, maximum exposure, minimum observation count/window, numeric guardrails, tested abort actions, on-call owner and explicit go/no-go. Insufficient observation is inconclusive. Record feature-flag expiry and follow-up cleanup.
