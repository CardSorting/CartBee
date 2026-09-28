# ADR-0001: Preserve the existing commerce architecture

Status: Accepted

Date: 2026-09-28

## Context

CartBee already separates portable domain and core code from PostgreSQL, HTTP, queue adapters, and SDK clients. Replacing this stack would broaden the work before its recovery guarantees are proven.

## Decision

Keep TypeScript ESM npm workspaces, PostgreSQL as the commerce authority, the transactional outbox, and BroccoliQueue/BroccoliDB as the embedded delivery runtime. Keep the supplied long-lived Node host. Next.js remains a host/admin implementation detail; storefronts integrate over HTTP or the fetch-only SDK. Preserve integer minor-unit money, one currency per store, store-scoped authority, and conservative per-store transaction locking.

## Alternatives

An all-in-one storefront framework would impose customer UI conventions. A distributed broker or a replacement database would introduce an unmeasured migration. Neither is justified by current evidence.

## Consequences and open decisions

One process owns each queue workspace. Plugins are trusted in-process code, not a security sandbox. No horizontal-scaling claim follows from portable HTTP adapters. External provider I/O must remain outside database locks.

## Acceptance evidence

Existing boundary, transaction, tenant-isolation, idempotency, and lifecycle tests must remain green. A replacement of these boundaries requires a superseding ADR with migration and recovery evidence.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [packages/domain/src/index.ts](../../packages/domain/src/index.ts)
- [packages/core/src/commerce.ts](../../packages/core/src/commerce.ts)
- [packages/database/src/index.ts](../../packages/database/src/index.ts)
- [packages/queue/src/index.ts](../../packages/queue/src/index.ts)
- [test/boundaries.test.mjs](../../test/boundaries.test.mjs)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
