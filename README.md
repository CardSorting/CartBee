# CartBee

**Keep your application. Add commerce.**

CartBee is commercial, managed commerce infrastructure for the application you already built. Integrate through a portable TypeScript SDK or the HTTP API. You keep your frontend, framework, routing, rendering, design system, and application deployment. CartBee operates the commerce infrastructure.

> “I already built the experience. I just need commerce.”

```mermaid
flowchart TD
  App[Your application] --> SDK["@cartbee/sdk"]
  App --> API[CartBee HTTP API]
  SDK --> API
  API --> Engine[Managed CartBee engine]
```

## Add commerce to your application

The intended integration is to install `@cartbee/sdk`, connect using the endpoint and credentials for your CartBee store/environment, and call commerce operations from your existing application.

**Availability:** this repository contains the working implementation and SDK release candidate. Public SDK publication, managed onboarding, and production availability are still release-gated work. The example uses a placeholder endpoint; it does not announce a live service or published npm version. Internal development uses an approved SDK artifact or the local workspace.

```ts
import { createCartBee } from '@cartbee/sdk'

const cartbee = createCartBee({
  endpoint: 'https://cartbee-endpoint.example/v1', // Your issued environment endpoint
  key: 'your-public-storefront-key',
})

const products = await cartbee.products.list()
const product = products.items[0]
if (!product?.variants[0]) throw new Error('No purchasable product')

const cart = await cartbee.carts.create()
await cartbee.carts.add(cart.id, {
  variantId: product.variants[0].id,
  quantity: 1,
})

const checkout = await cartbee.checkout.create(cart.id)
const order = await cartbee.checkout.complete(checkout.id)
// The order is open and inventory is reserved. Payment is a separate step.
```

Connect a provider configured for your environment to complete payment. Your application handles the customer experience, including any required payment action. See the [integration guide](docs/add-cartbee-to-existing-website.md) for the lifecycle, session credentials, and retries.

The SDK uses standard `fetch`, has no package dependencies, and ships its public type declarations without engine packages. HTTP remains the interoperability boundary for mobile apps, servers, agents, custom clients, and future language SDKs. Next.js and React are not integration requirements.

## Commerce capabilities

- Catalog, variants, prices, carts, and checkout.
- Inventory reservations, order lifecycle, payments, refunds, and fulfillment.
- Reconciliation, durable background execution, and operational recovery managed by CartBee.
- Vendor administration through CartBee Admin, itself a client of the SDK/operator API.

Prices use integer minor units and each store has one currency. Shopper cart credentials are scoped capabilities; keep them in your application's session and out of URLs/logs. Public storefront keys belong in customer-facing code; operator credentials do not.

Development/testing and production must have separate credentials and commerce state. The deterministic test provider supports sandbox flows; it is not a real payment provider. Managed environment provisioning and enforcement are explicit release gates, not inferred from a key prefix.

## Ownership and interoperability

You own your application and its deployment. CartBee owns operating the commerce service, including persistence, migrations, workers, recovery, and managed releases. Integrating commerce does not require adopting CartBee components, themes, routes, hosting, or internal architecture.

Stable API contracts and a thin SDK preserve your ability to replace the commerce integration without rebuilding your frontend. Data portability and documented compatibility remain release requirements. Internal plugins power CartBee-operated integrations; customer integrations use approved external contracts. There is no promise to upload arbitrary server code for CartBee to execute.

## Developer documentation

- [Integrate into an existing application](docs/add-cartbee-to-existing-website.md)
- [HTTP API, authority, errors, and SDK methods](docs/api.md)
- [Vendor administration](docs/operator-surface.md)

## Private implementation repository

This repository is CartBee's private implementation workspace. Engine source, internal packages, provider adapters, deployment tooling, and recovery internals are not customer deliverables. Selected developer artifacts may be distributed separately after package-specific review. Pricing and commercial terms are not defined here.

For CartBee engineers: [product decision](docs/product-decision.md), [distribution policy](docs/distribution-policy.md), [internal development setup](docs/internal/engine-development.md), [managed operations](docs/operations.md), [architecture](docs/architecture.md), [roadmap](ROADMAP.md), [ADR stack](docs/adr/README.md), [development gates](docs/development.md), [roadmap audit](docs/roadmap-audit.md), and [release policy](docs/release-policy.md).

## Source and component notices

CartBee's private source policy is described in [LICENSE](LICENSE). The SDK retains its existing [package-specific MIT license](packages/sdk/LICENSE) while its public release is reviewed separately. BroccoliDB and BroccoliQueue retain their own licenses and notices. A component's license does not make the engine a public distribution product.
