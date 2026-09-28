import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { Readable } from 'node:stream'
import { createServer } from 'node:http'
import type { Principal } from './index.js'

export const nodePrimitives = {
  id: randomUUID,
  now: () => new Date().toISOString(),
  digest: (value: string) => createHash('sha256').update(value).digest('hex')
}
export function staticKeyAuth(keys: readonly { key: string; principal: Principal }[]) {
  const entries = keys.map(entry => ({ hash: createHash('sha256').update(entry.key).digest(), principal: entry.principal }))
  return async (key: string): Promise<Principal | undefined> => {
    const hash = createHash('sha256').update(key).digest()
    return entries.find(entry => timingSafeEqual(hash, entry.hash))?.principal
  }
}
export function cartSecretFactory(secret: string) {
  if (secret.length < 32) throw new Error('CART_TOKEN_SECRET must contain at least 32 characters')
  return (principal: Principal, key: string) => createHmac('sha256', secret)
    .update(JSON.stringify([principal.storeId, principal.actor, key])).digest('base64url')
}
/** Optional Node host used by integration tests and non-Next deployments. */
export function createNodeServer(handler: (request: Request) => Promise<Response>) {
  return createServer(async (incoming, outgoing) => {
    try {
      const headers = new Headers()
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
      }
      const init: RequestInit & { duplex?: 'half' } = { method: incoming.method, headers }
      if (!['GET', 'HEAD'].includes(incoming.method ?? 'GET')) {
        init.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>
        init.duplex = 'half'
      }
      const response = await handler(new Request(`http://localhost${incoming.url}`, init))
      outgoing.writeHead(response.status, Object.fromEntries(response.headers))
      outgoing.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      outgoing.writeHead(500, { 'content-type': 'application/json' })
      outgoing.end(JSON.stringify({ error: { code: 'internal_error', message: 'Request failed' } }))
    }
  })
}