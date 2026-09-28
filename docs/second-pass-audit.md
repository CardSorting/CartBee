# Historical initial-engine audit

This records the pre-lifecycle implementation, not the current product or feature set. The [commercial decision](product-decision.md) governs the private managed-service product. Current code includes migrations 001–003, lifecycle recovery and Admin; preserve this document as audit history.

Baseline: `npm test` passed all 14 tests on 2026-09-28. The root is not a Git
checkout; nested Broccoli projects are left unchanged.

| Boundary | Finding | Required action |
|---|---|---|
| Transactions | PostgreSQL locks the store row across commerce writes, events and idempotency; rollback and competing buyers are tested. | Preserve this conservative serialization boundary. Never call a payment provider while holding it. |
| Idempotency | Existing HTTP keys are scoped to actor, grants, cart credential and operation. Good for reversible mutations, insufficient alone for money across identities/keys. | Add one payment per order and durable, single-claim external operations with provider operation keys. |
| Inventory | Carts and quotes consume nothing. Completing checkout consumes stock while creating an unpaid order. No release/expiry exists. | Replace that permanent consumption with explicit expiring reservations, commit and release. |
| Outbox | Events and mutations commit together; durable enqueue precedes acknowledgement. At-least-once delivery and retained-job deduplication work. | Preserve; do not treat plugin execution as exactly once. Add PostgreSQL-backed recovery discovery for lifecycle work. |
| Cart authority | Hashed cart capabilities guard carts, checkout and related orders; public keys confer no operator grants. | Preserve and extend related reads; money mutations remain separately granted. |
| Store isolation | Queries use store predicates and relationships use composite foreign keys. | Apply both to all new records and callback targets. |
| Plugins | Host grants gate event/job registration; plugin code remains trusted in-process code. | Add store-scoped provider registration and narrow fulfillment capabilities. |
| Queue recovery | Persisted waiting jobs and relay ambiguity are tested; active-process death is not covered. Failed jobs need operator inspection/retry. | Add hard-restart tests, including delivery and inventory release. |
| Shutdown | Host stops intake then drains HTTP, queue and storage. Provider hangs could make that unbounded. | Bound provider calls, classify timeout UNKNOWN, test shutdown with commerce enabled. |
| API/SDK | Current routes have fetch-only SDK equivalents and independent-client coverage. | Extend both together, retaining the existing checkout completion endpoint. |
| Migration | Only repeat-safe migration 001 exists; no migration ledger. | Track numbered migrations, adopt existing 001 installations without rewriting them. |

No dashboard, frontend framework, broker, warehouse system, or package-boundary
replacement is needed. New payment/refund/fulfillment states require explicit
domain rules; provider payloads must never be interpreted heuristically.
