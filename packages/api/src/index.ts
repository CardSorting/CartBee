import { CommerceError, ensure, object, text } from '@cartbee/domain'
import type { Actor, Authority, Grant, ContentStatus, OrderState, ProductStatus } from '@cartbee/domain'
import type { CommerceEngine } from '@cartbee/core'

export interface Principal { storeId: string; actor: Actor; grants: readonly Grant[] }
export interface ApiOptions {
  engine: CommerceEngine
  authenticate(key: string): Promise<Principal | undefined>
  /** HMAC-derived secret makes cart creation retryable without persisting a plaintext capability. */
  cartSecret(principal: Principal, idempotencyKey: string): string
  digest(secret: string): string
  requestId(): string
  allowedOrigins?: readonly string[]
  onError?: (error: unknown, requestId: string) => void
}

async function rawBody(request: Request): Promise<Uint8Array> {
  const reader = request.body?.getReader()
  ensure(reader, 'invalid_input', 'JSON body required')
  let bytes = 0
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 65_536) {
        await reader.cancel()
        throw new CommerceError('invalid_input', 'Request body exceeds 64 KiB', 413)
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const buffer = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length }
  return buffer
}
async function body(request: Request): Promise<Record<string, unknown>> {
  ensure(request.headers.get('content-type')?.split(';')[0] === 'application/json',
    'invalid_input', 'Content-Type must be application/json', 415)
  const buffer = await rawBody(request)
  try { return object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer))) }
  catch (error) {
    if (error instanceof CommerceError) throw error
    throw new CommerceError('invalid_input', 'Malformed JSON body', 400)
  }
}

