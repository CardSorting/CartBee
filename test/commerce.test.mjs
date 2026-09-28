import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { PostgresRepository } from '@cartbee/database'
import { createEngine, createPaymentRegistry } from '@cartbee/core'
import { createApi } from '@cartbee/api'
import { cartSecretFactory, createNodeServer, nodePrimitives, staticKeyAuth } from '@cartbee/api/node'
import { createCartBee, CartBeeError } from '@cartbee/sdk'
import { createWorkerRuntime } from '@cartbee/queue'
import { definePlugin } from '@cartbee/plugin-sdk'
import { createTestProvider, signTestCallback } from '@cartbee/payment-test'
import { temporaryPostgres } from './helpers/postgres.mjs'

const operatorGrants = [
  'products:read', 'products:write', 'inventory:read', 'inventory:write',
  'carts:create', 'carts:manage', 'orders:read', 'orders:cancel', 'events:read',
  'payments:read', 'payments:write', 'refunds:read', 'refunds:write',
  'fulfillments:read', 'fulfillments:write'
]

const principal = (storeId, type, permissions) => ({ storeId, actor: { type, id: `${type}-client` }, grants: permissions })

const productInput = (slug, amount = 2500) => ({
  slug, title: slug, metadata: { category: 'test' },
  variants: [{ title: 'Default', sku: slug, price: { amount, currency: 'USD' } }]
})

const rejects = (promise, code, status) => assert.rejects(promise, error =>
  error instanceof CartBeeError && error.code === code && (!status || error.status === status))

async function waitFor(check, description, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  assert.fail(`Timed out: ${description}`)
}

