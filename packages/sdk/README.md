# @cartbee/sdk

Keep your application. Add commerce.

A portable TypeScript client for CartBee's managed commerce HTTP API. Use your own framework, rendering, routing and application deployment. CartBee operates the commerce infrastructure.

This package is a release candidate and is not yet enabled for registry publication. Use an approved development artifact until release availability is announced.

```ts
import { createCartBee } from '@cartbee/sdk'

const cartbee = createCartBee({
  endpoint: 'https://cartbee-endpoint.example/v1', // Issued store/environment endpoint
  key: 'your-public-storefront-key',
})

const products = await cartbee.products.list()
const cart = await cartbee.carts.create()
```

The endpoint above is a placeholder. The SDK uses standard `fetch`, has no package dependencies, and includes its public TypeScript declarations. Keep operator keys out of customer-facing code. Persist cart access tokens in the application's shopper session, never URLs/logs. Use the same idempotency key when retrying the same logical mutation. Use separate clients for separate shopper sessions on shared servers.

Development and production use their respective issued credentials and endpoints; a key prefix alone does not establish isolation. Only use providers configured for that environment.

The HTTP API remains available to custom clients and other languages. No CartBee frontend components, Next.js or React are required.

This SDK retains its package-specific MIT license. That license does not apply to CartBee's private engine or managed infrastructure.
