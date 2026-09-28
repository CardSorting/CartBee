# CartBee

**Bring your frontend. CartBee handles the commerce.**

CartBee is an open-source headless commerce engine with an HTTP API, a TypeScript SDK, and an optional operator dashboard. Connect an existing website or app to manage products, carts, checkout, payments, inventory, orders, refunds, and fulfillment.

Your storefront owns the customer experience. The SDK uses standard `fetch` and requires no CartBee components, routes, or frontend framework.

## What’s included

- **Catalog:** products, variants, SKUs, prices, and product archiving.
- **Cart and checkout:** shopper-scoped cart credentials, frozen checkout quotes, and idempotent mutations.
- **Order and inventory lifecycle:** stock reservations, expiration, payment confirmation, cancellation, and fulfillment tracking.
- **Payment integration:** pluggable providers, verified callbacks, capture, refunds, and reconciliation of uncertain outcomes. A local test provider is included.
- **Background work:** PostgreSQL transactional outbox and persistent jobs through BroccoliQueue and BroccoliDB.
- **Operator dashboard:** catalog, inventory, orders, refunds, fulfillment, operational attention items, content, plugins, and store settings.
- **Structured content:** draft, published, and archived entries that storefronts can consume through the API.

CartBee is under active development. The bundled payment provider simulates money movement; accepting real payments requires a payment-provider integration.

## Quick start

### Requirements

- Node.js **22.12 or later** and npm.
- PostgreSQL **14 or later**, or a server-side Supabase PostgreSQL connection.
- Writable persistent disk for the embedded queue.

### Install and configure

```sh
git clone https://github.com/CardSorting/CartBee.git
cd CartBee
npm ci
npm run build
cp .env.example .env
```

`npm run build` compiles the shared packages and bundled storage dependencies. Application builds are separate.

Edit `.env` before starting the server:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Server-side PostgreSQL connection string. Create the database before migrating. |
| `CARTBEE_STORE_ID` / `CARTBEE_STORE_NAME` | Store provisioned by the migration command. |
| `CARTBEE_CURRENCY` | Store currency, fixed at initial provisioning; defaults to `USD`. |
| `CARTBEE_PUBLIC_KEY` | Public storefront key; the example uses `pk_local_development`. |
| `CARTBEE_OPERATOR_KEY` | Random operator secret of at least 32 characters. |
| `CART_TOKEN_SECRET` | Separate random secret of at least 32 characters for cart credentials. |
| `CARTBEE_ALLOWED_ORIGINS` | Comma-separated browser origins allowed to call the API. |
| `CARTBEE_STATE_DIR` | Persistent queue directory; the example resolves to `.state/queue` in the repository. |
| `HOST` / `PORT` | API bind address and port; defaults in the example are `127.0.0.1:3000`. |

Generate each secret independently:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

To use both the admin and reference storefront locally, set:

```dotenv
CARTBEE_ALLOWED_ORIGINS=http://127.0.0.1:3001,http://127.0.0.1:4173
```

Origins must match the URL you open, including the hostname and port.

### Start the API

Create an empty database matching `DATABASE_URL`, then run:

```sh
npm run db:migrate
npm run dev
```

The migration command creates the schema and provisions the configured store. The API is available at **http://127.0.0.1:3000/v1**.

### Open the admin

In another terminal:

```sh
npm run admin
```

Open **http://127.0.0.1:3001**, configure the API endpoint as `http://127.0.0.1:3000/v1`, and enter your `CARTBEE_OPERATOR_KEY`. Create a product with a variant, price, and initial inventory to begin.

The admin is a separate SDK client. Keep operator credentials restricted to trusted operators; customer-facing storefronts use the public key.

### Try a storefront and test payment

For simulated payments, set these values in `.env` and restart the API:

```dotenv
CARTBEE_TEST_PAYMENT=true
CARTBEE_TEST_CALLBACK_SECRET=replace-with-a-separate-random-secret-at-least-32-characters
```

Generate the callback secret using the command above. Enable this provider only for local development and testing.

```sh
npm run build --workspace=@cartbee/reference-storefront
npm run start --workspace=@cartbee/reference-storefront
```

Open **http://127.0.0.1:4173**. This plain HTML client uses the SDK to browse your catalog, create a cart, check out, and run a test payment.

## Connect your application

The packages are currently local npm workspaces. The example below runs in a workspace that depends on `@cartbee/sdk`; it does not assume a published npm release.

With an active, in-stock product whose slug is `shirt` and the test provider enabled:

