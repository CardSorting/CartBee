# ADR-0002: Use evidence-gated rolling iterations

Status: Accepted

Date: 2026-09-28

## Context

The initial implementation and later features were delivered before a shared release gate existed. Historical audit text now disagrees with the source.

## Decision

Use docs/roadmap.json as the ordered backlog and ROADMAP.md as its generated view. Limit work in progress to one active or blocked item. Priority order is separate from technical dependencies. Accept the linked ADR before starting. Complete each iteration with recorded scope, owner, checks, failure evidence, compatibility impact, and rollback. Compute the next item from unfinished work whose dependencies are done; never mark work complete merely because a date passed or a command ran.

## Alternatives

A date-driven feature list provides no completion evidence. Fully automatic completion from test exit codes misses operational and design review. Manual duplication of multiple roadmaps creates drift.

## Consequences and open decisions

The schema-v2 checker enforces exact record shapes, calendar dates, dependencies, accepted ADR review metadata, and per-gate evidence receipts bound to criterion digests and iteration revisions; reviewers must assess whether the evidence proves the claim. Full application CI remains R01 work and repository branch protection remains R09 work, not properties supplied by this document.

## Acceptance evidence

Roadmap validation and generation agree; invalid dependencies, cycles, multiple active items, and completion without evidence fail. The next item changes only when prerequisite completion is explicitly recorded.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [scripts/roadmap.mjs](../../scripts/roadmap.mjs)
- [scripts/roadmap-lib.mjs](../../scripts/roadmap-lib.mjs)
- [docs/development.md](../../docs/development.md)

## Second-pass refinement

The initial workflow draft was refined before its first committed use. Schema v2 replaces Markdown substring checks with typed receipts. Optional Git-base comparison preserves IDs and requires revision bumps for contract changes. This is local consistency checking, not evidence attestation; see [development workflow](../development.md) and [audit](../roadmap-audit.md). No future ADR has been accepted on behalf of a reviewer.

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
