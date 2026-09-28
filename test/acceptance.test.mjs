import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PostgresRepository } from '@cartbee/database'
import { createEngine, createPaymentRegistry } from '@cartbee/core'
import { createApi } from '@cartbee/api'
import { cartSecretFactory, createNodeServer, nodePrimitives, staticKeyAuth } from '@cartbee/api/node'
import { createWorkerRuntime } from '@cartbee/queue'
import { definePlugin } from '@cartbee/plugin-sdk'
import { createTestProvider } from '@cartbee/payment-test'
import { temporaryPostgres } from './helpers/postgres.mjs'
import { runAcceptanceCommerceFlow } from './fixtures/acceptance-client.mjs'

const operatorGrants = [
  'products:read', 'products:write', 'inventory:read', 'inventory:write',
  'carts:create', 'carts:manage', 'orders:read', 'orders:cancel', 'events:read',
  'payments:read', 'payments:write', 'refunds:read', 'refunds:write',
  'fulfillments:read', 'fulfillments:write'
]

async function waitFor(check, description, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  assert.fail(`Timed out: ${description}`)
}

test('Section 20: Complete Commerce Acceptance Test Suite', { timeout: 60_000 }, async t => {
  const postgres = await temporaryPostgres()
  const stateDir = await mkdtemp(join(tmpdir(), 'cartbee-acceptance-'))
  const testWorkspace = join(stateDir, 'test-provider')
  const queueWorkspace = join(stateDir, 'queue')
  const callbackSecret = 'test-acceptance-callback-secret-32-chars!'
  const repo = new PostgresRepository({ connectionString: postgres.connectionString })
  let server, worker
  const serverErrors = []

  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve))
    await worker?.close()
    await repo.close()
    await postgres.close()
    await rm(stateDir, { recursive: true, force: true })
  })

  await repo.migrate()
  await repo.provisionStore({ id: 'acceptance-store', name: 'Acceptance Store', currency: 'USD' })

  const providers = createPaymentRegistry()
  providers.register('acceptance-store', 'test', createTestProvider({ callbackSecret, workspaceRoot: testWorkspace }))

  const engine = createEngine({
    repository: repo,
    runtime: nodePrimitives,
    providers,
    reservationMs: 30_000,
    operationTimeoutMs: 5_000,
    reconcileDelayMs: 500
  })

  const handler = createApi({
    engine,
    digest: nodePrimitives.digest,
    requestId: nodePrimitives.id,
    authenticate: staticKeyAuth([
      {
        key: 'acceptance-storefront',
        principal: {
          storeId: 'acceptance-store',
          actor: { type: 'anonymous', id: 'acceptance-shopper' },
          grants: ['products:read', 'carts:create']
        }
      },
      {
        key: 'acceptance-operator',
        principal: {
          storeId: 'acceptance-store',
          actor: { type: 'operator', id: 'acceptance-admin' },
          grants: operatorGrants
        }
      }
    ]),
    cartSecret: cartSecretFactory('test-cart-secret-longer-than-32-characters'),
    onError: err => serverErrors.push(err)
  })

  server = createNodeServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${server.address().port}/v1`

  // Background plugin to verify queue processing and recovery
  const observedEvents = new Set()
  let pluginJobContext
  const orderTrackerPlugin = definePlugin({
    name: 'acceptance-order-tracker',
    setup(ctx) {
      pluginJobContext = ctx
      ctx.events.on('order.confirmed', async (event, jobCtx) => {
        observedEvents.add(event.payload.orderId)
      })
      ctx.jobs.register('send-receipt', async (data, jobCtx) => {
        assert.ok(jobCtx.idempotencyKey)
      })
    }
  })

  worker = await createWorkerRuntime({
    workspaceRoot: queueWorkspace,
    outbox: repo,
    providers,
    recovery: engine.recovery,
    fulfillments: engine.fulfillments,
    pollMs: 50,
    plugins: [{
      storeId: 'acceptance-store',
      grants: { events: ['order.confirmed'], jobs: ['send-receipt'] },
      plugin: orderTrackerPlugin
    }]
  })

  // Seed product with initial inventory of exactly 1 unit
  const seedClient = (await import('@cartbee/sdk')).createCartBee({ endpoint, key: 'acceptance-operator' })
  const seededProduct = await seedClient.products.create({
    slug: 'rare-honey',
    title: 'Rare CartBee Honey',
    metadata: { batch: '2026-v2' },
    variants: [{
      title: '500g Jar',
      sku: 'HONEY-500G',
      price: { amount: 3500, currency: 'USD' }
    }]
  })
  const variantId = seededProduct.variants[0].id
  await seedClient.inventory.set(variantId, 1)

  // Pause queue worker before flow starts to verify step 11 restart recovery
  await worker.close()
  worker = undefined

  // Run the acceptance flow using ONLY the independent client (importing only @cartbee/sdk)
  const result = await runAcceptanceCommerceFlow({
    endpoint,
    storefrontKey: 'acceptance-storefront',
    operatorKey: 'acceptance-operator',
    productSlug: 'rare-honey'
  })

  // Verify Acceptance Step 1: Fetch a product
  assert.equal(result.product.slug, 'rare-honey')
  assert.equal(result.product.variants[0].sku, 'HONEY-500G')

  // Verify Acceptance Step 2: Create a cart
  assert.ok(result.cart.id)
  assert.equal(result.cart.status, 'open')

  // Verify Acceptance Step 3: Add final available unit
  assert.equal(result.checkout.items.length, 1)
  assert.equal(result.checkout.items[0].quantity, 1)

  // Verify Acceptance Step 4: Checkout
  assert.equal(result.checkout.total, 3500)
  assert.equal(result.unpaidOrder.status, 'open')

  // Verify Acceptance Step 5: Execute payment through the test provider
  assert.equal(result.payment.provider, 'test')

  // Verify Acceptance Step 6: Produce exactly one valid payment outcome
  assert.equal(result.payment.outcome, 'SUCCESS')
  assert.equal(result.payment.state, 'captured')
  assert.equal(result.fetchedPayment.state, 'captured')

  // Verify Acceptance Step 7: Confirm exactly one order
  assert.equal(result.confirmedOrder.status, 'confirmed')
  assert.equal(result.confirmedOrder.paymentStatus, 'captured')

  // Verify Acceptance Step 8: Commit inventory exactly once (remaining inventory is 0 and cannot be oversold)
  const remainingStock = await seedClient.inventory.get(variantId)
  assert.equal(remainingStock.quantity, 0)
  assert.equal(result.secondCartOutOfStock, true, 'Second shopper cannot buy depleted stock')

  // Verify Acceptance Step 9: Emit durable domain events
  const events = (await seedClient.events.list({ limit: 100 })).items
  assert.ok(events.some(e => e.type === 'order.created' && e.payload.orderId === result.unpaidOrder.id))
  assert.ok(events.some(e => e.type === 'inventory.reserved' && e.payload.orderId === result.unpaidOrder.id))
  assert.ok(events.some(e => e.type === 'payment.captured' && e.payload.paymentId === result.payment.id))
  assert.ok(events.some(e => e.type === 'inventory.committed' && e.payload.orderId === result.unpaidOrder.id))
  assert.ok(events.some(e => e.type === 'order.confirmed' && e.payload.orderId === result.unpaidOrder.id))
  assert.ok(events.some(e => e.type === 'fulfillment.requested' && e.payload.orderId === result.unpaidOrder.id))

  // Verify Acceptance Step 10 & 11: Execute plugin work through BroccoliQueue and restart during async processing
  worker = await createWorkerRuntime({
    workspaceRoot: queueWorkspace,
    outbox: repo,
    providers,
    recovery: engine.recovery,
    fulfillments: engine.fulfillments,
    pollMs: 50,
    plugins: [{
      storeId: 'acceptance-store',
      grants: { events: ['order.confirmed'], jobs: ['send-receipt'] },
      plugin: orderTrackerPlugin
    }]
  })
  await worker.dispatch()
  await waitFor(() => observedEvents.has(result.unpaidOrder.id), 'BroccoliQueue plugin receives event after restart')
  assert.ok(observedEvents.has(result.unpaidOrder.id))

  // Verify Acceptance Step 12: Issue a partial refund
  assert.equal(result.partialRefund.state, 'completed')
  assert.equal(result.partialRefund.amount, 1750)

  // Verify Acceptance Step 13: Issue the remaining refund
  assert.equal(result.remainingRefund.state, 'completed')
  assert.equal(result.remainingRefund.amount, 1750)
  const finalPayment = await seedClient.payments.get(result.payment.id)
  assert.equal(finalPayment.state, 'refunded')

  // Verify Acceptance Step 14: Reject any refund beyond captured value
  assert.equal(result.overRefundRejected, true, 'Refund beyond captured value rejected with conflict')

  // Verify Acceptance Step 15: Complete fulfillment
  assert.equal(result.fulfillmentCompleted, true)
  assert.equal(result.finalOrder.status, 'completed')

  // Verify Acceptance Step 16: Performed without importing CartBee internals
  // (Verified by boundaries.test.mjs ensuring acceptance-client.mjs imports only @cartbee/sdk)

  assert.deepEqual(serverErrors, [])
})