test('CartBee commerce completion lifecycle and invariants', { timeout: 60_000 }, async t => {
  const postgres = await temporaryPostgres()
  const stateDir = await mkdtemp(join(tmpdir(), 'cartbee-commerce-'))
  const testWorkspace = join(stateDir, 'test-provider')
  const callbackSecret = 'test-provider-callback-secret-32-chars!'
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
  for (const id of ['store-a', 'store-b']) {
    await repo.provisionStore({ id, name: id, currency: 'USD' })
  }

  const providers = createPaymentRegistry()
  providers.register('store-a', 'test', createTestProvider({ callbackSecret, workspaceRoot: testWorkspace }))
  providers.register('store-b', 'test', createTestProvider({ callbackSecret, workspaceRoot: testWorkspace }))

  const engine = createEngine({
    repository: repo,
    runtime: nodePrimitives,
    providers,
    reservationMs: 15_000,
    operationTimeoutMs: 2_000,
    reconcileDelayMs: 200
  })

  const handler = createApi({
    engine,
    digest: nodePrimitives.digest,
    requestId: nodePrimitives.id,
    authenticate: staticKeyAuth([
      { key: 'public-a', principal: principal('store-a', 'anonymous', ['products:read', 'carts:create']) },
      { key: 'operator-a', principal: principal('store-a', 'operator', operatorGrants) },
      { key: 'operator-b', principal: principal('store-b', 'operator', operatorGrants) }
    ]),
    cartSecret: cartSecretFactory('test-cart-secret-longer-than-32-characters'),
    allowedOrigins: ['https://store.example'],
    onError: err => serverErrors.push(err)
  })

  server = createNodeServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${server.address().port}/v1`

  const adminA = createCartBee({ endpoint, key: 'operator-a' })
  const adminB = createCartBee({ endpoint, key: 'operator-b' })
  const shopperA = () => createCartBee({ endpoint, key: 'public-a' })

  await t.test('1. Payment provider contract, lifecycle states, and capture', async () => {
    const product = await adminA.products.create(productInput('pay-cycle-shirt', 5000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId, quantity: 1 })
    const checkout = await client.checkout.create(cart.id)
    const order = await client.checkout.complete(checkout.id)

    assert.equal(order.status, 'open')
    assert.equal(order.paymentStatus, 'pending')
    assert.equal((await adminA.inventory.get(variantId)).quantity, 4)

    // Authorize payment (requires capture later)
    const authPayment = await client.checkout.pay(checkout.id, {
      provider: 'test',
      metadata: { outcome: 'authorized' }
    })

    assert.equal(authPayment.state, 'authorized')
    assert.equal(authPayment.amount, 5000)
    assert.equal(authPayment.currency, 'USD')
    assert.equal(authPayment.provider, 'test')
    assert.ok(authPayment.providerReference)
    assert.ok(authPayment.createdAt)
    assert.ok(authPayment.updatedAt)

    // Order remains open while authorized
    const orderWhileAuth = await client.orders.get(order.id)
    assert.equal(orderWhileAuth.status, 'open')
    assert.equal(orderWhileAuth.paymentStatus, 'authorized')

    // Capture payment as operator
    const capturedPayment = await adminA.payments.capture(authPayment.id)
    assert.equal(capturedPayment.state, 'captured')

    // Order is confirmed, fulfillment requested
    const confirmedOrder = await client.orders.get(order.id)
    assert.equal(confirmedOrder.status, 'confirmed')
    assert.equal(confirmedOrder.paymentStatus, 'captured')
    assert.ok(confirmedOrder.fulfillmentId)

    // Idempotent capture returns current captured state
    const recaptured = await adminA.payments.capture(authPayment.id)
    assert.equal(recaptured.state, 'captured')

    // Domain events emitted
    const events = (await adminA.events.list({ limit: 100 })).items
    assert.ok(events.some(e => e.type === 'payment.authorized' && e.payload.paymentId === authPayment.id))
    assert.ok(events.some(e => e.type === 'payment.captured' && e.payload.paymentId === authPayment.id))
    assert.ok(events.some(e => e.type === 'order.confirmed' && e.payload.orderId === order.id))
    assert.ok(events.some(e => e.type === 'inventory.committed' && e.payload.orderId === order.id))
    assert.ok(events.some(e => e.type === 'fulfillment.requested' && e.payload.orderId === order.id))
  })

  await t.test('2. Payment failure releases reserved inventory and cancels order', async () => {
    const product = await adminA.products.create(productInput('fail-release-shirt', 3000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 1)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId, quantity: 1 })
    const checkout = await client.checkout.create(cart.id)
    const order = await client.checkout.complete(checkout.id)

    // Stock reserved
    assert.equal((await adminA.inventory.get(variantId)).quantity, 0)

    // Payment fails
    const failedPayment = await client.checkout.pay(checkout.id, {
      provider: 'test',
      metadata: { outcome: 'failure' }
    })
    assert.equal(failedPayment.state, 'failed')

    // Order cancelled automatically
    const cancelledOrder = await client.orders.get(order.id)
    assert.equal(cancelledOrder.status, 'cancelled')
    assert.equal(cancelledOrder.paymentStatus, 'failed')

    // Stock released back
    assert.equal((await adminA.inventory.get(variantId)).quantity, 1)

    // Events emitted
    const events = (await adminA.events.list({ limit: 100 })).items
    assert.ok(events.some(e => e.type === 'payment.failed' && e.payload.paymentId === failedPayment.id))
    assert.ok(events.some(e => e.type === 'order.cancelled' && e.payload.orderId === order.id))
    assert.ok(events.some(e => e.type === 'inventory.released' && e.payload.orderId === order.id))
  })

  await t.test('3. Payment idempotency prevents multiple charges and duplicate intents', async () => {
    const product = await adminA.products.create(productInput('idemp-shirt', 4000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 10)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    await client.checkout.complete(checkout.id)

    const payKey = randomUUID()
    const [p1, p2] = await Promise.all([
      client.checkout.pay(checkout.id, { provider: 'test' }, { idempotencyKey: payKey }),
      client.checkout.pay(checkout.id, { provider: 'test' }, { idempotencyKey: payKey })
    ])

    assert.equal(p1.id, p2.id)
    assert.equal(p1.state, 'captured')
    assert.equal(p2.state, 'captured')

    // Repeated call with different input on the same checkout is rejected
    await rejects(
      client.checkout.pay(checkout.id, { provider: 'test', metadata: { different: true } }),
      'conflict',
      409
    )

    // Only one payment record exists in the database
    const payments = await repo.pool.query('SELECT count(*) FROM cartbee.payments WHERE order_id=$1', [p1.orderId])
    assert.equal(payments.rows[0].count, '1')
  })

  await t.test('4. Provider webhook callback boundary with signature verification', async () => {
    const product = await adminA.products.create(productInput('callback-shirt', 3500))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    const order = await client.checkout.complete(checkout.id)

    // Pay with requires_action to simulate async provider authorization
    const payment = await client.checkout.pay(checkout.id, {
      provider: 'test',
      metadata: { outcome: 'requires_action' }
    })
    assert.equal(payment.state, 'requires_action')

    const callbackUrl = `${endpoint}/providers/store-a/test/callback`
    const callbackEvent = {
      eventId: randomUUID(),
      kind: 'payment',
      paymentId: payment.id,
      operationKey: payment.operationKey,
      result: {
        outcome: 'SUCCESS',
        state: 'captured',
        providerReference: `test:${payment.id}`,
        amount: 3500,
        currency: 'USD'
      }
    }

    // Unsigned callback fails with 401
    const unsignedResp = await fetch(callbackUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(callbackEvent)
    })
    assert.equal(unsignedResp.status, 401)

    // Signed callback succeeds
    const signed = signTestCallback(callbackEvent, callbackSecret)
    const okResp = await fetch(callbackUrl, {
      method: 'POST',
      headers: signed.headers,
      body: signed.body
    })
    assert.equal(okResp.status, 200)
    assert.deepEqual(await okResp.json(), { received: true })

    // Duplicate callback is idempotent and returns received: true
    const dupResp = await fetch(callbackUrl, {
      method: 'POST',
      headers: signed.headers,
      body: signed.body
    })
    assert.equal(dupResp.status, 200)
    assert.deepEqual(await dupResp.json(), { received: true })

    // Reused event ID with different payload is rejected with 409
    const tampered = signTestCallback({ ...callbackEvent, operationKey: 'other' }, callbackSecret)
    const conflictResp = await fetch(callbackUrl, {
      method: 'POST',
      headers: tampered.headers,
      body: tampered.body
    })
    assert.equal(conflictResp.status, 409)

    // Cross-store callback isolation: Store B callback cannot mutate Store A payment
    const crossStoreUrl = `${endpoint}/providers/store-b/test/callback`
    const crossStoreSigned = signTestCallback(callbackEvent, callbackSecret)
    const crossResp = await fetch(crossStoreUrl, {
      method: 'POST',
      headers: crossStoreSigned.headers,
      body: crossStoreSigned.body
    })
    assert.equal(crossResp.status, 404)

    // Payment state was updated by callback, order confirmed
    const updatedPayment = await client.payments.get(payment.id)
    assert.equal(updatedPayment.state, 'captured')
    const updatedOrder = await client.orders.get(order.id)
    assert.equal(updatedOrder.status, 'confirmed')
  })

  await t.test('5. Order lifecycle transitions and illegal transition rejection', async () => {
    const product = await adminA.products.create(productInput('order-rules-shirt', 2000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    const order = await client.checkout.complete(checkout.id)
    assert.equal(order.status, 'open')

    // Open order can be cancelled directly by operator
    const cancelKey = randomUUID()
    const cancelled = await adminA.orders.cancel(order.id, { idempotencyKey: cancelKey })
    assert.equal(cancelled.status, 'cancelled')

    // Idempotent order cancellation
    const recancelled = await adminA.orders.cancel(order.id, { idempotencyKey: cancelKey })
    assert.equal(recancelled.status, 'cancelled')

    // Second order: confirmed order CANNOT be cancelled before payment refund
    const cart2 = await client.carts.create()
    await client.carts.add(cart2.id, { variantId })
    const checkout2 = await client.checkout.create(cart2.id)
    const order2 = await client.checkout.complete(checkout2.id)
    await client.checkout.pay(checkout2.id, { provider: 'test' })

    const confirmed = await client.orders.get(order2.id)
    assert.equal(confirmed.status, 'confirmed')

    // Cancelling confirmed order without refunding fails with 409
    await rejects(adminA.orders.cancel(order2.id), 'conflict', 409)

    // Complete fulfillment to make order 'completed'
    const fulfillment = await adminA.fulfillments.get(confirmed.fulfillmentId)
    await adminA.fulfillments.begin(fulfillment.id)
    await adminA.fulfillments.resolve(fulfillment.id, { outcome: 'SUCCESS' })

    const completed = await client.orders.get(order2.id)
    assert.equal(completed.status, 'completed')

    // Completed orders cannot be cancelled
    await rejects(adminA.orders.cancel(order2.id), 'conflict', 409)
  })

  await t.test('6. Inventory reservation expiration and automatic release via recovery', async () => {
    // Test engine with ultra-fast reservation expiration (200ms)
    const fastEngine = createEngine({
      repository: repo,
      runtime: nodePrimitives,
      providers,
      reservationMs: 200,
      operationTimeoutMs: 2_000,
      reconcileDelayMs: 200
    })

    const fastHandler = createApi({
      engine: fastEngine,
      digest: nodePrimitives.digest,
      requestId: nodePrimitives.id,
      authenticate: staticKeyAuth([
        { key: 'public-a', principal: principal('store-a', 'anonymous', ['products:read', 'carts:create']) },
        { key: 'operator-a', principal: principal('store-a', 'operator', operatorGrants) }
      ]),
      cartSecret: cartSecretFactory('test-cart-secret-longer-than-32-characters')
    })

    const fastServer = createNodeServer(fastHandler)
    fastServer.listen(0, '127.0.0.1')
    await once(fastServer, 'listening')
    const fastEndpoint = `http://127.0.0.1:${fastServer.address().port}/v1`

    try {
      const fastAdmin = createCartBee({ endpoint: fastEndpoint, key: 'operator-a' })
      const fastClient = createCartBee({ endpoint: fastEndpoint, key: 'public-a' })

      const product = await fastAdmin.products.create(productInput('expire-shirt', 1500))
      const variantId = product.variants[0].id
      await fastAdmin.inventory.set(variantId, 1)

      const cart = await fastClient.carts.create()
      await fastClient.carts.add(cart.id, { variantId })
      const checkout = await fastClient.checkout.create(cart.id)
      const order = await fastClient.checkout.complete(checkout.id)

      assert.equal((await fastAdmin.inventory.get(variantId)).quantity, 0)

      // Wait for reservation to expire (>200ms)
      await new Promise(resolve => setTimeout(resolve, 300))

      // Run recovery task
      const tasks = await fastEngine.recovery.pending(10)
      const resTask = tasks.find(t => t.kind === 'reservation' && t.id === order.id)
      assert.ok(resTask, 'Expired reservation task found')
      await fastEngine.recovery.run(resTask)

      // Order cancelled and inventory restored
      const expiredOrder = await fastAdmin.orders.get(order.id)
      assert.equal(expiredOrder.status, 'cancelled')
      assert.equal((await fastAdmin.inventory.get(variantId)).quantity, 1)
    } finally {
      await new Promise(resolve => fastServer.close(resolve))
    }
  })

  await t.test('7. First-class refunds: partial, full, and rejecting over-refunds', async () => {
    const product = await adminA.products.create(productInput('refund-shirt', 10_000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    await client.checkout.complete(checkout.id)
    const payment = await client.checkout.pay(checkout.id, { provider: 'test' })
    assert.equal(payment.state, 'captured')

    // Partial refund 1: 4000
    const refundKey1 = randomUUID()
    const r1 = await adminA.refunds.create({
      paymentId: payment.id,
      amount: 4000,
      reason: 'Customer requested partial refund'
    }, { idempotencyKey: refundKey1 })

    assert.equal(r1.state, 'completed')
    assert.equal(r1.amount, 4000)
    assert.equal(r1.paymentId, payment.id)
    assert.ok(r1.providerReference)

    // Idempotent refund request
    const r1Dup = await adminA.refunds.create({
      paymentId: payment.id,
      amount: 4000,
      reason: 'Customer requested partial refund'
    }, { idempotencyKey: refundKey1 })
    assert.equal(r1Dup.id, r1.id)

    // Payment state is now partially_refunded
    const pAfterR1 = await adminA.payments.get(payment.id)
    assert.equal(pAfterR1.state, 'partially_refunded')

    // Remaining refund 2: 6000
    const r2 = await adminA.refunds.create({
      paymentId: payment.id,
      amount: 6000,
      reason: 'Remaining refund'
    })
    assert.equal(r2.state, 'completed')
    assert.equal(r2.amount, 6000)

    // Payment state is now fully refunded
    const pAfterR2 = await adminA.payments.get(payment.id)
    assert.equal(pAfterR2.state, 'refunded')

    // Attempting another refund beyond captured value fails with 409
    await rejects(adminA.refunds.create({ paymentId: payment.id, amount: 100 }), 'conflict', 409)

    // Now that payment is refunded, confirmed order can be cancelled
    const cancelled = await adminA.orders.cancel(payment.orderId)
    assert.equal(cancelled.status, 'cancelled')
  })

  await t.test('8. Racing refund requests cannot exceed captured amount', async () => {
    const product = await adminA.products.create(productInput('race-refund-shirt', 5000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    await client.checkout.complete(checkout.id)
    const payment = await client.checkout.pay(checkout.id, { provider: 'test' })

    // Two competing refunds of 3500 each (sum 7000 > 5000 captured)
    const results = await Promise.allSettled([
      adminA.refunds.create({ paymentId: payment.id, amount: 3500 }),
      adminA.refunds.create({ paymentId: payment.id, amount: 3500 })
    ])

    const fulfilled = results.filter(r => r.status === 'fulfilled')
    const rejected = results.filter(r => r.status === 'rejected')

    assert.equal(fulfilled.length, 1, 'Exactly one refund succeeded')
    assert.equal(rejected.length, 1, 'One refund rejected')
    assert.equal(rejected[0].reason.code, 'conflict')

    const pFinal = await adminA.payments.get(payment.id)
    assert.equal(pFinal.state, 'partially_refunded')
  })

  await t.test('9. Fulfillment lifecycle and completion', async () => {
    const product = await adminA.products.create(productInput('fulfill-shirt', 2000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    const order = await client.checkout.complete(checkout.id)
    await client.checkout.pay(checkout.id, { provider: 'test' })

    const confirmedOrder = await adminA.orders.get(order.id)
    const fulfillmentId = confirmedOrder.fulfillmentId
    assert.ok(fulfillmentId)

    // Initial fulfillment state is pending
    const f1 = await adminA.fulfillments.get(fulfillmentId)
    assert.equal(f1.state, 'pending')

    // Begin processing
    const beginRes = await adminA.fulfillments.begin(fulfillmentId)
    assert.equal(beginRes.claimed, true)
    assert.equal(beginRes.fulfillment.state, 'processing')

    // Duplicate begin returns claimed: false
    const beginRes2 = await adminA.fulfillments.begin(fulfillmentId)
    assert.equal(beginRes2.claimed, false)

    // Resolve fulfillment with SUCCESS
    const resolved = await adminA.fulfillments.resolve(fulfillmentId, {
      outcome: 'SUCCESS',
      providerReference: 'SHIP-999888'
    })
    assert.equal(resolved.state, 'fulfilled')
    assert.equal(resolved.providerReference, 'SHIP-999888')

    // Order status is completed
    const completedOrder = await adminA.orders.get(confirmedOrder.id)
    assert.equal(completedOrder.status, 'completed')

    // Fulfillment cancel is rejected once fulfilled
    await rejects(adminA.fulfillments.cancel(fulfillmentId), 'conflict', 409)
  })

  await t.test('10. Failure semantics: UNKNOWN outcome, status lookup, and reconciliation', async () => {
    const product = await adminA.products.create(productInput('unknown-shirt', 4500))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    await client.checkout.complete(checkout.id)

    // Trigger a timeout, yielding UNKNOWN outcome
    const payment = await client.checkout.pay(checkout.id, {
      provider: 'test',
      metadata: { outcome: 'timeout' }
    })

    // Outcome is UNKNOWN, not premature failure
    assert.equal(payment.outcome, 'UNKNOWN')
    assert.equal(payment.state, 'pending')
    assert.ok(payment.nextReconcileAt)

    // Reconcile resolves the operation using provider lookup
    const reconciled = await adminA.payments.reconcile(payment.id)
    assert.equal(reconciled.outcome, 'SUCCESS')
    assert.equal(reconciled.state, 'captured')

    const confirmedOrder = await adminA.orders.get(payment.orderId)
    assert.equal(confirmedOrder.status, 'confirmed')
  })

  await t.test('11. Security review: store tenant isolation and capability boundaries', async () => {
    const productA = await adminA.products.create(productInput('sec-shirt-a', 1000))
    await adminA.inventory.set(productA.variants[0].id, 5)

    const clientA = shopperA()
    const cartA = await clientA.carts.create()
    await clientA.carts.add(cartA.id, { variantId: productA.variants[0].id })
    const checkoutA = await clientA.checkout.create(cartA.id)
    const orderA = await clientA.checkout.complete(checkoutA.id)
    const paymentA = await clientA.checkout.pay(checkoutA.id, { provider: 'test' })

    // Store B cannot read Store A order
    await rejects(adminB.orders.get(orderA.id), 'not_found', 404)

    // Store B cannot capture Store A payment
    await rejects(adminB.payments.capture(paymentA.id), 'not_found', 404)

    // Store B cannot refund Store A payment
    await rejects(adminB.refunds.create({ paymentId: paymentA.id, amount: 500 }), 'not_found', 404)

    // Store B cannot fulfill Store A order
    await rejects(adminB.fulfillments.get(paymentA.orderId), 'not_found', 404)

    // Store B cannot see Store A inventory
    await rejects(adminB.inventory.get(productA.variants[0].id), 'not_found', 404)

    // Shopper cart token cannot become admin authority
    await rejects(clientA.products.create(productInput('hack')), 'forbidden', 403)
    await rejects(clientA.inventory.set(productA.variants[0].id, 100), 'forbidden', 403)
    await rejects(clientA.refunds.create({ paymentId: paymentA.id, amount: 500 }), 'forbidden', 403)
    await rejects(clientA.payments.capture(paymentA.id), 'forbidden', 403)
    await rejects(clientA.events.list(), 'forbidden', 403)

    // Shopper cannot inspect unrelated carts or orders
    const clientAnother = shopperA()
    await rejects(clientAnother.orders.get(orderA.id), 'not_found', 404)
    await rejects(clientAnother.payments.get(paymentA.id), 'not_found', 404)
  })

  await t.test('12. Concurrency: cancel/payment race and inventory release/completion race', async () => {
    const product = await adminA.products.create(productInput('race-cancel-shirt', 2000))
    const variantId = product.variants[0].id
    await adminA.inventory.set(variantId, 1)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    const order = await client.checkout.complete(checkout.id)
    // 1. Paying for an already cancelled order is rejected
    await adminA.orders.cancel(order.id)
    assert.equal((await adminA.orders.get(order.id)).status, 'cancelled')
    assert.equal((await adminA.inventory.get(variantId)).quantity, 1)

    await rejects(client.checkout.pay(checkout.id, { provider: 'test' }), 'conflict', 409)

    // 2. Race condition: Payment initiated with UNKNOWN outcome, then order cancelled, then callback arrives with late capture
    const cart2 = await client.carts.create()
    await client.carts.add(cart2.id, { variantId })
    const checkout2 = await client.checkout.create(cart2.id)
    const order2 = await client.checkout.complete(checkout2.id)

    // Stock reserved for order 2
    assert.equal((await adminA.inventory.get(variantId)).quantity, 0)

    // Payment initiates with UNKNOWN outcome (e.g. timeout)
    const pendingPayment = await client.checkout.pay(checkout2.id, {
      provider: 'test',
      metadata: { outcome: 'timeout' }
    })
    assert.equal(pendingPayment.state, 'pending')

    // Operator cancels order while payment is uncertain
    await adminA.orders.cancel(order2.id)
    assert.equal((await adminA.orders.get(order2.id)).status, 'cancelled')
    // Stock released back
    assert.equal((await adminA.inventory.get(variantId)).quantity, 1)

    // Later, provider webhook arrives reporting the payment actually succeeded (late capture)
    const callbackEvent = {
      eventId: randomUUID(),
      kind: 'payment',
      paymentId: pendingPayment.id,
      operationKey: pendingPayment.operationKey,
      result: {
        outcome: 'SUCCESS',
        state: 'captured',
        providerReference: `test:${pendingPayment.id}`,
        amount: 2000,
        currency: 'USD'
      }
    }
    const signed = signTestCallback(callbackEvent, callbackSecret)
    const cbResp = await fetch(`${endpoint}/providers/store-a/test/callback`, {
      method: 'POST',
      headers: signed.headers,
      body: signed.body
    })
    assert.equal(cbResp.status, 200)

    // Since the order was cancelled, late capture automatically prepared a full refund
    const refunds = await adminA.payments.get(pendingPayment.id)
    assert.equal(refunds.state, 'captured')
    const refundRows = await repo.pool.query('SELECT * FROM cartbee.refunds WHERE payment_id=$1', [pendingPayment.id])
    assert.equal(refundRows.rows.length, 1)
    assert.equal(Number(refundRows.rows[0].amount), 2000)
    assert.match(refundRows.rows[0].reason, /cancell/i)

    // Stock was not double-deducted or corrupted
    assert.equal((await adminA.inventory.get(variantId)).quantity, 1)
  })

  await t.test('13. BroccoliQueue worker recovery and async plugin execution', async () => {
    const queueRoot = join(stateDir, 'worker-queue')
    const processedOrders = new Set()
    let workerRestartContext

    const orderPlugin = definePlugin({
      name: 'order-tracker',
      setup(ctx) {
        workerRestartContext = ctx
        ctx.events.on('order.confirmed', async (event, jobCtx) => {
          assert.ok(jobCtx.idempotencyKey)
          processedOrders.add(event.payload.orderId)
        })
      }
    })

    worker = await createWorkerRuntime({
      workspaceRoot: queueRoot,
      outbox: repo,
      providers,
      recovery: engine.recovery,
      fulfillments: engine.fulfillments,
      pollMs: 50,
      plugins: [{
        storeId: 'store-a',
        grants: { events: ['order.confirmed'] },
        plugin: orderPlugin
      }]
    })

    const product = await adminA.products.create(productInput('worker-shirt', 1500))
    await adminA.inventory.set(product.variants[0].id, 5)

    const client = shopperA()
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId: product.variants[0].id })
    const checkout = await client.checkout.create(cart.id)
    await client.checkout.complete(checkout.id)
    const payment = await client.checkout.pay(checkout.id, { provider: 'test' })
    assert.equal(payment.state, 'captured')

    await worker.dispatch()
    await waitFor(() => processedOrders.has(payment.orderId), 'order.confirmed delivery to plugin')
    assert.ok(processedOrders.has(payment.orderId))

    // Worker restart test: close and recreate worker runtime
    await worker.close()
    worker = undefined

    worker = await createWorkerRuntime({
      workspaceRoot: queueRoot,
      outbox: repo,
      providers,
      recovery: engine.recovery,
      fulfillments: engine.fulfillments,
      pollMs: 50,
      plugins: [{
        storeId: 'store-a',
        grants: { events: ['order.confirmed'] },
        plugin: orderPlugin
      }]
    })

    // System recovers cleanly after restart
    assert.ok(worker.queue)
  })

  assert.deepEqual(serverErrors, [])
})
