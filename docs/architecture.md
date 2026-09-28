# CartBee internal architecture

Audience: CartBee engineering. The [commercial product decision](product-decision.md) governs distribution: SDK/HTTP contracts are developer-facing, while the engine, persistence, Broccoli integration, providers and recovery runtime are CartBee-operated internals. Existing architecture remains valid. The Admin is an SDK/operator-API client.


## Core Invariant

> *"I already built the experience. I just need commerce."*

CartBee is a headless commerce substrate, not an all-in-one storefront framework, page builder, or theme engine.
This milestone completes the vertical commerce lifecycle:

**Product → Cart → Checkout → Payment → Order lifecycle → Inventory lifecycle → Fulfillment boundary → Refund boundary → Events → Recoverable background work.**

---

## Actual Packages

| Package | Responsibility | Dependencies |
|---|---|---|
| `@cartbee/domain` | Types, pure domain models, authority/event contracts, repository ports | None |
| `@cartbee/core` | Capability orchestration, payment registry, lifecycle state machines | Domain |
| `@cartbee/database` | PostgreSQL transactions, schema migrations, DTO mapping, outbox | Domain, pg |
| `@cartbee/plugin-sdk` | TypeScript plugin interface for events, jobs, providers, fulfillments | Domain types |
| `@cartbee/payment-test` | Deterministic local payment provider for development and testing | Domain, Plugin SDK |
| `@cartbee/queue` | Plugin runtime and outbox → BroccoliQueue background relay | Domain, BroccoliQueue, BroccoliDB |
| `@cartbee/api` | Fetch-compatible Request/Response HTTP routing | Core, Domain |
| `@cartbee/api/node` | Node.js HTTP/crypto/auth adapters | Node built-ins |
| `@cartbee/sdk` | Fetch-only client and self-contained public DTO exports | No package dependencies; approved DTO snapshot generated internally |
| `apps/server` | Long-lived Next.js host and composition root | Server packages |
| `apps/reference-storefront` | Plain HTML demonstration client | SDK only |

---

## Payment Provider Contract

CartBee owns payment records, money states, and lifecycle transitions. External payment providers execute money operations.
Core contains zero Stripe-specific or gateway-specific assumptions.

Providers implement `PaymentProvider`:

```ts
interface PaymentProvider {
  createPayment(input: ProviderOperation): Promise<PaymentResult>
  capture?(input: ProviderOperation): Promise<PaymentResult>
  refund(input: ProviderRefundOperation): Promise<RefundResult>
  getPaymentStatus?(input: ProviderOperation): Promise<PaymentResult>
  getRefundStatus?(input: ProviderRefundOperation): Promise<RefundResult>
  verifyCallback?(request: CallbackRequest): Promise<ProviderCallback>
}
```

Providers are registered per-store through plugins:
```ts
ctx.payments.registerProvider("provider-name", provider)
```

### Outcome Classification
Providers must explicitly classify every result:
- `SUCCESS`: Definitive successful movement of funds or authorization.
- `KNOWN_FAILURE`: Definitive failure (e.g. card declined, insufficient funds).
- `UNKNOWN`: Uncertain outcome (timeout, network error, 5xx). CartBee treats `UNKNOWN` as uncertain, never as failure, preventing unsafe automatic retries that could cause duplicate charges.

---

## Payment State Machine

```
               [start / createPayment]
                         │
        ┌────────────────┼────────────────┐
        ▼                ▼                ▼
     pending     requires_action     authorized
        │                │                │
        │                │                ▼
        │                └───────────► captured
        ▼                                 │
     failed                               ▼
                                  partially_refunded
                                          │
                                          ▼
                                       refunded
```

Legal payment states:
- `pending`: Payment record created, operation pending execution.
- `requires_action`: Customer interaction required (e.g. 3D Secure redirect).
- `authorized`: Funds held by provider; capture pending.
- `captured`: Money successfully collected. Confirms the order.
- `failed`: Definitive provider rejection. Cancels the order and releases inventory.
- `cancelled`: Payment cancelled prior to provider execution.
- `partially_refunded`: Part of captured funds returned via refunds.
- `refunded`: Cumulative refunds equal captured amount.

---

## Order State Machine

Order state is strictly separated from payment state.

```
       checkout.complete()
               │
               ▼
             open ──────────────► cancelled
               │                        ▲
      [payment captured]                │
               │                        │ (only after 100% refund)
               ▼                        │
           confirmed ───────────────────┘
               │
     [fulfillment resolved]
               │
               ▼
           completed
```

