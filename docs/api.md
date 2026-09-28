# CartBee HTTP API and SDK

Audience: developers and authorized operators. These are external contracts for the managed service, not APIs for installing or embedding the engine. Public release/onboarding remain gated. Use the endpoint and credentials issued for the intended store/environment; no live endpoint is announced here.

The SDK is optional convenience over HTTP. Your frontend, framework and application deployment remain yours. Operator grants control privileged methods, including those used by CartBee Admin. Public types describe observable DTOs; internal package exports are not part of the customer contract.


The API base URL is `/v1`. The SDK `endpoint` must include it. JSON request and
response bodies are the same public DTOs exported by `@cartbee/sdk`.

## Headers

- `Authorization: Bearer <key>`: required except CORS preflight and provider callbacks.
- `Content-Type: application/json`: required when sending a JSON body.
- `Idempotency-Key: <key>`: required for mutations; 1–128 characters.
- `X-Cart-Token: <accessToken>`: required for shopper cart/checkout/order/payment access.

Use random UUIDs for idempotency keys. Keep a mutation's key stable when retrying
the *same* logical action; use a fresh key for a new action. Cart-creation keys
are sensitive because they allow retrying creation and recovering the capability.
Do not use cart IDs, emails, counters, or other guessable creation keys.

Request bodies are limited to 64 KiB. JSON metadata is limited to 16,384 characters and ten nested levels.

## Endpoints

| Method / path | Body | Authority | SDK |
|---|---|---|---|
| GET `/products?limit=50&cursor=...&status=...&search=...` | — | `products:read` | `products.list(options?)` |
| GET `/products/:idOrSlug` | — | `products:read` | `products.get(idOrSlug)` |
| POST `/products` | CreateProduct | `products:write` | `products.create(input, options?)` |
| PUT `/products/:id` | UpdateProduct | `products:write` | `products.update(id, input, options?)` / `admin.products.update` |
| POST `/products/:id/archive` | `{}` | `products:write` | `products.archive(id, options?)` / `admin.products.archive` |
| POST `/products/:id/unarchive` | `{}` | `products:write` | `products.unarchive(id, options?)` / `admin.products.unarchive` |
| GET `/inventory/:variantId` | — | `inventory:read` | `inventory.get(variantId)` |
| PUT `/inventory/:variantId` | `{quantity}` | `inventory:write` | `inventory.set(variantId, quantity, options?)` |
| POST `/inventory/:variantId/adjust` | `{delta?, quantity?, reason?}` | `inventory:write` | `inventory.adjust(variantId, input, options?)` / `admin.inventory.adjust` |
| GET `/inventory/reservations` | — | `inventory:read` | `admin.inventory.reservations(options?)` |
| POST `/carts` | `{}` | `carts:create` | `carts.create(options?)` |
| GET `/carts/:id` | — | Cart capability or `carts:manage` | `carts.get(id, options?)` |
| POST `/carts/:id/items` | `{variantId, quantity?: 1}` | Cart capability or `carts:manage` | `carts.add(id, input, options?)` |
| DELETE `/carts/:id/items/:variantId` | — | Cart capability or `carts:manage` | `carts.remove(id, variantId, options?)` |
| POST `/checkout` | `{cartId}` | Cart capability or `carts:manage` | `checkout.create(cartId, options?)` |
| GET `/checkout/:id` | — | Cart capability or `carts:manage` | `checkout.get(id, options?)` |
| POST `/checkout/:id/complete` | `{}` | Cart capability or `carts:manage` | `checkout.complete(id, options?)` |
| POST `/checkout/:id/pay` | `{provider, metadata?}` | Cart capability or `carts:manage` | `checkout.pay(id, input, options?)` |
| GET `/orders?limit=50&cursor=...&status=...` | — | `orders:read` | `orders.list(options?)` / `admin.orders.list` |
| GET `/orders/:id` | — | Cart capability, `carts:manage` or `orders:read` | `orders.get(id, options?)` |
| POST `/orders/:id/cancel` | `{}` | `orders:cancel` | `orders.cancel(id, options?)` |
| GET `/payments/:id` | — | Cart capability or `payments:read` | `payments.get(id, options?)` |
| POST `/payments/:id/capture` | `{}` | `payments:write` | `payments.capture(id, options?)` |
| POST `/payments/:id/reconcile` | `{}` | `payments:write` | `payments.reconcile(id, options?)` |
| POST `/refunds` | `{paymentId, amount, reason?, metadata?}` | `refunds:write` | `refunds.create(input, options?)` |
| GET `/refunds/:id` | — | `refunds:read` | `refunds.get(id, options?)` |
| POST `/refunds/:id/reconcile` | `{}` | `refunds:write` | `refunds.reconcile(id, options?)` |
| GET `/fulfillments/:id` | — | Cart capability or `fulfillments:read` | `fulfillments.get(id, options?)` |
| POST `/orders/:id/fulfillments` | `{}` | `fulfillments:write` | `fulfillments.request(orderId, options?)` |
| POST `/fulfillments/:id/begin` | `{}` | `fulfillments:write` | `fulfillments.begin(id, options?)` |
| POST `/fulfillments/:id/resolve` | `{outcome, providerReference?, metadata?}` | `fulfillments:write` | `fulfillments.resolve(id, input, options?)` |
| POST `/fulfillments/:id/cancel` | `{}` | `fulfillments:write` | `fulfillments.cancel(id, options?)` |
| GET `/operations` | — | `operations:read` | `admin.operations.list(options?)` |
| GET `/plugins` | — | `plugins:read` | `admin.plugins.list(options?)` |
| GET `/settings` | — | `settings:read` | `admin.settings.get(options?)` |
| PUT `/settings` | `{name?, reservationMs?, metadata?}` | `settings:write` | `admin.settings.update(input, options?)` |
| GET `/content?type=...&status=...` | — | `content:read` (storefront filtered to published) | `content.list(options?)` |
| GET `/content/:id` | — | `content:read` (storefront filtered to published) | `content.get(id, options?)` |
| GET `/content/by-slug/:type/:slug` | — | `content:read` (storefront filtered to published) | `content.getBySlug(type, slug, options?)` |
| POST `/content` | `{type, slug, status?, data?, metadata?}` | `content:write` | `content.create(input, options?)` |
| PUT `/content/:id` | `{slug?, status?, data?, metadata?}` | `content:write` | `content.update(id, input, options?)` |
| POST `/content/:id/publish` | `{}` | `content:write` | `content.publish(id, options?)` |
| POST `/content/:id/archive` | `{}` | `content:write` | `content.archive(id, options?)` |
| POST `/providers/:storeId/:provider/callback` | Raw provider payload | Verified by Provider HMAC/Signature | CartBee-operated provider integration |
| GET `/events?limit=50&cursor=...` | — | `events:read` | `events.list(options?)` |

