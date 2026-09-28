import { testPaymentPlugin } from '@cartbee/payment-test'
import { createApi } from '@cartbee/api'
import { cartSecretFactory, nodePrimitives, staticKeyAuth } from '@cartbee/api/node'
import { createEngine, createPaymentRegistry } from '@cartbee/core'
import { PostgresRepository } from '@cartbee/database'
import { createWorkerRuntime } from '@cartbee/queue'
import { definePlugin } from '@cartbee/plugin-sdk'
import { resolve } from 'node:path'

const runtimeKey = Symbol.for('cartbee.server.runtime')
function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required; see .env.example`)
  return value
}

async function start() {
  const storeId = required('CARTBEE_STORE_ID')
  const publicKey = required('CARTBEE_PUBLIC_KEY')
  const operatorKey = required('CARTBEE_OPERATOR_KEY')
  if (operatorKey.length < 32 || operatorKey === publicKey) throw new Error('Use a distinct, random operator key of at least 32 characters')
  const cartSecret = cartSecretFactory(required('CART_TOKEN_SECRET'))
  const repo = new PostgresRepository({ connectionString: required('DATABASE_URL') })
  const providers = createPaymentRegistry()
  const state = resolve(process.env.CARTBEE_STATE_DIR ?? '../../.state/queue')
  const pluginConfigs = [
    ...(process.env.CARTBEE_TEST_PAYMENT === 'true' ? [{
      name: 'payment-test', storeId, status: 'active', grants: { payments: ['test'] }
    }] : []),
    { name: 'order-log', storeId, status: 'active', grants: { events: ['order.created'] } }
  ]
  const engine = createEngine({
    repository: repo, runtime: nodePrimitives, providers,
    plugins: pluginConfigs,
    ...(process.env.CHECKOUT_BASE_URL ? {
      checkoutUrl: checkout => {
        const url = new URL(process.env.CHECKOUT_BASE_URL)
        if (!['https:', 'http:'].includes(url.protocol)) throw new Error('CHECKOUT_BASE_URL must be HTTP(S)')
        url.searchParams.set('checkout', checkout.id)
        return url.href
      }
    } : {})
  })
  let worker
  try {
    // Provisioning/migration is explicit, not an HTTP request side effect.
    await repo.pool.query('SELECT id FROM cartbee.stores WHERE id=$1', [storeId]).then(result => {
      if (!result.rowCount) throw new Error('Store missing; run npm run db:migrate')
    })
    worker = await createWorkerRuntime({
      workspaceRoot: state,
      outbox: repo, providers, recovery: engine.recovery, fulfillments: engine.fulfillments,
      plugins: [
        ...(process.env.CARTBEE_TEST_PAYMENT === 'true' ? [{ storeId, grants: { payments: ['test'] },
          plugin: testPaymentPlugin({ callbackSecret: required('CARTBEE_TEST_CALLBACK_SECRET'), workspaceRoot: resolve(state,'test-provider') }) }] : []),
        {
        storeId, grants: { events: ['order.created'] },
        plugin: definePlugin({
          name: 'order-log',
          setup(ctx) {
            ctx.events.on('order.created', async event => {
              // Demonstration only: logs may repeat under at-least-once delivery.
              console.info(JSON.stringify({ eventId: event.id, type: event.type, orderId: event.payload.orderId }))
            })
          }
        })
      }]
    })
    const handler = createApi({
      engine, cartSecret, digest: nodePrimitives.digest, requestId: nodePrimitives.id,
      allowedOrigins: (process.env.CARTBEE_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean),
      authenticate: staticKeyAuth([
        { key: publicKey, principal: { storeId, actor: { type: 'anonymous', id: 'storefront' }, grants: ['products:read', 'carts:create', 'content:read'] } },
        { key: operatorKey, principal: {
          storeId, actor: { type: 'operator', id: 'operator-key' },
          grants: [
            'products:read', 'products:write', 'inventory:read', 'inventory:write',
            'carts:create', 'carts:manage', 'orders:read', 'orders:cancel', 'events:read',
            'payments:read', 'payments:write', 'refunds:read', 'refunds:write',
            'fulfillments:read', 'fulfillments:write',
            'content:read', 'content:write', 'settings:read', 'settings:write',
            'operations:read', 'plugins:read'
          ]
        } }
      ]),
      onError: (error, requestId) => console.error('[cartbee request]', requestId, error)
    })
    return { handler, async close() { await worker.close(); await repo.close() } }
  } catch (error) {
    await worker?.close()
    await repo.close()
    throw error
  }
}

/** Survives Next development module reloads without opening a second queue owner. */
export function getRuntime() {
  if (!globalThis[runtimeKey]) globalThis[runtimeKey] = start()
  return globalThis[runtimeKey]
}