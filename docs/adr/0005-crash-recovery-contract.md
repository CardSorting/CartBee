# ADR-0005: Prove crash recovery and bounded shutdown

Status: Proposed

Date: 2026-09-28

## Context

Current tests close and recreate workers and test graceful host shutdown. These do not prove recovery from an abrupt process death between provider execution, queue handoff, and durable acknowledgement.

## Decision proposal

Add subprocess fault injection at named persistence boundaries: after commerce commit before enqueue, after durable enqueue before outbox acknowledgement, after provider success before local resolution, and while a handler is active. Restart against the same database and queue directory. Define a host shutdown deadline and classify unresolved provider outcomes as UNKNOWN. Keep recovery discovery durable in PostgreSQL.

## Alternatives

Graceful restarts omit the vulnerable windows. Blind external-operation retry risks duplicate side effects. An exactly-once queue claim would overstate what this design guarantees.

## Consequences and open decisions

At-least-once delivery requires durable external idempotency. Assert business invariants rather than a fixed delivery count. A process killed before cleanup requires a test harness that reliably reclaims ports and temporary resources.

## Acceptance evidence

Every crash point converges without lost committed events, double inventory release, overselling, or duplicate money movement; hung requests/providers do not exceed the documented shutdown bound.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [packages/queue/src/index.ts](../../packages/queue/src/index.ts)
- [packages/core/src/commerce.ts](../../packages/core/src/commerce.ts)
- [apps/server/start.mjs](../../apps/server/start.mjs)
- [test/commerce.test.mjs](../../test/commerce.test.mjs)
- [test/host-smoke.mjs](../../test/host-smoke.mjs)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
