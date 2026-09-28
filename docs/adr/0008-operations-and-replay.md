# ADR-0008: Make failures observable and recovery actionable

Status: Proposed

Date: 2026-09-28

## Context

The engine exposes attention items and manual reconciliation; PostgreSQL events and queue state remain separate durable stores. There is no demonstrated operator replay and restore workflow in the root project.

## Decision proposal

Define readiness separately from liveness; measure outbox age, queue failure/age, overdue reservations, uncertain payments/refunds, and reconciliation exhaustion. Add authorized, bounded, dry-run-capable recovery tooling with audit records and stable replay identities. Document consistent database/queue backup and rehearse restoration to an isolated environment.

## Alternatives

Deleting the queue to recover loses acknowledged work. Replaying all events without destination idempotency may duplicate external effects. Metrics without a response runbook do not make failures actionable.

## Consequences and open decisions

Replay scope, retention periods, recovery time and recovery point targets must be chosen from deployment requirements before acceptance. Retention must not erase unresolved money operations or required deduplication evidence.

## Acceptance evidence

Injected outages surface actionable signals; replay respects store/grant boundaries and cannot duplicate completed effects; an isolated restore accounts for committed orders, money, stock, and pending deliveries within recorded recovery targets.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [packages/queue/src/index.ts](../../packages/queue/src/index.ts)
- [packages/database/src/index.ts](../../packages/database/src/index.ts)
- [docs/operations.md](../../docs/operations.md)
- [docs/operator-surface.md](../../docs/operator-surface.md)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
