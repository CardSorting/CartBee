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
import { createTestProvider } from '@cartbee/payment-test'
import { createCartBee, CartBeeError } from '@cartbee/sdk'
import { temporaryPostgres } from './helpers/postgres.mjs'

const operatorGrants = [
  'products:read', 'products:write', 'inventory:read', 'inventory:write',
  'carts:create', 'carts:manage', 'orders:read', 'orders:cancel', 'events:read',
  'payments:read', 'payments:write', 'refunds:read', 'refunds:write',
  'fulfillments:read', 'fulfillments:write',
  'content:read', 'content:write', 'settings:read', 'settings:write',
  'operations:read', 'plugins:read'
]

test('Pass 3: Operator Surface & Headless Admin Suite', { timeout: 60_000 }, async t => {
  const postgres = await temporaryPostgres()
  const stateDir = await mkdtemp(join(tmpdir(), 'cartbee-admin-test-'))
  const testWorkspace = join(stateDir, 'test-provider')
  const queueWorkspace = join(stateDir, 'queue')
  const callbackSecret = 'test-admin-callback-secret-32-chars!'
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

  // 1. Bootstrap store from fresh migration
  await repo.migrate()
  await repo.provisionStore({ id: 'operator-store', name: 'Operator Store', currency: 'USD' })
  await repo.provisionStore({ id: 'other-store', name: 'Other Store', currency: 'USD' })

  const providers = createPaymentRegistry()
  providers.register('operator-store', 'test', createTestProvider({ callbackSecret, workspaceRoot: testWorkspace }))

  const pluginConfigs = [
    { name: 'payment-test', storeId: 'operator-store', status: 'active', grants: { payments: ['test'] } },
    { name: 'order-audit', storeId: 'operator-store', status: 'active', grants: { events: ['order.created'] } }
  ]

  const engine = createEngine({
    repository: repo,
    runtime: nodePrimitives,
    providers,
    plugins: pluginConfigs,
    reservationMs: 30_000,
    operationTimeoutMs: 5_000,
    reconcileDelayMs: 500
  })

  const handler = createApi({
    engine,
    digest: nodePrimitives.digest,
    requestId: nodePrimitives.id,
    allowedOrigins: ['https://admin.cartbee.example'],
    authenticate: staticKeyAuth([
      {
        key: 'storefront-key',
        principal: {
          storeId: 'operator-store',
          actor: { type: 'anonymous', id: 'shopper' },
          grants: ['products:read', 'carts:create', 'content:read']
        }
      },
      {
        key: 'operator-key-main',
        principal: {
          storeId: 'operator-store',
          actor: { type: 'operator', id: 'main-admin' },
          grants: operatorGrants
        }
      },
      {
        key: 'operator-key-other',
        principal: {
          storeId: 'other-store',
          actor: { type: 'operator', id: 'other-admin' },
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

  // 2. Authenticate operator client
  const admin = createCartBee({ endpoint, key: 'operator-key-main' })
  const storefront = createCartBee({ endpoint, key: 'storefront-key' })
  const otherAdmin = createCartBee({ endpoint, key: 'operator-key-other' })

  // Verify settings access and empty state before data exists
  const initialSettings = await admin.admin.settings.get()
  assert.equal(initialSettings.name, 'Operator Store')
  assert.equal(initialSettings.currency, 'USD')

  const initialProducts = await admin.admin.products.list()
  assert.deepEqual(initialProducts.items, [])

  const initialOrders = await admin.admin.orders.list()
  assert.deepEqual(initialOrders.items, [])

  const initialOperations = await admin.admin.operations.list()
  assert.deepEqual(initialOperations, [])

  const initialContent = await admin.content.list()
  assert.deepEqual(initialContent.items, [])

  await t.test('Section 20: Full End-to-End Operator Lifecycle Flow', async () => {
    // 4. Create product
    // 5. Create variant
    // 6. Set price
    // 8. Publish product (status: active)
    const product = await admin.admin.products.create({
      slug: 'artisanal-honey',
      title: 'Artisanal Wildflower Honey',
      description: 'Raw single-origin wildflower honey',
      status: 'active',
      variants: [
        {
          title: '500g Jar',
          sku: 'HONEY-500G',
          price: { amount: 2400, currency: 'USD' }
        }
      ]
    })
    assert.equal(product.title, 'Artisanal Wildflower Honey')
    assert.equal(product.status, 'active')
    assert.equal(product.variants.length, 1)
    const variantId = product.variants[0].id

    // 7. Add inventory via atomic adjustment
    const inv = await admin.admin.inventory.adjust(variantId, { delta: 10, reason: 'Initial inventory deposit' })
    assert.equal(inv.quantity, 10)

    // 9. Verify product appears through public SDK
    const publicProducts = await storefront.products.list()
    assert.equal(publicProducts.items.length, 1)
    assert.equal(publicProducts.items[0].slug, 'artisanal-honey')

    // 10. Use independent reference storefront / client to buy product
    const cart = await storefront.carts.create()
    await storefront.carts.add(cart.id, { variantId, quantity: 2 })
    const checkout = await storefront.checkout.create(cart.id)
    const unpaidOrder = await storefront.checkout.complete(checkout.id)
    assert.equal(unpaidOrder.total, 4800)

    // Verify active reservation in admin
    const reservations = await admin.admin.inventory.reservations()
    assert.ok(reservations.some(r => r.orderId === unpaidOrder.id && r.state === 'reserved'))

    // 11. Complete test payment
    const payment = await storefront.checkout.pay(checkout.id, { provider: 'test' })
    assert.equal(payment.state, 'captured')
    assert.equal(payment.outcome, 'SUCCESS')

    // 12. Return to Admin
    // 13. Observe confirmed order
    // 14. Observe captured payment
    const confirmedOrder = await admin.admin.orders.get(unpaidOrder.id)
    assert.equal(confirmedOrder.status, 'confirmed')
    assert.equal(confirmedOrder.paymentStatus, 'captured')
    assert.equal(confirmedOrder.items[0].sku, 'HONEY-500G')
    assert.equal(confirmedOrder.items[0].quantity, 2)

    // 15. Begin fulfillment
    const fulfillmentId = confirmedOrder.fulfillmentId
    assert.ok(fulfillmentId, 'Order must have a fulfillment record')
    const beginRes = await admin.fulfillments.begin(fulfillmentId)
    assert.equal(beginRes.fulfillment.state, 'processing')

    // 16. Complete fulfillment
    const resolvedFulfillment = await admin.fulfillments.resolve(fulfillmentId, {
      outcome: 'SUCCESS',
      providerReference: 'TRACK-BEE-001'
    })
    assert.equal(resolvedFulfillment.state, 'fulfilled')

    const updatedOrder = await admin.admin.orders.get(unpaidOrder.id)
    assert.equal(updatedOrder.status, 'completed')

    // 17. Create another order for refund test
    const cart2 = await storefront.carts.create()
    await storefront.carts.add(cart2.id, { variantId, quantity: 1 })
    const checkout2 = await storefront.checkout.create(cart2.id)
    const unpaidOrder2 = await storefront.checkout.complete(checkout2.id)
    const payment2 = await storefront.checkout.pay(checkout2.id, { provider: 'test' })
    assert.equal(payment2.state, 'captured')

    // 18. Issue partial refund
    const partialRefund = await admin.refunds.create({
      paymentId: payment2.id,
      amount: 1000,
      reason: 'Partial customer satisfaction discount'
    })
    assert.equal(partialRefund.outcome, 'SUCCESS')
    assert.equal(partialRefund.amount, 1000)

    const orderAfterPartial = await admin.admin.orders.get(unpaidOrder2.id)
    assert.equal(orderAfterPartial.paymentStatus, 'partially_refunded')

    // 19. Issue remaining refund
    const remainingRefund = await admin.refunds.create({
      paymentId: payment2.id,
      amount: 1400,
      reason: 'Remaining order refund'
    })
    assert.equal(remainingRefund.outcome, 'SUCCESS')
    assert.equal(remainingRefund.amount, 1400)

    // 20. Verify lifecycle states
    const orderAfterFull = await admin.admin.orders.get(unpaidOrder2.id)
    assert.equal(orderAfterFull.paymentStatus, 'refunded')

    // Order with 100% refund can now be cancelled legally
    const cancelledOrder = await admin.admin.orders.cancel(unpaidOrder2.id)
    assert.equal(cancelledOrder.status, 'cancelled')

    // 21. Create structured content entry
    const content = await admin.content.create({
      type: 'announcement',
      slug: 'summer-honey-harvest',
      status: 'draft',
      data: { headline: 'Fresh Summer Harvest', bannerText: 'New wildflower stock is available!' },
      metadata: { author: 'beekeeper' }
    })
    assert.equal(content.type, 'announcement')
    assert.equal(content.slug, 'summer-honey-harvest')
    assert.equal(content.status, 'draft')

    // Public cannot view draft content
    await assert.rejects(
      storefront.content.getBySlug('announcement', 'summer-honey-harvest'),
      { code: 'not_found' }
    )

    // 22. Publish content
    const publishedContent = await admin.content.publish(content.id)
    assert.equal(publishedContent.status, 'published')

    // 23. Retrieve content from independent client
    const retrievedPublic = await storefront.content.getBySlug('announcement', 'summer-honey-harvest')
    assert.equal(retrievedPublic.slug, 'summer-honey-harvest')
    assert.equal(retrievedPublic.data.headline, 'Fresh Summer Harvest')

    // Operator archive content
    const archivedContent = await admin.content.archive(content.id)
    assert.equal(archivedContent.status, 'archived')
    await assert.rejects(
      storefront.content.getBySlug('announcement', 'summer-honey-harvest'),
      { code: 'not_found' }
    )
  })

  await t.test('Section 21: Failure & Edge Case Suite', async () => {
    // 1. Unauthorized operator access (missing/invalid key)
    const unauthorized = createCartBee({ endpoint, key: 'bad-key-that-does-not-exist' })
    await assert.rejects(unauthorized.admin.products.list(), (err) => {
      assert.ok(err instanceof CartBeeError)
      assert.equal(err.status, 401)
      assert.equal(err.code, 'unauthorized')
      return true
    })

    // Storefront key lacks write capability
    await assert.rejects(storefront.admin.products.create({
      slug: 'illegal-prod',
      title: 'Illegal',
      variants: [{ title: 'V', sku: 'SKU-ILL', price: { amount: 100, currency: 'USD' } }]
    }), (err) => {
      assert.ok(err instanceof CartBeeError)
      assert.equal(err.status, 403)
      assert.equal(err.code, 'forbidden')
      return true
    })

    // 2. Cross-store operator access
    // otherAdmin belongs to other-store, cannot access operator-store products or orders
    const otherStoreProducts = await otherAdmin.admin.products.list()
    assert.deepEqual(otherStoreProducts.items, []) // isolated store

    // 3. Malformed product mutations
    await assert.rejects(admin.admin.products.create({
      slug: 'UPPER_CASE_INVALID',
      title: 'Bad Slug',
      variants: [{ title: 'V', sku: 'SKU-BAD', price: { amount: 100, currency: 'USD' } }]
    }), { code: 'invalid_input' })

    await assert.rejects(admin.admin.products.create({
      slug: 'bad-curr',
      title: 'Bad Currency',
      variants: [{ title: 'V', sku: 'SKU-CURR', price: { amount: 100, currency: 'EUR' } }] // store is USD
    }), { code: 'invalid_input' })

    // 4. Duplicate SKU behavior
    await assert.rejects(admin.admin.products.create({
      slug: 'duplicate-sku-prod',
      title: 'Duplicate SKU Product',
      variants: [
        { title: 'V1', sku: 'HONEY-500G', price: { amount: 100, currency: 'USD' } } // HONEY-500G already exists
      ]
    }), { code: 'conflict' })

    // 5. Concurrent / Atomic inventory adjustments
    const product = (await admin.admin.products.list()).items[0]
    const variantId = product.variants[0].id
    const beforeInv = (await admin.admin.inventory.get(variantId)).quantity

    // Run 5 simultaneous adjustments
    await Promise.all([
      admin.admin.inventory.adjust(variantId, { delta: 1, reason: 'concurrency 1' }),
      admin.admin.inventory.adjust(variantId, { delta: 2, reason: 'concurrency 2' }),
      admin.admin.inventory.adjust(variantId, { delta: 3, reason: 'concurrency 3' }),
      admin.admin.inventory.adjust(variantId, { delta: -1, reason: 'concurrency 4' }),
      admin.admin.inventory.adjust(variantId, { delta: -2, reason: 'concurrency 5' })
    ])
    const afterInv = (await admin.admin.inventory.get(variantId)).quantity
    assert.equal(afterInv, beforeInv + 3)

    // Cannot adjust below 0
    await assert.rejects(
      admin.admin.inventory.adjust(variantId, { delta: -999999, reason: 'over-deduct' }),
      { code: 'invalid_input' }
    )

    // 6. Invalid order transitions
    // Confirmed order with captured payment cannot be cancelled without refund
    const cart = await storefront.carts.create()
    await storefront.carts.add(cart.id, { variantId, quantity: 1 })
    const checkout = await storefront.checkout.create(cart.id)
    const order = await storefront.checkout.complete(checkout.id)
    const payment = await storefront.checkout.pay(checkout.id, { provider: 'test' })

    await assert.rejects(
      admin.admin.orders.cancel(order.id),
      { code: 'conflict' }
    )

    // 7. Refund beyond captured amount
    await assert.rejects(
      admin.refunds.create({
        paymentId: payment.id,
        amount: payment.amount + 1,
        reason: 'Excess refund'
      }),
      { code: 'conflict' }
    )

    // 8. UNKNOWN payment presentation and manual reconciliation
    // We register a faulty provider that returns UNKNOWN on create
    providers.register('operator-store', 'faulty', {
      async createPayment() {
        return { outcome: 'UNKNOWN' }
      },
      async refund() {
        return { outcome: 'UNKNOWN' }
      },
      async getPaymentStatus() {
        return { outcome: 'SUCCESS', state: 'captured', providerReference: 'RECONCILED-001', amount: 2400, currency: 'USD' }
      }
    })

    const cartUnknown = await storefront.carts.create()
    await storefront.carts.add(cartUnknown.id, { variantId, quantity: 1 })
    const chkUnknown = await storefront.checkout.create(cartUnknown.id)
    await storefront.checkout.complete(chkUnknown.id)
    const unknownPayment = await storefront.checkout.pay(chkUnknown.id, { provider: 'faulty' })
    assert.equal(unknownPayment.outcome, 'UNKNOWN')

    // Inspect operations list: the UNKNOWN payment must be present!
    const attention = await admin.admin.operations.list()
    assert.ok(attention.some(a => a.entityId === unknownPayment.id && a.kind === 'payment'))

    // Operator manually reconciles the UNKNOWN payment
    const reconciled = await admin.payments.reconcile(unknownPayment.id)
    assert.equal(reconciled.state, 'captured')
    assert.equal(reconciled.outcome, 'SUCCESS')

    // Attention item is cleared or resolved
    const attentionAfter = await admin.admin.operations.list()
    assert.ok(!attentionAfter.some(a => a.entityId === unknownPayment.id && a.state === 'UNKNOWN'))

    // 9. Plugins visibility
    const installedPlugins = await admin.admin.plugins.list()
    assert.ok(installedPlugins.some(p => p.name === 'payment-test'))
    assert.ok(installedPlugins.some(p => p.name === 'order-audit'))

    // 10. Update product details (title, description, price)
    const updatedProd = await admin.admin.products.update(product.id, {
      title: 'Artisanal Reserve Honey',
      description: 'Updated premium harvest batch',
      variants: [
        {
          id: product.variants[0].id,
          title: '500g Glass Jar',
          sku: 'HONEY-500G',
          price: { amount: 2800, currency: 'USD' }
        }
      ]
    })
    assert.equal(updatedProd.title, 'Artisanal Reserve Honey')
    assert.equal(updatedProd.variants[0].price.amount, 2800)

    // Archive and Unarchive
    const archived = await admin.admin.products.archive(product.id)
    assert.equal(archived.status, 'archived')
    const unarchived = await admin.admin.products.unarchive(product.id)
    assert.equal(unarchived.status, 'active')

    // 11. Idempotency test (simulating browser retry/refresh)
    const idempotencyKey = 'operator-product-create-idempotency-key-1'
    const req1 = await admin.admin.products.create({
      slug: 'idempotent-jam',
      title: 'Idempotent Berry Jam',
      variants: [{ title: 'Jar', sku: 'JAM-001', price: { amount: 800, currency: 'USD' } }]
    }, { idempotencyKey })

    const req2 = await admin.admin.products.create({
      slug: 'idempotent-jam',
      title: 'Idempotent Berry Jam',
      variants: [{ title: 'Jar', sku: 'JAM-001', price: { amount: 800, currency: 'USD' } }]
    }, { idempotencyKey })

    assert.equal(req1.id, req2.id)
  })
})
