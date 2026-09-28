import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { PostgresRepository } from '@cartbee/database'
import { createEngine } from '@cartbee/core'
import { createApi } from '@cartbee/api'
import { cartSecretFactory, createNodeServer, nodePrimitives, staticKeyAuth } from '@cartbee/api/node'
import { createCartBee, CartBeeError } from '@cartbee/sdk'
import { createWorkerRuntime } from '@cartbee/queue'
import { definePlugin } from '@cartbee/plugin-sdk'
import { temporaryPostgres } from './helpers/postgres.mjs'
import { buyFromExistingApplication } from './fixtures/external-app.mjs'

const grants = ['products:read', 'products:write', 'inventory:read', 'inventory:write', 'carts:create', 'carts:manage', 'orders:read', 'events:read']
const principal = (storeId, type, permissions) => ({ storeId, actor: { type, id: `${type}-client` }, grants: permissions })
const input = (slug, amount = 2500) => ({
  slug, title: slug, metadata: { editorial: 'Public catalog metadata' },
  variants: [{ title: 'Default', sku: slug, price: { amount, currency: 'USD' } }]
})
const rejects = (promise, code, status) => assert.rejects(promise, error =>
  error instanceof CartBeeError && error.code === code && (!status || error.status === status))
async function waitFor(check, description) {
  const end = Date.now() + 8_000
  while (Date.now() < end) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.fail(`Timed out: ${description}`)
}

