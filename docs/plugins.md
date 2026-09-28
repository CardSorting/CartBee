# Internal events and CartBee-operated plugins

Audience: CartBee engineers. This document describes private runtime integration primitives. Customers are not authorized to upload arbitrary TypeScript for CartBee to execute. Public integrations use approved API/event/webhook contracts; an outbound webhook product or managed plugin runtime needs a separate decision. The existing events read API and plugin-inspection operator DTOs do not grant runtime installation access.


## Versioned envelope

```ts
{
  id: string,
  type: 'order.confirmed',
  schemaVersion: 1,
  occurredAt: string, // ISO 8601 UTC
  storeId: string,
  context: {
    actor: { type: 'anonymous' | 'operator' | 'service' | 'plugin', id: string },
    requestId: string
  },
  entity: { type: 'order', id: string },
  payload: { orderId: string }
}
```

`EventPayloads` in `@cartbee/domain` defines the discriminated contracts; plugin
consumers import `DomainEvent` from `@cartbee/plugin-sdk`.

### Domain Events

- **Catalog & Inventory**: `product.created`, `inventory.changed`, `inventory.reserved`, `inventory.committed`, `inventory.released`
- **Cart & Checkout**: `cart.created`, `cart.updated`, `checkout.created`, `checkout.started`, `checkout.completed`
- **Orders**: `order.created`, `order.confirmed`, `order.cancelled`, `order.completed`
- **Payments**: `payment.pending`, `payment.authorized`, `payment.captured`, `payment.failed`, `payment.refunded`
- **Refunds**: `refund.created`, `refund.completed`, `refund.failed`
- **Fulfillment**: `fulfillment.requested`, `fulfillment.completed`, `fulfillment.cancelled`

Events are durable PostgreSQL records, available through the privileged events
API independently of the local queue. Outbox dispatch uses installed subscriptions
at delivery time.

---

## Plugin Contract

Plugins register background event listeners, named queues, payment providers, and fulfillment integrations:

```ts
import { definePlugin } from '@cartbee/plugin-sdk'

export const receipts = definePlugin({
  name: 'receipts',
  setup(ctx) {
    // 1. Named background jobs
    ctx.jobs.register('send', async (data, job) => {
      // Call your external email service using job.idempotencyKey and job.signal
    })

    // 2. React to domain events
    ctx.events.on('order.confirmed', async (event, job) => {
      await ctx.jobs.enqueue('send', {
        orderId: event.payload.orderId
      }, { idempotencyKey: event.id })
    })

    // 3. Optional: Register custom payment providers
    // ctx.payments.registerProvider('custom-gateway', myProviderInstance)

    // 4. Optional: Handle fulfillments
    // ctx.events.on('fulfillment.requested', async (event, job) => {
    //   const { fulfillment, claimed } = await ctx.fulfillments.begin(event.payload.fulfillmentId, job.idempotencyKey)
    //   if (claimed) {
    //     // Call external shipping carrier...
    //     await ctx.fulfillments.resolve(fulfillment.id, { outcome: 'SUCCESS', providerReference: 'TRK-123' }, job.idempotencyKey)
    //   }
    // })
  }
})
```

### Installation with Least-Privilege Grants

The host installs plugins with explicit grants:

```ts
const worker = await createWorkerRuntime({
  workspaceRoot: '/persistent/cartbee-queue',
  outbox: repository,
  providers: engine.providers,
  recovery: engine.recovery,
  fulfillments: engine.fulfillments,
  plugins: [{
    plugin: receipts,
    storeId: 'default',
    grants: {
      events: ['order.confirmed'],
      jobs: ['send'],
      payments: [],
      fulfillments: ['read', 'write']
    }
  }]
})
```

`setup` is synchronous registration. Attempts to listen to ungranted events or enqueue ungranted jobs fail immediately at startup with 403 Forbidden.

---

## Delivery and Recovery

1. Outbox events are stored atomically in PostgreSQL alongside domain mutations.
2. The relay polls committed outbox events, enqueues matching store-scoped subscriber jobs in BroccoliQueue, and marks events dispatched.
3. If the worker process restarts mid-flight, unacknowledged jobs and waiting queues resume automatically from BroccoliDB persistence.
4. Terminal job failure is bounded (default 3 attempts with exponential backoff).