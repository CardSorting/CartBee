# Add commerce to the application you already built

Audience: application developers

Keep your frontend, framework, routes, rendering, design system and application deployment. Use `@cartbee/sdk` or the HTTP API to add commerce. CartBee operates the commerce service; a developer integration does not include engine installation, database migrations or queue workers.

## Availability and prerequisites

Managed onboarding and public SDK publication remain release-gated. This guide describes the integration contract implemented by the current SDK; it does not announce an available endpoint or npm release. During internal validation, use an approved SDK artifact against a CartBee-operated test environment.

For an enabled environment, obtain its API endpoint ending in `/v1`, a storefront key scoped to the intended store/environment, an active product with stock, and its allowed browser origins. CartBee's operator setup configures providers and environment access. Do not put operator credentials in a customer frontend.

The release integration will use `@cartbee/sdk` as the application dependency. No engine packages, Next.js, React or CartBee UI components are required. The SDK uses `fetch` and includes its own public declarations without private package dependencies. Custom HTTP clients remain supported.

## Connect and build your cart

```ts
import { createCartBee } from '@cartbee/sdk'

const cartbee = createCartBee({
  endpoint: 'https://cartbee-endpoint.example/v1', // Replace with issued endpoint
  key: 'your-public-storefront-key',
})

const product = await cartbee.products.get('ceramic-mug')
if (!product.variants[0]) throw new Error('No purchasable variant')

const createCartKey = crypto.randomUUID()
const cart = await cartbee.carts.create({ idempotencyKey: createCartKey })
await cartbee.carts.add(cart.id, {
  variantId: product.variants[0].id,
  quantity: 1,
})

const checkout = await cartbee.checkout.create(cart.id)
const order = await cartbee.checkout.complete(checkout.id)
```

Completing checkout creates an open order and reserves inventory. It does not prove payment success. Your application decides how to display checkout, collect any provider-required action, and present order status. CartBee never requires the customer experience to be rebuilt around its routes.

Prices are integer minor units: `{ amount: 3500, currency: 'USD' }` is $35.00. Each store has one currency. Starting checkout locks that cart and freezes its quote; handle the API's state/conflict errors instead of assuming the cart remains editable.

## Payment and order status

In an explicitly provisioned **test environment** with the deterministic provider enabled:

```ts
const paymentAttemptKey = crypto.randomUUID()
// Persist this key for this logical payment attempt before sending it.
const payment = await cartbee.checkout.pay(
  checkout.id,
  { provider: 'test' },
  { idempotencyKey: paymentAttemptKey },
)

const currentOrder = await cartbee.orders.get(order.id)
console.log(currentOrder.status, payment.state)
```

Production uses the provider configured by CartBee for that production environment. No particular live gateway is selected by this guide. Provider results may need customer action or reconciliation. A network error does not prove a payment failed: preserve the checkout, order, and attempt key, and retrieve their state before deciding what to show. Do not start a fresh payment attempt merely because the response was lost.

The test provider supports deterministic rejection and timeout scenarios for certification. Customers select a configured test flow; they do not install internal provider packages or operate recovery workers. Test and production credentials, commerce state and provider identities must remain separate. The managed isolation gate must pass before live use; naming conventions alone do not enforce it.

## Sessions and retries

The SDK remembers tokens only in its client instance. Save `cart.id` and `cart.accessToken` in your application's shopper session when a flow crosses reloads or requests. Restore the client with the cart credential:

```ts
const resumed = createCartBee({
  endpoint: 'https://cartbee-endpoint.example/v1',
  key: 'your-public-storefront-key',
  cartToken: savedCartAccessToken, // Value retrieved from your shopper session
})
const currentCart = await resumed.carts.get(savedCartId)
```

Choose session storage appropriate to your application. Never put cart credentials in URLs or logs, and never reuse a client instance across shoppers on a shared server. Keep the same idempotency key for retries of the same mutation; use a fresh key for a genuinely new action. Persist workflow identifiers instead of rerunning cart creation and checkout on every button click. Disable duplicate submission while an action is pending and show actionable empty/out-of-stock/conflict states.

## Errors and support context

```ts
import { CartBeeError } from '@cartbee/sdk'

try {
  await resumed.carts.get(savedCartId)
} catch (error) {
  if (error instanceof CartBeeError) {
    console.log(error.code, error.status, error.requestId)
  }
  throw error
}
```

Use the structured code for application behavior and retain the request ID for authorized support correlation. Do not log request headers, keys, cart tokens or customer-sensitive payloads. See [HTTP contracts](api.md) for methods and authority rules.

Your application stays replaceable: the SDK is a thin client, HTTP contracts remain available, and your UI/hosting belong to you. Data export/portability and compatibility are explicit managed-release requirements, not a promise that an unimplemented export endpoint exists today.