/** Ordinary HTTP. Mount this handler in Next, a Node server, or another Fetch-compatible host. */
export function createApi(options: ApiOptions): (request: Request) => Promise<Response> {
  return async request => {
    const requestId = options.requestId()
    const headers = new Headers({
      'content-type': 'application/json', 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff', 'x-request-id': requestId, vary: 'Origin'
    })
    const respond = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), { status, headers })
    try {
      const origin = request.headers.get('origin')
      if (origin) {
        ensure(options.allowedOrigins?.includes(origin), 'forbidden', 'Origin not allowed', 403)
        headers.set('access-control-allow-origin', origin)
        headers.set('access-control-expose-headers', 'x-request-id')
      }
      if (request.method === 'OPTIONS') {
        headers.set('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS')
        headers.set('access-control-allow-headers', 'authorization, content-type, idempotency-key, x-cart-token')
        return new Response(null, { status: 204, headers })
      }
      const url = new URL(request.url)
      let path: string[]
      try { path = url.pathname.split('/').filter(Boolean).map(decodeURIComponent) }
      catch { throw new CommerceError('invalid_input', 'Malformed URL encoding', 400) }
      ensure(path.shift() === 'v1', 'not_found', 'Unknown API version', 404)
      const [resource, id, action, itemId] = path
      if (resource === 'providers' && path.length === 4 && itemId === 'callback' && request.method === 'POST') {
        return respond(await options.engine.callbacks.receive(id!,action!,{ body: await rawBody(request), headers: Object.fromEntries(request.headers) }))
      }
      const bearer = request.headers.get('authorization')
      ensure(bearer !== null && bearer.startsWith('Bearer '), 'unauthorized', 'Bearer API key required', 401)
      const principal = await options.authenticate(bearer.slice(7))
      ensure(principal, 'unauthorized', 'Invalid API key', 401)
      const cartToken = request.headers.get('x-cart-token')
      const authority: Authority = {
        ...principal, requestId, ...(cartToken ? { cartTokenHash: options.digest(cartToken) } : {})
      }
      const method = request.method
      const key = () => text(request.headers.get('idempotency-key'), 'Idempotency-Key', 128)
      const page = () => ({
        ...(url.searchParams.has('limit') ? { limit: Number(url.searchParams.get('limit')) } : {}),
        ...(url.searchParams.has('cursor') ? { cursor: url.searchParams.get('cursor')! } : {})
      })
      const engine = options.engine
      if (resource === 'products') {
        if (path.length === 1) {
          if (method === 'GET') {
            return respond(await engine.products.list(authority, {
              ...page(),
              status: (url.searchParams.get('status') as ProductStatus) || undefined,
              search: url.searchParams.get('search') || undefined
            }))
          }
          if (method === 'POST') return respond(await engine.products.create(authority, await body(request), key()), 201)
        }
        if (path.length === 2) {
          if (method === 'GET') return respond(await engine.products.get(authority, id!))
          if (method === 'PUT') return respond(await engine.products.update(authority, id!, await body(request), key()))
        }
        if (path.length === 3 && method === 'POST') {
          if (action === 'archive') return respond(await engine.products.archive(authority, id!, key()))
          if (action === 'unarchive') return respond(await engine.products.unarchive(authority, id!, key()))
        }
      }
      if (resource === 'inventory') {
        if (path.length === 2 && id === 'reservations' && method === 'GET') {
          return respond(await engine.inventory.reservations(authority))
        }
        if (path.length === 2) {
          if (method === 'GET') return respond(await engine.inventory.get(authority, id!))
          if (method === 'PUT') return respond(await engine.inventory.set(authority, id!, (await body(request)).quantity, key()))
        }
        if (path.length === 3 && action === 'adjust' && method === 'POST') {
          return respond(await engine.inventory.adjust(authority, id!, await body(request), key()))
        }
      }
      if (resource === 'carts') {
        if (path.length === 1 && method === 'POST') {
          await body(request)
          const idempotencyKey = key()
          const accessToken = options.cartSecret(principal, idempotencyKey)
          const cart = await engine.carts.create(authority, options.digest(accessToken), idempotencyKey)
          return respond({ ...cart, accessToken }, 201)
        }
        if (path.length === 2 && method === 'GET') return respond(await engine.carts.get(authority, id!))
        if (path.length === 3 && action === 'items' && method === 'POST') {
          return respond(await engine.carts.add(authority, id!, await body(request), key()))
        }
        if (path.length === 4 && action === 'items' && method === 'DELETE') {
          return respond(await engine.carts.remove(authority, id!, itemId!, key()))
        }
      }
      if (resource === 'checkout') {
        if (path.length === 1 && method === 'POST') {
          return respond(await engine.checkout.create(authority, text((await body(request)).cartId, 'cartId'), key()), 201)
        }
        if (path.length === 2 && method === 'GET') return respond(await engine.checkout.get(authority, id!))
        if (path.length === 3 && action === 'pay' && method === 'POST') {
          return respond(await engine.checkout.pay(authority,id!,await body(request),key()),201)
        }
        if (path.length === 3 && action === 'complete' && method === 'POST') {
          await body(request)
          return respond(await engine.checkout.complete(authority, id!, key()), 201)
        }
      }
      if (resource === 'orders') {
        if (path.length === 1 && method === 'GET') {
          return respond(await engine.orders.list(authority, {
            ...page(),
            status: (url.searchParams.get('status') as OrderState) || undefined
          }))
        }
        if (path.length === 2 && method === 'GET') {
          return respond(await engine.orders.get(authority, id!))
        }
        if (path.length === 3 && method === 'POST') {
          await body(request)
          if (action === 'cancel') return respond(await engine.orders.cancel(authority,id!,key()))
          if (action === 'fulfillments') return respond(await engine.fulfillments.request(authority,id!,key()),201)
        }
      }
      if (resource === 'payments') {
        if (path.length === 2 && method === 'GET') return respond(await engine.payments.get(authority,id!))
        if (path.length === 3 && method === 'POST') {
          await body(request); key()
          if (action === 'capture') return respond(await engine.payments.capture(authority,id!,key()))
          if (action === 'reconcile') return respond(await engine.payments.reconcile(authority,id!))
        }
      }
      if (resource === 'refunds') {
        if (path.length === 1 && method === 'POST') return respond(await engine.refunds.create(authority,await body(request),key()),201)
        if (path.length === 2 && method === 'GET') return respond(await engine.refunds.get(authority,id!))
        if (path.length === 3 && action === 'reconcile' && method === 'POST') {
          await body(request); key(); return respond(await engine.refunds.reconcile(authority,id!))
        }
      }
      if (resource === 'fulfillments') {
        if (path.length === 2 && method === 'GET') return respond(await engine.fulfillments.get(authority,id!))
        if (path.length === 3 && method === 'POST') {
          const input = await body(request)
          if (action === 'begin') return respond(await engine.fulfillments.begin(authority,id!,key()))
          if (action === 'resolve') return respond(await engine.fulfillments.resolve(authority,id!,input,key()))
          if (action === 'cancel') return respond(await engine.fulfillments.cancel(authority,id!,key()))
        }
      }
      if (resource === 'events' && path.length === 1 && method === 'GET') {
        return respond(await engine.events.list(authority, page()))
      }
      if (resource === 'operations' && path.length === 1 && method === 'GET') {
        return respond(await engine.operations.list(authority))
      }
      if (resource === 'plugins' && path.length === 1 && method === 'GET') {
        return respond(await engine.plugins.list(authority))
      }
      if (resource === 'settings' && path.length === 1) {
        if (method === 'GET') return respond(await engine.settings.get(authority))
        if (method === 'PUT') return respond(await engine.settings.update(authority, await body(request), key()))
      }
      if (resource === 'content') {
        if (path.length === 1) {
          if (method === 'GET') {
            return respond(await engine.content.list(authority, {
              ...page(),
              type: url.searchParams.get('type') || undefined,
              status: (url.searchParams.get('status') as ContentStatus) || undefined
            }))
          }
          if (method === 'POST') return respond(await engine.content.create(authority, await body(request), key()), 201)
        }
        if (path.length === 2) {
          if (method === 'GET') return respond(await engine.content.get(authority, id!))
          if (method === 'PUT') return respond(await engine.content.update(authority, id!, await body(request), key()))
        }
        if (path.length === 3 && method === 'POST') {
          if (action === 'publish') return respond(await engine.content.publish(authority, id!, key()))
          if (action === 'archive') return respond(await engine.content.archive(authority, id!, key()))
        }
        if (path.length === 4 && id === 'by-slug' && method === 'GET') {
          return respond(await engine.content.getBySlug(authority, action!, itemId!))
        }
      }
      throw new CommerceError('not_found', 'Endpoint not found', 404)
    } catch (error) {
      if (error instanceof CommerceError) return respond({ error: { code: error.code, message: error.message, requestId } }, error.status)
      options.onError?.(error, requestId)
      return respond({ error: { code: 'internal_error', message: 'Internal server error', requestId } }, 500)
    }
  }
}