- `open`: Checkout completed; inventory reserved; awaiting payment.
- `confirmed`: Payment captured; inventory committed; fulfillment requested.
- `completed`: Fulfillment successfully resolved.
- `cancelled`: Order terminated. Open orders cancel on payment failure or manual cancellation. Confirmed orders can ONLY be cancelled after captured funds are 100% refunded and fulfillment is not processing/fulfilled. Completed orders cannot be cancelled.

---

## Inventory Lifecycle

Inventory is managed through explicit reservations with bounded expiration:

1. **Reservation**: When checkout is completed, stock is deducted and an explicit `Reservation` record is created in state `reserved` with `expiresAt = now + reservationMs` (default 15 minutes).
2. **Commit**: When payment is captured before expiration, `reservation.state = 'committed'` and `inventory.committed` is emitted.
3. **Release**:
   - If payment fails or order is cancelled, `reservation.state = 'released'`, stock is restored, and `inventory.released` is emitted.
   - If reservation expires before payment, the background recovery task detects expiration, cancels the order, and restores available stock.
4. **Late Capture Protection**: If payment captures after an order is cancelled or expired, CartBee prevents inventory corruption: it leaves inventory intact and automatically generates a refund record for the customer.

---

## Refund Domain Boundary

Refunds are first-class persistent records, not status flags on payments:

Persisted fields:
- `id`: Unique refund identifier.
- `storeId`: Tenant isolation.
- `paymentId` & `orderId`: References to parent payment and order.
- `amount` & `currency`: Integer minor units matching payment.
- `reason` & `metadata`: Audit trail.
- `providerReference`: External provider reference.
- `state`: `pending`, `completed`, `failed`.
- `createdAt` & `updatedAt`: Timestamps.

Rules:
- Cumulative completed and pending refunds cannot exceed the captured payment amount.
- Concurrent racing refunds are serialized by store lock: if two refunds race and their sum exceeds available balance, exactly one succeeds and the other is rejected with 409 Conflict.
- Failed refunds free up allocated balance for retry.

---

## Fulfillment Domain Boundary

Fulfillment records manage delivery state without building an internal carrier:

- `pending`: Created automatically upon order confirmation, or requested manually.
- `processing`: Claimed by a fulfillment plugin or operator via `fulfillments.begin()`.
- `fulfilled`: Resolved successfully via `fulfillments.resolve({ outcome: 'SUCCESS' })`. Transitions the parent order to `completed`.
- `cancelled`: Cancelled prior to delivery.

---

## Provider Callbacks and Webhooks

Generic webhook endpoint: `POST /v1/providers/:storeId/:provider/callback`

- **Authentication**: Verified by the provider's `verifyCallback` method (e.g. HMAC signature).
- **Idempotency**: Event IDs are stored in `cartbee.provider_callbacks`. Duplicate event IDs with identical content return `{ received: true }` without re-processing.
- **Payload tampering**: Reused event IDs with differing payloads are rejected with 409 Conflict.
- **Tenant Isolation**: Store A callback URLs cannot access or mutate Store B payments.

---

## Failure Semantics & Reconciliation

When an external operation times out or throws:
1. Outcome is classified as `UNKNOWN`.
2. Operation is marked with `nextReconcileAt` using exponential backoff (up to 5 attempts).
3. The queue worker periodically polls due recovery tasks and calls `provider.getPaymentStatus(operationKey)`.
4. If the provider reports the charge succeeded, the payment transitions to `captured`, commits inventory, and confirms the order.
5. If the provider reports failure, it transitions to `failed`, cancels the order, and releases inventory.
6. Operators can trigger manual reconciliation via `POST /v1/payments/:id/reconcile`.

---

## Security and Tenant Isolation

- **Store Isolation**: Every database table includes `store_id`. PostgreSQL queries enforce store boundaries. Composite foreign keys prevent cross-store references.
- **Cart Capabilities**: Cart creation issues a high-entropy secret. Cart, checkout, and shopper order/payment reads require `X-Cart-Token` matching the SHA-256 hash. Guessed entity IDs return 404.
- **Operator Grants**: Public storefront keys can only read products and create carts. Administrative operations (`payments:write`, `refunds:write`, `orders:cancel`, `fulfillments:write`) require operator bearer tokens with explicit grants.
- **Plugin Constraints**: Plugins only receive access to granted events, named background jobs, and registered providers.