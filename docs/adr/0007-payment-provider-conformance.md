# ADR-0007: Integrate one real payment provider through conformance tests

Status: Proposed

Date: 2026-09-28

## Context

The bundled provider simulates payments. Provider registration, callbacks, uncertain outcomes, and reconciliation exist, but those contracts have not yet been proven against a real gateway.

## Decision proposal

Select one provider after recording target country, currency, payment method, customer-action flow, and sandbox access. Implement an adapter through the existing plugin contract. Use provider-side idempotency, verified callbacks, canonical remote status lookup, and bounded requests. Run a shared conformance suite against the test provider and a sandbox adapter before considering a limited live pilot.

## Alternatives

Embedding provider-specific state into the core weakens the headless contract. Supporting several providers at once makes ambiguous-money behavior harder to diagnose. A sandbox pass alone is not a live launch approval.

## Consequences and open decisions

Provider selection is deliberately open. Current official provider documentation must be reviewed when implementing the adapter. Duplicate/out-of-order callbacks, callback replay, authorization/capture, customer action, currency validation, and refund ambiguity need explicit mappings.

## Acceptance evidence

Sandbox evidence covers successful and declined payments, authorization/capture if supported, customer action, duplicate callbacks, timeout-after-success, partial/full refunds, and refund uncertainty. Durable reconciliation proves no duplicate charge or refund.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [packages/domain/src/commerce.ts](../../packages/domain/src/commerce.ts)
- [packages/core/src/commerce.ts](../../packages/core/src/commerce.ts)
- [packages/payment-test/src/index.ts](../../packages/payment-test/src/index.ts)
- [docs/plugins.md](../../docs/plugins.md)

## Provider contract references

Record provider retention and parameter-conflict semantics explicitly. Stripe is a reference example, not a selected integration: [idempotent requests](https://docs.stripe.com/api/idempotent_requests) and [duplicate/unordered webhooks](https://docs.stripe.com/webhooks). Confirm the selected provider’s current behavior during R05.

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