---

## DTO Models

### Payment
```json
{
  "id": "pay_01h…",
  "storeId": "default",
  "orderId": "ord_01h…",
  "provider": "test",
  "providerReference": "test:pay_01h…",
  "amount": 2500,
  "currency": "USD",
  "state": "captured",
  "operation": "create",
  "outcome": "SUCCESS",
  "startedAt": "2026-09-28T15:00:00.000Z",
  "createdAt": "2026-09-28T15:00:00.000Z",
  "updatedAt": "2026-09-28T15:00:00.000Z"
}
```

### Refund
```json
{
  "id": "ref_01h…",
  "storeId": "default",
  "paymentId": "pay_01h…",
  "orderId": "ord_01h…",
  "amount": 1000,
  "currency": "USD",
  "reason": "Customer return",
  "providerReference": "test-refund:ref_01h…",
  "state": "completed",
  "outcome": "SUCCESS",
  "createdAt": "2026-09-28T15:05:00.000Z",
  "updatedAt": "2026-09-28T15:05:00.000Z"
}
```

### Fulfillment
```json
{
  "id": "ful_01h…",
  "storeId": "default",
  "orderId": "ord_01h…",
  "state": "fulfilled",
  "outcome": "SUCCESS",
  "providerReference": "TRACK-12345",
  "createdAt": "2026-09-28T15:01:00.000Z",
  "updatedAt": "2026-09-28T15:10:00.000Z"
}
```

---

## Errors

```json
{
  "error": {
    "code": "out_of_stock",
    "message": "Not enough inventory",
    "requestId": "opaque-request-id"
  }
}
```

- `400 invalid_input`: invalid JSON, quantity, currency, pagination, or key.
- `401 unauthorized`: missing/invalid API key or invalid provider callback signature.
- `403 forbidden`: missing capability grant or untrusted origin.
- `404 not_found`: missing resource, cross-tenant access attempt, or missing cart capability.
- `409 conflict`: locked state, duplicate callback with differing content, illegal state transition, or out of stock.
- `409 out_of_stock`: inventory balance insufficient.
- `500 internal_error`: unhandled exception.

## Environment and integration boundary

Use distinct test/production credentials and state. The current store-scoped API does not itself constitute a completed managed account/environment control plane; cross-environment enforcement is a release gate. Provider callbacks are inbound to CartBee and authenticated by the configured integration. The events read API is not a promise of outbound webhooks or customer plugin execution. New external integration surfaces require approved, versioned contracts.

SDK errors expose `code`, `status`, and `requestId` for customer behavior and support correlation. Request correlation and privacy-aware managed logging remain release requirements. The service, not the developer application, owns reconciliation workers and durable recovery.