test('real HTTP + SDK + PostgreSQL + BroccoliQueue vertical slice', { timeout: 60_000 }, async t => {
  const postgres = await temporaryPostgres()
  const state = await mkdtemp(join(tmpdir(), 'cartbee-queue-'))
  const repo = new PostgresRepository({ connectionString: postgres.connectionString })
  let worker
  let server
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve))
    await worker?.close()
    await repo.close()
    await postgres.close()
    await rm(state, { recursive: true, force: true })
  })
  await repo.migrate()
  await repo.migrate()
  for (const id of ['store-a', 'store-b']) await repo.provisionStore({ id, name: id, currency: 'USD' })
  const errors = []
  const engine = createEngine({
    repository: repo, runtime: nodePrimitives,
    checkoutUrl: checkout => `https://your-existing-site.example/pay/${checkout.id}`
  })
  const handler = createApi({
    engine, digest: nodePrimitives.digest, requestId: nodePrimitives.id,
    authenticate: staticKeyAuth([
      { key: 'public-a', principal: principal('store-a', 'anonymous', ['products:read', 'carts:create']) },
      { key: 'operator-a', principal: principal('store-a', 'operator', grants) },
      { key: 'operator-b', principal: principal('store-b', 'operator', grants) }
    ]),
    cartSecret: cartSecretFactory('test-secret-not-for-production-'.repeat(2)),
    allowedOrigins: ['https://existing-site.example'],
    onError: error => errors.push(error)
  })
  server = createNodeServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${server.address().port}/v1`
  const admin = createCartBee({ endpoint, key: 'operator-a' })
  const otherStore = createCartBee({ endpoint, key: 'operator-b' })
  const shopper = () => createCartBee({ endpoint, key: 'public-a' })
  let initial

  await t.test('external application imports only SDK and completes Product → Cart → Checkout → Order', async () => {
    const product = await admin.products.create(input('shirt'))
    await admin.inventory.set(product.variants[0].id, 10)
    initial = await buyFromExistingApplication({ endpoint, key: 'public-a', slug: 'shirt' })
    assert.equal(initial.order.total, 2500)
    assert.equal(initial.order.paymentStatus, 'pending')
    assert.equal(initial.fetchedCart.status, 'completed')
    assert.deepEqual(initial.fetchedOrder, initial.order)
    assert.equal(initial.checkout.url, `https://your-existing-site.example/pay/${initial.checkout.id}`)
    assert.equal((await admin.inventory.get(product.variants[0].id)).quantity, 9)
    assert.ok(initial.cart.accessToken.length >= 32)
    assert.ok(!JSON.stringify(initial.fetchedCart).includes('token'))
    const persisted = await repo.pool.query('SELECT token_hash FROM cartbee.carts WHERE id=$1', [initial.cart.id])
    assert.notEqual(persisted.rows[0].token_hash, initial.cart.accessToken)
    assert.equal(persisted.rows[0].token_hash, nodePrimitives.digest(initial.cart.accessToken))
  })

  await t.test('raw HTTP, CORS, validation, privilege and tenant isolation', async () => {
    const productId = initial.product.id
    const read = await fetch(`${endpoint}/products/${productId}`, { headers: { authorization: 'Bearer public-a', origin: 'https://existing-site.example' } })
    assert.equal(read.status, 200)
    assert.equal(read.headers.get('access-control-allow-origin'), 'https://existing-site.example')
    assert.equal((await read.json()).id, productId)
    const preflight = await fetch(`${endpoint}/carts`, { method: 'OPTIONS', headers: { origin: 'https://existing-site.example' } })
    assert.equal(preflight.status, 204)
    assert.match(preflight.headers.get('access-control-allow-headers'), /x-cart-token/)
    assert.equal((await fetch(`${endpoint}/products`, { headers: { origin: 'https://evil.example' } })).status, 403)
    assert.equal((await fetch(`${endpoint}/products`)).status, 401)
    await rejects(createCartBee({ endpoint, key: 'bad' }).products.list(), 'unauthorized', 401)
    await rejects(shopper().products.create(input('forbidden')), 'forbidden', 403)
    await rejects(shopper().inventory.set(initial.product.variants[0].id, 100), 'forbidden', 403)
    await rejects(shopper().events.list(), 'forbidden', 403)
    await rejects(otherStore.products.get(productId), 'not_found', 404)
    await rejects(otherStore.inventory.get(initial.product.variants[0].id), 'not_found', 404)
    await rejects(otherStore.orders.get(initial.order.id), 'not_found', 404)
    assert.equal((await otherStore.products.list()).items.length, 0)
    await rejects(shopper().carts.get(initial.cart.id), 'not_found', 404)
    await rejects(shopper().checkout.complete(initial.checkout.id), 'not_found', 404)
    await rejects(shopper().orders.get(initial.order.id), 'not_found', 404)
    const restored = createCartBee({ endpoint, key: 'public-a', cartToken: initial.cart.accessToken })
    assert.equal((await restored.orders.get(initial.order.id)).id, initial.order.id)
    await rejects(admin.products.list({ limit: 1000 }), 'invalid_input')
    await rejects(admin.products.create(input('negative', -1)), 'invalid_input')
    const malformed = await fetch(`${endpoint}/carts`, {
      method: 'POST', headers: { authorization: 'Bearer public-a', 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: '{'
    })
    assert.equal(malformed.status, 400)
    const oversized = await fetch(`${endpoint}/carts`, {
      method: 'POST', headers: { authorization: 'Bearer public-a', 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ padding: 'x'.repeat(66_000) })
    })
    assert.equal(oversized.status, 413)
    const missingKey = await fetch(`${endpoint}/carts`, {
      method: 'POST', headers: { authorization: 'Bearer public-a', 'content-type': 'application/json' }, body: '{}'
    })
    assert.equal(missingKey.status, 400)
  })

  await t.test('idempotency, quantity validation, remove, empty checkout, locked carts', async () => {
    const client = shopper()
    const cartKey = randomUUID()
    const [cart, duplicate] = await Promise.all([
      client.carts.create({ idempotencyKey: cartKey }), client.carts.create({ idempotencyKey: cartKey })
    ])
    assert.deepEqual(cart, duplicate)
    await rejects(client.checkout.create(cart.id), 'conflict', 409)
    const variantId = initial.product.variants[0].id
    for (const quantity of [0, -1, 1.5, 10_001]) {
      await rejects(client.carts.add(cart.id, { variantId, quantity }), 'invalid_input')
    }
    const config = { idempotencyKey: randomUUID() }
    const [added, replayed] = await Promise.all([
      client.carts.add(cart.id, { variantId, quantity: 2 }, config),
      client.carts.add(cart.id, { variantId, quantity: 2 }, config)
    ])
    assert.deepEqual(added, replayed)
    assert.equal((await client.carts.get(cart.id)).items[0].quantity, 2)
    await rejects(client.carts.add(cart.id, { variantId, quantity: 3 }, config), 'conflict')
    assert.equal((await client.carts.remove(cart.id, variantId)).total, 0)
    await client.carts.add(cart.id, { variantId })
    const checkout = await client.checkout.create(cart.id)
    assert.equal((await client.checkout.create(cart.id)).id, checkout.id)
    await rejects(client.carts.remove(cart.id, variantId), 'conflict')
    const orders = await Promise.all([client.checkout.complete(checkout.id), client.checkout.complete(checkout.id)])
    assert.equal(orders[0].id, orders[1].id)
    assert.equal((await admin.inventory.get(variantId)).quantity, 8)
  })

  await t.test('concurrent checkouts cannot oversell', async () => {
    const product = await admin.products.create(input('last-one'))
    const variantId = product.variants[0].id
    await admin.inventory.set(variantId, 1)
    const buyers = await Promise.all([1, 2].map(async () => {
      const client = shopper()
      const cart = await client.carts.create()
      await client.carts.add(cart.id, { variantId })
      return { client, checkout: await client.checkout.create(cart.id) }
    }))
    const results = await Promise.allSettled(buyers.map(b => b.client.checkout.complete(b.checkout.id)))
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
    assert.equal(results.find(r => r.status === 'rejected').reason.code, 'out_of_stock')
    assert.equal((await admin.inventory.get(variantId)).quantity, 0)
  })

  await t.test('failure after an earlier inventory write rolls back stock, events and order', async () => {
    const product = await admin.products.create({
      ...input('rollback'),
      variants: [
        { title: 'A', sku: 'rollback-a', price: { amount: 100, currency: 'USD' } },
        { title: 'B', sku: 'rollback-b', price: { amount: 200, currency: 'USD' } }
      ]
    })
    const variants = [...product.variants].sort((a, b) => a.id.localeCompare(b.id))
    for (const v of variants) await admin.inventory.set(v.id, 1)
    const client = shopper()
    const cart = await client.carts.create()
    for (const v of variants) await client.carts.add(cart.id, { variantId: v.id })
    const checkout = await client.checkout.create(cart.id)
    await admin.inventory.set(variants[1].id, 0)
    const before = (await repo.pool.query('SELECT count(*) FROM cartbee.events')).rows[0].count
    await rejects(client.checkout.complete(checkout.id), 'out_of_stock')
    assert.equal((await admin.inventory.get(variants[0].id)).quantity, 1)
    assert.equal((await client.checkout.get(checkout.id)).status, 'started')
    assert.equal((await repo.pool.query('SELECT count(*) FROM cartbee.events')).rows[0].count, before)
    assert.equal((await repo.pool.query('SELECT count(*) FROM cartbee.orders WHERE checkout_id=$1', [checkout.id])).rows[0].count, '0')
  })

  await t.test('catalog conflict is atomic and public pagination is stable', async () => {
    const count = (await admin.products.list()).items.length
    await rejects(admin.products.create({ ...input('sku-collision'), variants: input('shirt').variants }), 'conflict')
    assert.equal((await admin.products.list()).items.length, count)
    const ids = []
    let cursor
    do {
      const page = await admin.products.list({ limit: 1, cursor })
      ids.push(...page.items.map(p => p.id))
      cursor = page.nextCursor
    } while (cursor)
    assert.equal(new Set(ids).size, count)
    const events = []
    cursor = undefined
    do {
      const page = await admin.events.list({ limit: 3, cursor })
      events.push(...page.items)
      cursor = page.nextCursor
    } while (cursor)
    assert.equal(new Set(events.map(e => e.id)).size, events.length)
    const orderEvent = events.find(e => e.type === 'order.created' && e.payload.orderId === initial.order.id)
    assert.equal(orderEvent.schemaVersion, 1)
    assert.equal(orderEvent.storeId, 'store-a')
    assert.equal(orderEvent.context.actor.type, 'anonymous')
    assert.equal(orderEvent.entity.id, initial.order.id)
    assert.ok(!Number.isNaN(Date.parse(orderEvent.occurredAt)))
    assert.ok(orderEvent.context.requestId)
  })

  await t.test('plugin reacts asynchronously, retry is bounded, custom jobs recover after restart', async () => {
    const observed = new Set()
    const attempts = new Map()
    let pluginContext
    const plugin = definePlugin({
      name: 'receipt-test',
      setup(ctx) {
        pluginContext = ctx
        assert.equal('database' in ctx, false)
        ctx.jobs.register('export', async (data, context) => {
          assert.equal(data.format, 'json')
          assert.ok(context.signal instanceof AbortSignal)
          observed.add(context.idempotencyKey)
        })
        ctx.jobs.register('always-fail', async () => { throw new Error('Deliberate failure') })
        ctx.events.on('order.created', async (event, context) => {
          const count = (attempts.get(event.id) ?? 0) + 1
          attempts.set(event.id, count)
          if (count === 1) throw new Error('Transient external failure')
          observed.add(context.idempotencyKey)
        })
      }
    })
    const runtimeOptions = {
      workspaceRoot: state, outbox: repo, pollMs: 60_000, retryDelayMs: 5, attempts: 3,
      plugins: [{ plugin, storeId: 'store-a', grants: { events: ['order.created'], jobs: ['export', 'always-fail'] } }],
      onError: error => errors.push(error)
    }
    assert.equal(observed.size, 0) // Orders completed before any plugin worker existed.
    worker = await createWorkerRuntime(runtimeOptions)
    await worker.dispatch()
    const expected = (await admin.events.list({ limit: 100 })).items.filter(e => e.type === 'order.created')
    await waitFor(() => expected.every(e => observed.has(e.id)), 'order.created delivery')
    for (const event of expected) assert.equal(attempts.get(event.id), 2)
    const jobs = worker.queue.getJobs()
    assert.ok(jobs.some(job => job.state === 'completed' && job.attemptsMade === 2))
    const failedId = await pluginContext.jobs.enqueue('always-fail', {}, { idempotencyKey: 'bounded-failure' })
    await waitFor(() => worker.queue.getJob(failedId)?.state === 'failed', 'terminal job failure')
    assert.equal(worker.queue.getJob(failedId).attemptsMade, 3)
    assert.match(worker.queue.getJob(failedId).lastError.message, /Deliberate/)
    await assert.rejects(pluginContext.jobs.enqueue('not-granted', {}, { idempotencyKey: 'no' }), { code: 'forbidden' })

    const exportQueue = worker.queue.getQueues().find(q => q.name.endsWith(':job:export')).name
    await worker.queue.pause(exportQueue)
    const exportId = await pluginContext.jobs.enqueue('export', { format: 'json' }, { idempotencyKey: 'export-1' })
    assert.equal(worker.queue.getJob(exportId).state, 'waiting')
    await worker.close()
    worker = undefined
    worker = await createWorkerRuntime(runtimeOptions)
    assert.equal(worker.queue.getJob(exportId).state, 'waiting')
    await worker.queue.resume(exportQueue)
    await waitFor(() => worker.queue.getJob(exportId).state === 'completed', 'persisted job restart')
    assert.ok(observed.has('export-1'))
    assert.equal(await pluginContext.jobs.enqueue('export', { format: 'json' }, { idempotencyKey: 'export-1' }), exportId)
  })

  await t.test('outbox acknowledgement failure replays safely without duplicating retained jobs', async () => {
    await worker.close()
    worker = undefined
    const event = (await admin.events.list({ limit: 100 })).items.find(e => e.type === 'order.created')
    let fail = true
    let acknowledged = false
    let calls = 0
    worker = await createWorkerRuntime({
      workspaceRoot: join(state, 'relay'),
      outbox: {
        pending: async () => acknowledged ? [] : [event],
        dispatched: async () => { if (fail) throw new Error('Ack unavailable'); acknowledged = true }
      },
      pollMs: 60_000,
      plugins: [{
        storeId: 'store-a', grants: { events: ['order.created'] },
        plugin: definePlugin({ name: 'relay', setup(ctx) { ctx.events.on('order.created', async () => { calls++ }) } })
      }]
    })
    await assert.rejects(worker.dispatch(), /Ack unavailable/)
    await waitFor(() => worker.queue.getJobs().some(j => j.state === 'completed'), 'relay completion')
    fail = false
    await worker.dispatch()
    assert.equal(worker.queue.getJobs().length, 1)
    assert.equal(calls, 1)
    assert.equal(acknowledged, true)
  })

  await t.test('plugin grants are enforced at registration', async () => {
    await assert.rejects(createWorkerRuntime({
      workspaceRoot: join(state, 'denied'), outbox: repo,
      plugins: [{
        storeId: 'store-a', grants: {},
        plugin: definePlugin({ name: 'denied', setup(ctx) { ctx.events.on('order.created', async () => {}) } })
      }]
    }), { code: 'forbidden' })
  })
  assert.deepEqual(errors, [])
})