```ts
import { createCartBee } from '@cartbee/sdk'

const cartbee = createCartBee({
  endpoint: 'http://127.0.0.1:3000/v1',
  key: 'pk_local_development',
})

const product = await cartbee.products.get('shirt')
const cart = await cartbee.carts.create()
await cartbee.carts.add(cart.id, {
  variantId: product.variants[0].id,
  quantity: 1,
})

const checkout = await cartbee.checkout.create(cart.id)
const placedOrder = await cartbee.checkout.complete(checkout.id)
// Completing checkout creates an open order and reserves inventory.

const paymentAttemptKey = crypto.randomUUID()
await cartbee.checkout.pay(
  checkout.id,
  { provider: 'test' },
  { idempotencyKey: paymentAttemptKey },
)

const order = await cartbee.orders.get(placedOrder.id)
console.log(order.status, order.paymentStatus) // confirmed, captured
```

Reuse the same idempotency key when retrying the same mutation. Real payment providers may require customer action or reconciliation before an order becomes confirmed.

The SDK remembers cart credentials in its instance. Persist `cart.accessToken` in your application’s session if the flow spans reloads or requests, then supply it as `cartToken` to a new client or request. Use a separate SDK instance per shopper session on shared servers. Keep cart credentials out of URLs and logs.

Prices use integer minor units: `{ amount: 2500, currency: 'USD' }` means $25.00. Each store has one currency.

An optional `CHECKOUT_BASE_URL` points checkout URLs at a checkout page you own. CartBee does not host the customer checkout UI.

See the [integration guide](docs/add-cartbee-to-existing-website.md) and [HTTP API and SDK reference](docs/api.md) for more examples.

## Architecture

The supplied server hosts the API and background worker in one long-lived Node.js process. PostgreSQL stores commerce data and the transactional outbox; BroccoliQueue uses BroccoliDB on local persistent disk for job delivery.

| Location | Responsibility |
| --- | --- |
| `apps/server` | Next.js host, authentication configuration, and runtime composition. |
| `apps/admin` | Operator dashboard built with Next.js and the public SDK. |
| `apps/reference-storefront` | Plain HTML storefront example using the SDK. |
| `packages/domain` | Shared types, domain contracts, and repository interfaces. |
| `packages/core` | Commerce operations and lifecycle transitions. |
| `packages/database` | PostgreSQL persistence, migrations, and outbox. |
| `packages/api` | HTTP routing and Node.js adapters. |
| `packages/sdk` | Fetch-based TypeScript client. |
| `packages/plugin-sdk` | Plugin contracts for events, jobs, payments, and fulfillment. |
| `packages/payment-test` | Simulated payment provider for development. |
| `packages/queue` | Outbox delivery, plugin runtime, and recovery work. |
| `BroccoliDB` / `BROCCOLIQUEUE` | Bundled persistent storage and queue projects. |

Payment, order, and fulfillment states are tracked independently. Provider outcomes distinguish success, known failure, and uncertainty so recovery can reconcile an operation before retrying money movement.

## Development and verification

```sh
npm test                 # Build packages and run unit/integration tests
npm run check            # Tests, all application builds, and production host smoke test
npm run test:browser     # Reference storefront and admin browser smoke tests
```

Integration tests start isolated temporary PostgreSQL instances and require `initdb` and `pg_ctl` on `PATH`. Browser tests additionally require Google Chrome, or a Chromium executable specified through `CHROME_PATH`. Run `npm run check` before the browser tests to prepare application builds.

## Deployment

Build and start the supplied server host:

```sh
npm run build
npm run build --workspace=@cartbee/server
npm run start --workspace=@cartbee/server
```

To build and serve the optional admin separately:

```sh
npm run build --workspace=@cartbee/admin
npm run start --workspace=@cartbee/admin
```

The server requires a long-lived Node process and persistent queue disk. Use the supplied start script: it manages the API and worker lifecycle. Run only one process per queue workspace; the embedded queue does not provide cross-process ownership locking.

Back up both PostgreSQL and the queue directory. Configure TLS, request limits, credential management, and allowed browser origins for your deployment. The included host uses static API keys; production user login and credential rotation are application responsibilities.

The current scope excludes subscriptions, marketplace semantics, advanced tax and shipping-rate engines, and a visual storefront builder. Real payment and delivery services connect through provider and plugin interfaces.

## Documentation

- [Connect an existing website](docs/add-cartbee-to-existing-website.md)
- [HTTP API and TypeScript SDK](docs/api.md)
- [Architecture and commerce lifecycle](docs/architecture.md)
- [Operator dashboard and workflows](docs/operator-surface.md)
- [Plugins and events](docs/plugins.md)
- [Operations, backups, and deployment](docs/operations.md) — includes historical initial-engine limitations; see the lifecycle and operator guides for later capabilities.

## License

CartBee is [MIT licensed](LICENSE). Bundled [BroccoliDB](BroccoliDB/LICENSE) is Apache-2.0 and [BroccoliQueue](BROCCOLIQUEUE/LICENSE) is MIT; their license files and notices are preserved.
