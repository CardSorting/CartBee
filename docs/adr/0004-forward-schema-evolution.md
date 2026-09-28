# ADR-0004: Strengthen forward schema evolution

Status: Proposed

Date: 2026-09-28

## Context

The repository already applies migrations 001–003 under an advisory transaction lock and records names in cartbee.schema_migrations. The gap is demonstrated upgrade safety and migration integrity, not adding a ledger from scratch.

## Decision proposal

Keep numbered forward migrations and add a documented integrity policy for applied SQL. Define adoption of existing ledger rows before introducing checksums. Exercise fresh installation, upgrades from supported historical schemas, repeat application, concurrent migrators, and a deliberately failing migration. Prefer expand/contract changes that permit application rollback; destructive steps require a backup and restore rehearsal.

## Alternatives

Rewriting already-applied SQL makes installations diverge. Automatic down migrations can destroy commerce data. A schema-framework replacement is unnecessary without a measured limitation.

## Consequences and open decisions

Checksum adoption cannot invent historical content: existing installations need an explicit verification/baseline path. A failed upgrade must leave a usable prior schema or a demonstrated restoration path.

## Acceptance evidence

Upgrade fixtures preserve orders, money, stock, events, and authority; interrupted or failed migrations leave no partial ledger entry; drift handling and restore steps are tested and documented.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [packages/database/src/index.ts](../../packages/database/src/index.ts)
- [packages/database/migrations/001-commerce.sql](../../packages/database/migrations/001-commerce.sql)
- [packages/database/migrations/002-commerce-lifecycle.sql](../../packages/database/migrations/002-commerce-lifecycle.sql)
- [packages/database/migrations/003-admin-operator.sql](../../packages/database/migrations/003-admin-operator.sql)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
