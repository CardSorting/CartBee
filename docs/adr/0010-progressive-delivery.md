# ADR-0010: Progressive delivery with a safe stop path

Status: Proposed

Date: 2026-09-28

## Context

A green test run is distinct from exposing a store to a new checkout or payment behavior. CartBee also cannot deploy concurrent replicas over a shared embedded queue workspace.

## Decision proposal

Use short-lived branches and small protected PRs. Prefer ordinary required checks and up-to-date branches initially; introduce merge queues only when traffic and repository capability justify them, with merge_group checks. Deploy a compatible build disabled, enable a stable store cohort, hold for observed outcomes, then promote. Record flag ownership and removal. Disabling new checkout/payment initiation must preserve callbacks, reconciliation, refunds, and pending-operation processing. Rehearse this in a sandbox before a live pilot.

## Alternatives

Percentage-of-request money routing can switch behavior mid-operation; keep a stable store/operation assignment. Blind application rollback cannot undo a charge or destructive migration. A full feature-flag platform is unnecessary for one controlled cohort; start with an audited operator mechanism.

## Consequences and open decisions

Choose numeric cohort exposure, hold window, minimum observation count, rollback compatibility, and abort criteria in a reviewed release record. Never shadow a money write or launch two queue owners to simulate a canary. Release/security evidence requires a reviewer distinct from its implementation owner.

## Acceptance evidence

Meet every gate for R09 in [the roadmap](../../ROADMAP.md), using revision-bound evidence receipts. A source describes an established practice; the application to CartBee is our proposed decision, not an assertion that those companies use CartBee's architecture.

## Reversal or supersession

Record rejected assumptions and a superseding ADR if this decision fails. Reopen affected gates and dependents; preserve history and demonstrate recovery for persisted or externally executed operations.

## Sources reviewed 2026-09-28

- [GitHub merge queue documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
- [GitLab feature flag lifecycle](https://docs.gitlab.com/development/feature_flags/)
- [Google SRE canarying](https://sre.google/workbook/canarying-releases/)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
