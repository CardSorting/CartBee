# ADR-0012: Small vertical slices and early consumer feedback

Status: Proposed

Date: 2026-09-28

## Context

The initial roadmap delayed external integration and SDK packaging until after most backend hardening. This conflated priority with technical dependency and deferred feedback on the reason CartBee exists.

## Decision proposal

Validate a complete external storefront/operator journey using the test provider soon after repeatable CI. Deliver thin end-to-end PRs through domain, API, SDK, and client where necessary. Use Now/Next/Later as confidence horizons and a five-working-day review checkpoint for work without gate evidence; split or reshape at that checkpoint rather than extending invisible work. Preserve stable roadmap IDs and independent dependency edges. Pack the SDK before publishing it.

## Alternatives

Horizontal phases such as all backend then all UI postpone integration risk. Copying a large company sprint size or a six-week cycle without a team/workload baseline would create ceremony, not a useful constraint.

## Consequences and open decisions

One active or blocked iteration is appropriate to the current workstream. It is a capacity policy, not a universal standard. More simultaneous streams need an explicit policy revision and ownership model. The early sandbox journey does not authorize live commerce or waive reliability gates.

## Acceptance evidence

Meet every gate for R11 in [the roadmap](../../ROADMAP.md), using revision-bound evidence receipts. A source describes an established practice; the application to CartBee is our proposed decision, not an assertion that those companies use CartBee's architecture.

## Reversal or supersession

Record rejected assumptions and a superseding ADR if this decision fails. Reopen affected gates and dependents; preserve history and demonstrate recovery for persisted or externally executed operations.

## Sources reviewed 2026-09-28

- [Basecamp Shape Up scopes](https://basecamp.com/shapeup/3.3-chapter-12)
- [Markdown Architectural Decision Records](https://adr.github.io/madr/)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
