import { commerceLifecycle, createPaymentRegistry } from './commerce.js'
export { createPaymentRegistry } from './commerce.js'
import {
  assertOpen, canonicalJson, cartTotal, ensure, integer, lineTotal, metadata, object, pagination, productInput,
  requireGrant, text, updateProductInput, contentInput, updateContentInput
} from '@cartbee/domain'
import type {
  Authority, Cart, Checkout, CommerceRepository, CommerceTransaction, DomainEvent,
  EventPayloads, EventType, Json, ListOptions, Order, Product, RuntimePrimitives, StoredCart, PaymentProviders,
  ProductListOptions, OrderListOptions, ContentEntry, ContentListOptions, StoreSettings, PluginInfo
} from '@cartbee/domain'

export interface EngineOptions {
  repository: CommerceRepository
  runtime: RuntimePrimitives
  providers?: PaymentProviders
  plugins?: readonly PluginInfo[]
  reservationMs?: number
  operationTimeoutMs?: number
  reconcileDelayMs?: number
  checkoutUrl?: (checkout: Checkout) => string
}

/** Commerce capabilities. Neither HTTP nor SQL is required by this package. */
export function createEngine(options: EngineOptions) {
  const { repository, runtime, checkoutUrl, providers = createPaymentRegistry(), reservationMs = 900_000, operationTimeoutMs = 10_000, reconcileDelayMs = 30_000 } = options
  const transact = <T>(a: Authority, work: (tx: CommerceTransaction) => Promise<T>) =>
    repository.transaction(a.storeId, work)

  async function emit<K extends EventType>(
    tx: CommerceTransaction, a: Authority, type: K,
    entity: DomainEvent['entity'], payload: EventPayloads[K]
  ) {
    await tx.events.append({
      id: runtime.id(), type, schemaVersion: 1, occurredAt: runtime.now(), storeId: a.storeId,
      context: { actor: a.actor, requestId: a.requestId }, entity, payload
    } as DomainEvent)
  }

  async function mutate<T>(
    a: Authority, operation: string, key: string, input: unknown,
    work: (tx: CommerceTransaction) => Promise<T>
  ): Promise<T> {
    text(key, 'Idempotency-Key', 128)
    // Keys are scoped to actor, cart credential and operation; never accept a client-supplied actor.
    const scope = runtime.digest(JSON.stringify([a.actor, [...a.grants].sort(), a.cartTokenHash ?? '', operation, key]))
    const fingerprint = runtime.digest(canonicalJson(input))
    return transact(a, async tx => {
      const previous = await tx.idempotency.get(scope)
      if (previous) {
        ensure(previous.fingerprint === fingerprint, 'conflict', 'Idempotency key reused with different input', 409)
        return previous.result as T
      }
      const result = await work(tx)
      await tx.idempotency.put(scope, { fingerprint, result: result as Json })
      return result
    })
  }

  async function ownedCart(tx: CommerceTransaction, a: Authority, id: string): Promise<StoredCart> {
    const stored = await tx.carts.get(text(id, 'cartId'))
    // Do not distinguish unknown from another shopper's cart.
    ensure(stored && (a.grants.includes('carts:manage') ||
      (a.cartTokenHash && a.cartTokenHash === stored.tokenHash)), 'not_found', 'Cart not found', 404)
    return stored
  }
  async function ownedCheckout(tx: CommerceTransaction, a: Authority, id: string): Promise<Checkout> {
    const checkout = await tx.checkout.get(text(id, 'checkoutId'))
    ensure(checkout, 'not_found', 'Checkout not found', 404)
    await ownedCart(tx, a, checkout.cartId)
    return checkout
  }
  async function ownedOrder(tx: CommerceTransaction, a: Authority, id: string): Promise<Order> {
    const order = await tx.orders.get(text(id,'orderId'))
    ensure(order,'not_found','Order not found',404)
    if (!a.grants.includes('orders:read')) await ownedCart(tx,a,order.cartId)
    return order
  }
  const lifecycle = commerceLifecycle({ repository, runtime, providers, reservationMs, operationTimeoutMs,
    reconcileDelayMs, emit, mutate, ownedCheckout, ownedOrder })
  const presentCheckout = (checkout: Checkout): Checkout =>
    checkoutUrl ? { ...checkout, url: checkoutUrl(checkout) } : checkout

  const products = {
    list(a: Authority, options?: ProductListOptions) {
      requireGrant(a, 'products:read')
      const page = pagination(options)
      return transact(a, async tx => {
        const rows = await tx.products.list({ ...page, limit: page.limit + 1, status: options?.status, search: options?.search })
        const items = rows.slice(0, page.limit)
        return { items, nextCursor: rows.length > page.limit ? items.at(-1)!.id : null }
      })
    },
    get(a: Authority, id: string) {
      requireGrant(a, 'products:read')
      return transact(a, async tx => {
        const product = await tx.products.get(text(id, 'product'))
        ensure(product, 'not_found', 'Product not found', 404)
        return product
      })
    },
    create(a: Authority, input: unknown, key: string) {
      requireGrant(a, 'products:write')
      return mutate(a, 'products.create', key, input, async tx => {
        const valid = productInput(input, tx.store.currency)
        const id = runtime.id()
        const now = runtime.now()
        const product: Product = {
          id, slug: valid.slug, title: valid.title, description: valid.description ?? '',
          status: valid.status ?? 'active', metadata: valid.metadata ?? {},
          variants: valid.variants.map(v => ({ ...v, id: runtime.id(), productId: id, metadata: v.metadata ?? {} })),
          createdAt: now, updatedAt: now
        }
        await tx.products.insert(product)
        await emit(tx, a, 'product.created', { type: 'product', id }, { productId: id })
        return product
      })
    },
    update(a: Authority, id: string, input: unknown, key: string) {
      requireGrant(a, 'products:write')
      return mutate(a, `products.update:${id}`, key, input, async tx => {
        const valid = updateProductInput(input, tx.store.currency)
        const existing = await tx.products.get(text(id, 'product'))
        ensure(existing, 'not_found', 'Product not found', 404)
        const updated: Product = {
          ...existing,
          slug: valid.slug ?? existing.slug,
          title: valid.title ?? existing.title,
          description: valid.description !== undefined ? valid.description : existing.description,
          status: valid.status ?? existing.status,
          metadata: valid.metadata ? { ...existing.metadata, ...valid.metadata } : existing.metadata,
          variants: valid.variants ? valid.variants.map(v => ({
            id: v.id ?? runtime.id(),
            productId: id,
            title: v.title,
            sku: v.sku,
            price: v.price,
            metadata: v.metadata ?? {}
          })) : existing.variants,
          updatedAt: runtime.now()
        }
        await tx.products.update(updated)
        await emit(tx, a, 'product.updated', { type: 'product', id }, { productId: id })
        return updated
      })
    },
    archive(a: Authority, id: string, key: string) {
      requireGrant(a, 'products:write')
      return mutate(a, `products.archive:${id}`, key, null, async tx => {
        const existing = await tx.products.get(text(id, 'product'))
        ensure(existing, 'not_found', 'Product not found', 404)
        const updated: Product = { ...existing, status: 'archived', updatedAt: runtime.now() }
        await tx.products.update(updated)
        await emit(tx, a, 'product.archived', { type: 'product', id }, { productId: id })
        return updated
      })
    },
    unarchive(a: Authority, id: string, key: string) {
      requireGrant(a, 'products:write')
      return mutate(a, `products.unarchive:${id}`, key, null, async tx => {
        const existing = await tx.products.get(text(id, 'product'))
        ensure(existing, 'not_found', 'Product not found', 404)
        const updated: Product = { ...existing, status: 'active', updatedAt: runtime.now() }
        await tx.products.update(updated)
        await emit(tx, a, 'product.updated', { type: 'product', id }, { productId: id })
        return updated
      })
    }
  }

  const inventory = {
    get(a: Authority, variantId: string) {
      requireGrant(a, 'inventory:read')
      return transact(a, async tx => {
        const item = await tx.inventory.get(text(variantId, 'variantId'))
        ensure(item, 'not_found', 'Inventory item not found', 404)
        return item
      })
    },
    set(a: Authority, variantId: string, quantity: unknown, key: string) {
      requireGrant(a, 'inventory:write')
      text(variantId, 'variantId')
      const count = integer(quantity, 'quantity')
      return mutate(a, `inventory.set:${variantId}`, key, count, async tx => {
        ensure(await tx.products.variant(variantId), 'not_found', 'Variant not found', 404)
        const item = { variantId, quantity: count }
        await tx.inventory.set(item)
        await emit(tx, a, 'inventory.changed', { type: 'inventory', id: variantId }, item)
        return item
      })
    },
    adjust(a: Authority, variantId: string, input: unknown, key: string) {
      requireGrant(a, 'inventory:write')
      text(variantId, 'variantId')
      const body = object(input, 'adjustment')
      return mutate(a, `inventory.adjust:${variantId}`, key, input, async tx => {
        const current = await tx.inventory.get(variantId)
        ensure(current, 'not_found', 'Variant not found', 404)
        let nextQuantity = current.quantity
        if (body.quantity !== undefined) {
          nextQuantity = integer(body.quantity, 'quantity')
        } else if (body.delta !== undefined) {
          const delta = integer(body.delta, 'delta', -1_000_000, 1_000_000)
          nextQuantity = integer(current.quantity + delta, 'resulting quantity', 0)
        } else {
          ensure(false, 'invalid_input', 'Specify delta or quantity')
        }
        const updated = { variantId, quantity: nextQuantity }
        await tx.inventory.set(updated)
        await emit(tx, a, 'inventory.changed', { type: 'inventory', id: variantId }, updated)
        return updated
      })
    },
    reservations(a: Authority, limit?: number) {
      requireGrant(a, 'inventory:read')
      return transact(a, async tx => tx.reservations.active(limit))
    }
  }

  const carts = {
    create(a: Authority, tokenHash: string, key: string) {
      requireGrant(a, 'carts:create')
      text(tokenHash, 'cart credential hash')
      return mutate(a, 'carts.create', key, tokenHash, async tx => {
        const cart: Cart = { id: runtime.id(), status: 'open', currency: tx.store.currency, items: [], total: 0 }
        await tx.carts.save({ cart, tokenHash })
        await emit(tx, a, 'cart.created', { type: 'cart', id: cart.id }, { cartId: cart.id })
        return cart
      })
    },
    get(a: Authority, id: string) {
      return transact(a, async tx => (await ownedCart(tx, a, id)).cart)
    },
    add(a: Authority, id: string, input: unknown, key: string) {
      const body = object(input)
      const variantId = text(body.variantId, 'variantId')
      const quantity = integer(body.quantity ?? 1, 'quantity', 1, 10_000)
      return mutate(a, `carts.add:${id}`, key, { variantId, quantity }, async tx => {
        const stored = await ownedCart(tx, a, id)
        assertOpen(stored.cart)
        const found = await tx.products.variant(variantId)
        ensure(found, 'not_found', 'Variant not found', 404)
        const { product, variant } = found
        const existing = stored.cart.items.find(line => line.variantId === variantId)
        const count = integer((existing?.quantity ?? 0) + quantity, 'combined quantity', 1, 10_000)
        const stock = await tx.inventory.get(variantId)
        ensure(stock && stock.quantity >= count, 'out_of_stock', 'Not enough inventory', 409)
        ensure(existing || stored.cart.items.length < 100, 'invalid_input', 'Cart supports at most 100 distinct variants')
        const line = {
          variantId, productTitle: product.title, variantTitle: variant.title, sku: variant.sku,
          quantity: count, unitPrice: variant.price, total: lineTotal(variant.price.amount, count)
        }
        stored.cart.items = [...stored.cart.items.filter(item => item.variantId !== variantId), line]
        stored.cart.total = cartTotal(stored.cart.items)
        await tx.carts.save(stored)
        await emit(tx, a, 'cart.updated', { type: 'cart', id }, { cartId: id })
        return stored.cart
      })
    },
    remove(a: Authority, id: string, variantId: string, key: string) {
      text(variantId, 'variantId')
      return mutate(a, `carts.remove:${id}`, key, variantId, async tx => {
        const stored = await ownedCart(tx, a, id)
        assertOpen(stored.cart)
        stored.cart.items = stored.cart.items.filter(item => item.variantId !== variantId)
        stored.cart.total = cartTotal(stored.cart.items)
        await tx.carts.save(stored)
        await emit(tx, a, 'cart.updated', { type: 'cart', id }, { cartId: id })
        return stored.cart
      })
    }
  }

  const checkout = {
    async create(a: Authority, cartId: string, key: string) {
      text(cartId, 'cartId')
      const result = await mutate(a, 'checkout.create', key, cartId, async tx => {
        const stored = await ownedCart(tx, a, cartId)
        const existing = await tx.checkout.forCart(cartId)
        if (existing) return existing
        assertOpen(stored.cart)
        ensure(stored.cart.items.length, 'conflict', 'Cannot check out an empty cart', 409)
        // Reprice from the catalog, not from client input or an old cart quote.
        for (const line of stored.cart.items) {
          const found = await tx.products.variant(line.variantId)
          ensure(found, 'conflict', 'A cart variant is no longer available', 409)
          const stock = await tx.inventory.get(line.variantId)
          ensure(stock && stock.quantity >= line.quantity, 'out_of_stock', 'Not enough inventory', 409)
          line.unitPrice = found.variant.price
          line.total = lineTotal(line.unitPrice.amount, line.quantity)
        }
        stored.cart.total = cartTotal(stored.cart.items)
        stored.cart.status = 'checkout'
        const result: Checkout = {
          id: runtime.id(), cartId, status: 'started', currency: stored.cart.currency,
          items: stored.cart.items, total: stored.cart.total
        }
        await tx.carts.save(stored)
        await tx.checkout.save(result)
        await emit(tx, a, 'checkout.created', { type: 'checkout', id: result.id }, { checkoutId: result.id, cartId })
        return result
      })
      return presentCheckout(result)
    },
    get(a: Authority, id: string) {
      return transact(a, async tx => presentCheckout(await ownedCheckout(tx, a, id)))
    },
    complete(a: Authority, id: string, key: string) {
      return mutate(a, `checkout.complete:${id}`, key, null, async tx => {
        const session = await ownedCheckout(tx, a, id)
        const existing = await tx.orders.forCheckout(id)
        if (existing) return existing
        ensure(session.status === 'started', 'conflict', 'Checkout cannot be completed', 409)
        const order: Order = {
          id: runtime.id(), checkoutId: id, cartId: session.cartId, status: 'open',
          paymentStatus: 'pending', paymentId: null, fulfillmentId: null, currency: session.currency, items: session.items,
          total: session.total, createdAt: runtime.now()
        }
        await tx.orders.insert(order)
        await lifecycle.reserve(tx,a,order)
        session.status = 'completed'
        await tx.checkout.save(session)
        const stored = await ownedCart(tx, a, session.cartId)
        stored.cart.status = 'completed'
        await tx.carts.save(stored)
        await emit(tx, a, 'order.created', { type: 'order', id: order.id }, {
          orderId: order.id, checkoutId: id, total: order.total, currency: order.currency
        })
        await emit(tx, a, 'checkout.completed', { type: 'checkout', id }, { checkoutId: id, orderId: order.id })
        return order
      })
    }
  }

  const orders = {
    ...lifecycle.orders,
    get: (a: Authority, id: string) => transact(a, tx => ownedOrder(tx, a, id)),
    list(a: Authority, options?: OrderListOptions) {
      requireGrant(a, 'orders:read')
      const page = pagination(options)
      return transact(a, async tx => {
        const rows = await tx.orders.list({ ...page, limit: page.limit + 1, status: options?.status })
        const items = rows.slice(0, page.limit)
        return { items, nextCursor: rows.length > page.limit ? items.at(-1)!.id : null }
      })
    }
  }
  const events = {
    list(a: Authority, options?: ListOptions) {
      requireGrant(a, 'events:read')
      return transact(a, tx => tx.events.list(pagination(options)))
    }
  }

  const content = {
    list(a: Authority, options?: ContentListOptions) {
      requireGrant(a, 'content:read')
      const page = pagination(options)
      const isPublic = a.actor.type === 'anonymous' || a.actor.type === 'customer'
      const statusFilter = isPublic ? 'published' : options?.status
      return transact(a, async tx => {
        const rows = await tx.content.list({ ...page, limit: page.limit + 1, type: options?.type, status: statusFilter })
        const items = rows.slice(0, page.limit)
        return { items, nextCursor: rows.length > page.limit ? items.at(-1)!.id : null }
      })
    },
    get(a: Authority, id: string) {
      requireGrant(a, 'content:read')
      return transact(a, async tx => {
        const entry = await tx.content.get(text(id, 'contentId'))
        ensure(entry, 'not_found', 'Content entry not found', 404)
        if (a.actor.type === 'anonymous' || a.actor.type === 'customer') {
          ensure(entry.status === 'published', 'not_found', 'Content entry not found', 404)
        }
        return entry
      })
    },
    getBySlug(a: Authority, type: string, slug: string) {
      requireGrant(a, 'content:read')
      return transact(a, async tx => {
        const entry = await tx.content.getBySlug(text(type, 'type'), text(slug, 'slug'))
        ensure(entry, 'not_found', 'Content entry not found', 404)
        if (a.actor.type === 'anonymous' || a.actor.type === 'customer') {
          ensure(entry.status === 'published', 'not_found', 'Content entry not found', 404)
        }
        return entry
      })
    },
    create(a: Authority, input: unknown, key: string) {
      requireGrant(a, 'content:write')
      return mutate(a, 'content.create', key, input, async tx => {
        const valid = contentInput(input)
        const id = runtime.id()
        const now = runtime.now()
        const entry: ContentEntry = {
          id, storeId: a.storeId, type: valid.type, slug: valid.slug, status: valid.status ?? 'draft',
          data: valid.data ?? {}, metadata: valid.metadata ?? {}, createdAt: now, updatedAt: now
        }
        await tx.content.save(entry)
        await emit(tx, a, 'content.created', { type: 'content', id }, { contentId: id, type: entry.type, slug: entry.slug })
        return entry
      })
    },
    update(a: Authority, id: string, input: unknown, key: string) {
      requireGrant(a, 'content:write')
      return mutate(a, `content.update:${id}`, key, input, async tx => {
        const valid = updateContentInput(input)
        const existing = await tx.content.get(text(id, 'contentId'))
        ensure(existing, 'not_found', 'Content entry not found', 404)
        const updated: ContentEntry = {
          ...existing,
          slug: valid.slug ?? existing.slug,
          status: valid.status ?? existing.status,
          data: valid.data ? { ...existing.data, ...valid.data } : existing.data,
          metadata: valid.metadata ? { ...existing.metadata, ...valid.metadata } : existing.metadata,
          updatedAt: runtime.now()
        }
        await tx.content.save(updated)
        await emit(tx, a, 'content.updated', { type: 'content', id }, { contentId: id, type: updated.type, slug: updated.slug })
        return updated
      })
    },
    publish(a: Authority, id: string, key: string) {
      requireGrant(a, 'content:write')
      return mutate(a, `content.publish:${id}`, key, null, async tx => {
        const existing = await tx.content.get(text(id, 'contentId'))
        ensure(existing, 'not_found', 'Content entry not found', 404)
        const updated: ContentEntry = { ...existing, status: 'published', updatedAt: runtime.now() }
        await tx.content.save(updated)
        await emit(tx, a, 'content.published', { type: 'content', id }, { contentId: id, type: updated.type, slug: updated.slug })
        return updated
      })
    },
    archive(a: Authority, id: string, key: string) {
      requireGrant(a, 'content:write')
      return mutate(a, `content.archive:${id}`, key, null, async tx => {
        const existing = await tx.content.get(text(id, 'contentId'))
        ensure(existing, 'not_found', 'Content entry not found', 404)
        const updated: ContentEntry = { ...existing, status: 'archived', updatedAt: runtime.now() }
        await tx.content.save(updated)
        await emit(tx, a, 'content.archived', { type: 'content', id }, { contentId: id, type: updated.type, slug: updated.slug })
        return updated
      })
    }
  }

  const settings = {
    get(a: Authority) {
      requireGrant(a, 'settings:read')
      return transact(a, tx => tx.settings.get())
    },
    update(a: Authority, input: unknown, key: string) {
      requireGrant(a, 'settings:write')
      return mutate(a, 'settings.update', key, input, async tx => {
        const body = object(input, 'settings')
        const current = await tx.settings.get()
        const updated: StoreSettings = {
          ...current,
          name: body.name ? text(body.name, 'name', 100) : current.name,
          reservationMs: body.reservationMs !== undefined ? integer(body.reservationMs, 'reservationMs', 1000, 86_400_000) : current.reservationMs,
          metadata: body.metadata ? metadata(body.metadata) : current.metadata,
          updatedAt: runtime.now()
        }
        await tx.settings.update(updated)
        await emit(tx, a, 'settings.updated', { type: 'settings', id: a.storeId }, { storeId: a.storeId })
        return updated
      })
    }
  }

  const operations = {
    list(a: Authority) {
      requireGrant(a, 'operations:read')
      return transact(a, tx => tx.operations.attention())
    }
  }

  const pluginRegistry: PluginInfo[] = [...(options.plugins ?? [])]
  const plugins = {
    list(a: Authority) {
      requireGrant(a, 'plugins:read')
      return pluginRegistry.filter(p => p.storeId === a.storeId)
    }
  }

  return {
    products, inventory, carts, checkout: { ...checkout, pay: lifecycle.payments.start }, orders, events,
    payments: lifecycle.payments, refunds: lifecycle.refunds, fulfillments: lifecycle.fulfillments,
    callbacks: lifecycle.callbacks, recovery: lifecycle.recovery,
    content, settings, operations, plugins
  }
}
export type CommerceEngine = ReturnType<typeof createEngine>