import { readFile } from 'node:fs/promises'
import pg from 'pg'
import { CommerceError, ensure } from '@cartbee/domain'
import type {
  Cart, Checkout, CommerceRepository, CommerceTransaction, DomainEvent, EventOutbox,
  IdempotencyRecord, InventoryItem, LineItem, Metadata, Order, Product, ProductVariant, Store,
  Payment, Refund, Reservation, Fulfillment, RecoveryTask, ProductStatus, OrderState,
  ContentEntry, ContentStatus, StoreSettings, AttentionItem
} from '@cartbee/domain'

type ProductRow = {
  id: string
  slug: string
  title: string
  description?: string
  status: ProductStatus
  metadata: Metadata
  created_at?: Date
  updated_at?: Date
}
type VariantRow = { id: string; product_id: string; title: string; sku: string; amount: number; currency: string; metadata: Metadata }
type CartRow = { id: string; status: Cart['status']; currency: string; total: string; token_hash: string }
type LineRow = { variant_id: string; product_title: string; variant_title: string; sku: string; quantity: number; amount: number; currency: string }
type CheckoutRow = { id: string; cart_id: string; status: Checkout['status']; currency: string; total: string; items: LineItem[] }
type OrderRow = { id: string; checkout_id: string; cart_id: string; status: Order['status']; payment_status: Order['paymentStatus']; payment_id: string | null; fulfillment_id: string | null; currency: string; total: string; created_at: Date }

const variantDto = (row: VariantRow): ProductVariant => ({
  id: row.id, productId: row.product_id, title: row.title, sku: row.sku,
  price: { amount: row.amount, currency: row.currency }, metadata: row.metadata
})
const lineDto = (row: LineRow): LineItem => ({
  variantId: row.variant_id, productTitle: row.product_title, variantTitle: row.variant_title,
  sku: row.sku, quantity: row.quantity, unitPrice: { amount: row.amount, currency: row.currency },
  total: row.amount * row.quantity
})
const checkoutDto = (row: CheckoutRow): Checkout => ({
  id: row.id, cartId: row.cart_id, status: row.status, currency: row.currency, total: Number(row.total), items: row.items
})

/** Server-side PostgreSQL adapter. Never pass this object to a plugin or browser. */
export class PostgresRepository implements CommerceRepository, EventOutbox {
  readonly pool: pg.Pool
  constructor(config: pg.PoolConfig) { this.pool = new pg.Pool(config) }

  async migrate(): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query("SELECT pg_advisory_xact_lock(hashtext('cartbee:migrations'))")
      await client.query('CREATE SCHEMA IF NOT EXISTS cartbee')
      await client.query('CREATE TABLE IF NOT EXISTS cartbee.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
      for (const name of ['001-commerce.sql', '002-commerce-lifecycle.sql', '003-admin-operator.sql']) {
        if ((await client.query('SELECT 1 FROM cartbee.schema_migrations WHERE name=$1', [name])).rowCount) continue
        await client.query(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'))
        await client.query('INSERT INTO cartbee.schema_migrations(name) VALUES($1)', [name])
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally { client.release() }
  }

  async provisionStore(store: Store): Promise<void> {
    ensure(/^[A-Z]{3}$/.test(store.currency), 'invalid_input', 'Store currency must be three uppercase letters')
    await this.pool.query(
      'INSERT INTO cartbee.stores(id,name,currency) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',
      [store.id, store.name, store.currency]
    )
  }

  async transaction<T>(storeId: string, work: (tx: CommerceTransaction) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      // A deliberately conservative per-store lock. Unlike a JS mutex this works across API processes.
      const result = await client.query<Store>('SELECT id,name,currency FROM cartbee.stores WHERE id=$1 FOR UPDATE', [storeId])
      const store = result.rows[0]
      ensure(store, 'not_found', 'Store not found', 404)
      const value = await work(transaction(client, store))
      await client.query('COMMIT')
      return value
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof pg.DatabaseError && error.code === '23505') {
        throw new CommerceError('conflict', 'A record with this identifier already exists', 409)
      }
      throw error
    } finally { client.release() }
  }

  async pending(limit: number): Promise<DomainEvent[]> {
    const result = await this.pool.query<{ envelope: DomainEvent }>(
      'SELECT envelope FROM cartbee.events WHERE NOT dispatched ORDER BY sequence LIMIT $1', [limit]
    )
    return result.rows.map(row => row.envelope)
  }
  async dispatched(eventId: string): Promise<void> {
    await this.pool.query('UPDATE cartbee.events SET dispatched=true WHERE id=$1', [eventId])
  }
  async recoveryTasks(now: string, limit: number): Promise<RecoveryTask[]> {
    const rows = await this.pool.query<{ kind: RecoveryTask['kind']; store_id: string; id: string; version: string }>(`
      SELECT * FROM (
        SELECT 'reservation' AS kind,store_id,order_id AS id,expires_at::text AS version,expires_at AS due
          FROM cartbee.reservations WHERE state='reserved' AND expires_at <= $1
        UNION ALL
        SELECT 'payment',store_id,id,operation_key || ':' || reconcile_attempts::text,next_reconcile_at
          FROM cartbee.payments WHERE next_reconcile_at <= $1
        UNION ALL
        SELECT 'refund',store_id,id,operation_key || ':' || reconcile_attempts::text,next_reconcile_at
          FROM cartbee.refunds WHERE state='pending' AND next_reconcile_at <= $1
      ) work ORDER BY due,kind,store_id,id LIMIT $2`, [now, limit])
    return rows.rows.map(r => ({ kind: r.kind, storeId: r.store_id, id: r.id,
      key: JSON.stringify([r.kind,r.store_id,r.id,r.version]) }))
  }
  async close(): Promise<void> { await this.pool.end() }
}

function transaction(client: pg.PoolClient, store: Store): CommerceTransaction {
  const s = store.id
  async function product(row: ProductRow): Promise<Product> {
    const variants = await client.query<VariantRow>(
      'SELECT * FROM cartbee.variants WHERE store_id=$1 AND product_id=$2 ORDER BY id', [s, row.id]
    )
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description ?? '',
      status: row.status ?? 'active',
      metadata: row.metadata ?? {},
      variants: variants.rows.map(variantDto),
      createdAt: row.created_at ? row.created_at.toISOString() : undefined,
      updatedAt: row.updated_at ? row.updated_at.toISOString() : undefined
    }
  }
  async function getCart(id: string) {
    const row = (await client.query<CartRow>(
      'SELECT * FROM cartbee.carts WHERE store_id=$1 AND id=$2', [s, id]
    )).rows[0]
    if (!row) return undefined
    const items = (await client.query<LineRow>(
      'SELECT * FROM cartbee.cart_items WHERE store_id=$1 AND cart_id=$2 ORDER BY variant_id', [s, id]
    )).rows.map(lineDto)
    return { cart: { id: row.id, status: row.status, currency: row.currency, total: Number(row.total), items }, tokenHash: row.token_hash }
  }
  async function getCheckout(field: 'id' | 'cart_id', value: string) {
    const row = (await client.query<CheckoutRow>(
      `SELECT * FROM cartbee.checkouts WHERE store_id=$1 AND ${field}=$2`, [s, value]
    )).rows[0]
    return row ? checkoutDto(row) : undefined
  }
  async function getOrder(field: 'id' | 'checkout_id', value: string): Promise<Order | undefined> {
    const row = (await client.query<OrderRow>(
      `SELECT o.*,COALESCE(p.state,'pending') AS payment_status,p.id AS payment_id,f.id AS fulfillment_id
       FROM cartbee.orders o LEFT JOIN cartbee.payments p ON p.store_id=o.store_id AND p.order_id=o.id
       LEFT JOIN cartbee.fulfillments f ON f.store_id=o.store_id AND f.order_id=o.id
       WHERE o.store_id=$1 AND o.${field}=$2`, [s, value]
    )).rows[0]
    if (!row) return undefined
    const items = (await client.query<LineRow>(
      'SELECT * FROM cartbee.order_items WHERE store_id=$1 AND order_id=$2 ORDER BY variant_id', [s, row.id]
    )).rows.map(lineDto)
    return {
      id: row.id, checkoutId: row.checkout_id, cartId: row.cart_id, status: row.status,
      paymentStatus: row.payment_status, paymentId: row.payment_id, fulfillmentId: row.fulfillment_id, currency: row.currency, total: Number(row.total),
      createdAt: row.created_at.toISOString(), items
    }
  }
  async function insertLine(table: 'cart_items' | 'order_items', parent: 'cart_id' | 'order_id', id: string, line: LineItem) {
    await client.query(
      `INSERT INTO cartbee.${table}(store_id,${parent},variant_id,product_title,variant_title,sku,quantity,amount,currency)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [s, id, line.variantId, line.productTitle, line.variantTitle, line.sku, line.quantity, line.unitPrice.amount, line.unitPrice.currency]
    )
  }
  // Table names are an internal closed union; values always use bound parameters.
  function records<T extends { id: string; storeId: string }>(table: 'payments' | 'refunds' | 'reservations' | 'fulfillments') {
    const dto = (row: Record<string, unknown>): T => Object.fromEntries(Object.entries(row).map(([key,value]) => [
      key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      value instanceof Date ? value.toISOString() : key === 'amount' ? Number(value) : value
    ])) as T
    async function find(field: 'id' | 'order_id' | 'payment_id', value: string): Promise<T[]> {
      return (await client.query(`SELECT * FROM cartbee.${table} WHERE store_id=$1 AND ${field}=$2 ORDER BY created_at,id`, [s,value])).rows.map(dto)
    }
    return {
      get: async (id: string) => (await find('id',id))[0],
      forOrder: async (id: string) => (await find('order_id',id))[0],
      forPayment: (id: string) => find('payment_id',id),
      list: async ({ limit, cursor }: { limit: number; cursor: string }): Promise<T[]> => {
        const conditions = ['store_id=$1']
        const params: unknown[] = [s]
        let idx = 2
        if (cursor) {
          conditions.push(`id > $${idx}`)
          params.push(cursor)
          idx++
        }
        params.push(limit)
        return (await client.query(`SELECT * FROM cartbee.${table} WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT $${idx}`, params)).rows.map(dto)
      },
      active: async (limit = 50): Promise<T[]> => {
        return (await client.query(`SELECT * FROM cartbee.${table} WHERE store_id=$1 AND state='reserved' ORDER BY expires_at LIMIT $2`, [s, limit])).rows.map(dto)
      },
      async save(record: T) {
        ensure(record.storeId === s, 'forbidden', 'Store mismatch', 403)
        const entries = Object.entries(record)
        const columns = entries.map(([key]) => key.replace(/[A-Z]/g, c => '_' + c.toLowerCase()))
        // DTOs are constructed by core, never from arbitrary transport objects.
        ensure(columns.every(c => /^[a-z_]+$/.test(c)), 'invalid_input', 'Invalid record field')
        await client.query(`INSERT INTO cartbee.${table} (${columns.join(',')}) VALUES(${columns.map((_,i) => '$'+(i+1)).join(',')})
          ON CONFLICT(store_id,id) DO UPDATE SET ${columns.filter(c => !['id','store_id'].includes(c)).map(c => `${c}=EXCLUDED.${c}`).join(',')}`,
          entries.map(([key,value]) => ['metadata','input'].includes(key) ? JSON.stringify(value) : value))
      }
    }
  }
  return {
    store,
    payments: records<Payment>('payments'),
    refunds: records<Refund>('refunds'),
    reservations: records<Reservation>('reservations'),
    fulfillments: records<Fulfillment>('fulfillments'),
    callbacks: {
      async get(provider, eventId) {
        return (await client.query<{ fingerprint: string }>('SELECT fingerprint FROM cartbee.provider_callbacks WHERE store_id=$1 AND provider=$2 AND event_id=$3', [s,provider,eventId])).rows[0]?.fingerprint
      },
      async put(provider, eventId, fingerprint, event) {
        await client.query('INSERT INTO cartbee.provider_callbacks(store_id,provider,event_id,fingerprint,event) VALUES($1,$2,$3,$4,$5)', [s,provider,eventId,fingerprint,JSON.stringify(event)])
      }
    },
    products: {
      async list({ limit, cursor, status, search }) {
        const conditions = ['store_id=$1']
        const params: unknown[] = [s]
        let idx = 2
        if (cursor) {
          conditions.push(`id > $${idx}`)
          params.push(cursor)
          idx++
        }
        if (status) {
          conditions.push(`status = $${idx}`)
          params.push(status)
          idx++
        }
        if (search) {
          conditions.push(`(title ILIKE $${idx} OR slug ILIKE $${idx})`)
          params.push(`%${search}%`)
          idx++
        }
        params.push(limit)
        const rows = (await client.query<ProductRow>(
          `SELECT id,slug,title,description,status,metadata,created_at,updated_at FROM cartbee.products WHERE ${conditions.join(' AND ')} ORDER BY id LIMIT $${idx}`,
          params
        )).rows
        const products: Product[] = []
        for (const row of rows) products.push(await product(row))
        return products
      },
      async get(idOrSlug) {
        const row = (await client.query<ProductRow>(
          'SELECT id,slug,title,description,status,metadata,created_at,updated_at FROM cartbee.products WHERE store_id=$1 AND (id=$2 OR slug=$2) ORDER BY (id=$2) DESC LIMIT 1',
          [s, idOrSlug]
        )).rows[0]
        return row ? product(row) : undefined
      },
      async variant(id) {
        const row = (await client.query<VariantRow>(
          'SELECT * FROM cartbee.variants WHERE store_id=$1 AND id=$2', [s, id]
        )).rows[0]
        if (!row) return undefined
        const parent = (await client.query<ProductRow>(
          'SELECT id,slug,title,description,status,metadata,created_at,updated_at FROM cartbee.products WHERE store_id=$1 AND id=$2', [s, row.product_id]
        )).rows[0]!
        return { product: await product(parent), variant: variantDto(row) }
      },
      async insert(p) {
        await client.query('INSERT INTO cartbee.products(store_id,id,slug,title,description,status,metadata) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [s, p.id, p.slug, p.title, p.description ?? '', p.status ?? 'active', JSON.stringify(p.metadata)])
        for (const v of p.variants) {
          await client.query(
            'INSERT INTO cartbee.variants(store_id,id,product_id,title,sku,amount,currency,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [s, v.id, p.id, v.title, v.sku, v.price.amount, v.price.currency, JSON.stringify(v.metadata)]
          )
          await client.query('INSERT INTO cartbee.inventory(store_id,variant_id,quantity) VALUES($1,$2,0) ON CONFLICT(store_id,variant_id) DO NOTHING', [s, v.id])
        }
      },
      async update(p) {
        await client.query(
          'UPDATE cartbee.products SET slug=$3, title=$4, description=$5, status=$6, metadata=$7, updated_at=now() WHERE store_id=$1 AND id=$2',
          [s, p.id, p.slug, p.title, p.description ?? '', p.status, JSON.stringify(p.metadata)]
        )
        const existingVariantRows = (await client.query<{ id: string }>('SELECT id FROM cartbee.variants WHERE store_id=$1 AND product_id=$2', [s, p.id])).rows
        const existingIds = new Set(existingVariantRows.map(r => r.id))
        const newIds = new Set(p.variants.map(v => v.id))

        for (const existingId of existingIds) {
          if (!newIds.has(existingId)) {
            await client.query('DELETE FROM cartbee.inventory WHERE store_id=$1 AND variant_id=$2', [s, existingId])
            await client.query('DELETE FROM cartbee.variants WHERE store_id=$1 AND id=$2', [s, existingId])
          }
        }

        for (const v of p.variants) {
          if (existingIds.has(v.id)) {
            await client.query(
              'UPDATE cartbee.variants SET title=$3, sku=$4, amount=$5, currency=$6, metadata=$7, updated_at=now() WHERE store_id=$1 AND id=$2',
              [s, v.id, v.title, v.sku, v.price.amount, v.price.currency, JSON.stringify(v.metadata)]
            )
          } else {
            await client.query(
              'INSERT INTO cartbee.variants(store_id,id,product_id,title,sku,amount,currency,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
              [s, v.id, p.id, v.title, v.sku, v.price.amount, v.price.currency, JSON.stringify(v.metadata)]
            )
            await client.query('INSERT INTO cartbee.inventory(store_id,variant_id,quantity) VALUES($1,$2,0) ON CONFLICT(store_id,variant_id) DO NOTHING', [s, v.id])
          }
        }
      }
    },
    inventory: {
      async get(variantId) {
        const row = (await client.query<InventoryItem>(
          'SELECT variant_id AS "variantId",quantity FROM cartbee.inventory WHERE store_id=$1 AND variant_id=$2', [s, variantId]
        )).rows[0]
        return row ? { ...row, quantity: Number(row.quantity) } : undefined
      },
      async set(item) {
        await client.query(
          'UPDATE cartbee.inventory SET quantity=$3 WHERE store_id=$1 AND variant_id=$2', [s, item.variantId, item.quantity]
        )
      }
    },
    carts: {
      get: getCart,
      async save({ cart, tokenHash }) {
        await client.query(
          `INSERT INTO cartbee.carts(store_id,id,status,currency,total,token_hash) VALUES($1,$2,$3,$4,$5,$6)
           ON CONFLICT(store_id,id) DO UPDATE SET status=EXCLUDED.status,total=EXCLUDED.total`,
          [s, cart.id, cart.status, cart.currency, cart.total, tokenHash]
        )
        await client.query('DELETE FROM cartbee.cart_items WHERE store_id=$1 AND cart_id=$2', [s, cart.id])
        for (const line of cart.items) await insertLine('cart_items', 'cart_id', cart.id, line)
      }
    },
    checkout: {
      get: id => getCheckout('id', id),
      forCart: id => getCheckout('cart_id', id),
      async save(checkout) {
        await client.query(
          `INSERT INTO cartbee.checkouts(store_id,id,cart_id,status,currency,total,items) VALUES($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT(store_id,id) DO UPDATE SET status=EXCLUDED.status`,
          [s, checkout.id, checkout.cartId, checkout.status, checkout.currency, checkout.total, JSON.stringify(checkout.items)]
        )
      }
    },
    orders: {
      get: id => getOrder('id', id),
      forCheckout: id => getOrder('checkout_id', id),
      async list({ limit, cursor, status }) {
        const conditions = ['o.store_id=$1']
        const params: unknown[] = [s]
        let idx = 2
        if (cursor) {
          conditions.push(`o.id < $${idx}`)
          params.push(cursor)
          idx++
        }
        if (status) {
          conditions.push(`o.status = $${idx}`)
          params.push(status)
          idx++
        }
        params.push(limit)
        const rows = (await client.query<OrderRow>(
          `SELECT o.*, COALESCE(p.state,'pending') AS payment_status, p.id AS payment_id, f.id AS fulfillment_id
           FROM cartbee.orders o
           LEFT JOIN cartbee.payments p ON p.store_id=o.store_id AND p.order_id=o.id
           LEFT JOIN cartbee.fulfillments f ON f.store_id=o.store_id AND f.order_id=o.id
           WHERE ${conditions.join(' AND ')} ORDER BY o.created_at DESC, o.id DESC LIMIT $${idx}`,
          params
        )).rows
        const orders: Order[] = []
        for (const row of rows) {
          const items = (await client.query<LineRow>(
            'SELECT * FROM cartbee.order_items WHERE store_id=$1 AND order_id=$2 ORDER BY variant_id', [s, row.id]
          )).rows.map(lineDto)
          orders.push({
            id: row.id, checkoutId: row.checkout_id, cartId: row.cart_id, status: row.status,
            paymentStatus: row.payment_status, paymentId: row.payment_id, fulfillmentId: row.fulfillment_id,
            currency: row.currency, total: Number(row.total), createdAt: row.created_at.toISOString(), items
          })
        }
        return orders
      },
      async insert(order) {
        await client.query(
          `INSERT INTO cartbee.orders(store_id,id,checkout_id,cart_id,status,currency,total,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [s, order.id, order.checkoutId, order.cartId, order.status, order.currency, order.total, order.createdAt]
        )
        for (const line of order.items) await insertLine('order_items', 'order_id', order.id, line)
      },
      async save(order) {
        await client.query('UPDATE cartbee.orders SET status=$3 WHERE store_id=$1 AND id=$2', [s,order.id,order.status])
      }
    },
    content: {
      async list({ limit, cursor, type, status }) {
        const conditions = ['store_id=$1']
        const params: unknown[] = [s]
        let idx = 2
        if (cursor) {
          conditions.push(`id > $${idx}`)
          params.push(cursor)
          idx++
        }
        if (type) {
          conditions.push(`type = $${idx}`)
          params.push(type)
          idx++
        }
        if (status) {
          conditions.push(`status = $${idx}`)
          params.push(status)
          idx++
        }
        params.push(limit)
        const rows = (await client.query<{
          id: string; store_id: string; type: string; slug: string; status: ContentStatus;
          data: Metadata; metadata: Metadata; created_at: Date; updated_at: Date
        }>(
          `SELECT * FROM cartbee.content_entries WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC, id LIMIT $${idx}`,
          params
        )).rows
        return rows.map(r => ({
          id: r.id, storeId: r.store_id, type: r.type, slug: r.slug, status: r.status,
          data: r.data, metadata: r.metadata, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString()
        }))
      },
      async get(id) {
        const row = (await client.query<{
          id: string; store_id: string; type: string; slug: string; status: ContentStatus;
          data: Metadata; metadata: Metadata; created_at: Date; updated_at: Date
        }>('SELECT * FROM cartbee.content_entries WHERE store_id=$1 AND id=$2', [s, id])).rows[0]
        return row ? {
          id: row.id, storeId: row.store_id, type: row.type, slug: row.slug, status: row.status,
          data: row.data, metadata: row.metadata, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString()
        } : undefined
      },
      async getBySlug(type, slug) {
        const row = (await client.query<{
          id: string; store_id: string; type: string; slug: string; status: ContentStatus;
          data: Metadata; metadata: Metadata; created_at: Date; updated_at: Date
        }>('SELECT * FROM cartbee.content_entries WHERE store_id=$1 AND type=$2 AND slug=$3', [s, type, slug])).rows[0]
        return row ? {
          id: row.id, storeId: row.store_id, type: row.type, slug: row.slug, status: row.status,
          data: row.data, metadata: row.metadata, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString()
        } : undefined
      },
      async save(entry) {
        await client.query(
          `INSERT INTO cartbee.content_entries(store_id,id,type,slug,status,data,metadata,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT(store_id,id) DO UPDATE SET
             slug=EXCLUDED.slug, status=EXCLUDED.status, data=EXCLUDED.data, metadata=EXCLUDED.metadata, updated_at=EXCLUDED.updated_at`,
          [s, entry.id, entry.type, entry.slug, entry.status, JSON.stringify(entry.data), JSON.stringify(entry.metadata), entry.createdAt, entry.updatedAt]
        )
      }
    },
    settings: {
      async get() {
        const row = (await client.query<{
          id: string; name: string; currency: string; reservation_ms: number; metadata: Metadata; updated_at: Date
        }>('SELECT id, name, currency, reservation_ms, metadata, updated_at FROM cartbee.stores WHERE id=$1', [s])).rows[0]
        ensure(row, 'not_found', 'Store not found', 404)
        return {
          id: row.id,
          name: row.name,
          currency: row.currency,
          reservationMs: row.reservation_ms ?? 900000,
          metadata: row.metadata ?? {},
          updatedAt: row.updated_at ? row.updated_at.toISOString() : new Date().toISOString()
        }
      },
      async update(settings) {
        await client.query(
          'UPDATE cartbee.stores SET name=$2, reservation_ms=$3, metadata=$4, updated_at=now() WHERE id=$1',
          [s, settings.name, settings.reservationMs, JSON.stringify(settings.metadata)]
        )
      }
    },
    operations: {
      async attention() {
        const items: AttentionItem[] = []
        // UNKNOWN payments, or failed payments, or payments with reconcile_attempts > 0
        const payments = (await client.query<{
          id: string; order_id: string; state: string; outcome: string | null;
          last_error: string | null; next_reconcile_at: Date | null; reconcile_attempts: number;
          amount: string; currency: string; provider: string
        }>(
          `SELECT id, order_id, state, outcome, last_error, next_reconcile_at, reconcile_attempts, amount, currency, provider
           FROM cartbee.payments WHERE store_id=$1 AND (outcome='UNKNOWN' OR state IN ('failed','requires_action') OR reconcile_attempts > 0)`,
          [s]
        )).rows
        for (const p of payments) {
          items.push({
            id: `payment:${p.id}`,
            kind: 'payment',
            entityId: p.id,
            state: p.state,
            lastError: p.last_error,
            dueAt: p.next_reconcile_at ? p.next_reconcile_at.toISOString() : null,
            attempts: p.reconcile_attempts,
            details: { orderId: p.order_id, amount: Number(p.amount), currency: p.currency, provider: p.provider, outcome: p.outcome }
          })
        }

        // UNKNOWN refunds, failed refunds, or pending with attempts
        const refunds = (await client.query<{
          id: string; payment_id: string; order_id: string; state: string; outcome: string | null;
          last_error: string | null; next_reconcile_at: Date | null; reconcile_attempts: number;
          amount: string; currency: string
        }>(
          `SELECT id, payment_id, order_id, state, outcome, last_error, next_reconcile_at, reconcile_attempts, amount, currency
           FROM cartbee.refunds WHERE store_id=$1 AND (outcome='UNKNOWN' OR state='failed' OR reconcile_attempts > 0)`,
          [s]
        )).rows
        for (const r of refunds) {
          items.push({
            id: `refund:${r.id}`,
            kind: 'refund',
            entityId: r.id,
            state: r.state,
            lastError: r.last_error,
            dueAt: r.next_reconcile_at ? r.next_reconcile_at.toISOString() : null,
            attempts: r.reconcile_attempts,
            details: { paymentId: r.payment_id, orderId: r.order_id, amount: Number(r.amount), currency: r.currency, outcome: r.outcome }
          })
        }

        // Expired active reservations
        const reservations = (await client.query<{
          id: string; order_id: string; state: string; expires_at: Date
        }>(
          `SELECT id, order_id, state, expires_at FROM cartbee.reservations
           WHERE store_id=$1 AND state='reserved' AND expires_at <= now()`,
          [s]
        )).rows
        for (const res of reservations) {
          items.push({
            id: `reservation:${res.id}`,
            kind: 'reservation',
            entityId: res.id,
            state: res.state,
            lastError: 'Reservation expired without completion or release',
            dueAt: res.expires_at.toISOString(),
            attempts: 0,
            details: { orderId: res.order_id }
          })
        }

        return items
      }
    },
    events: {
      async append(event) {
        await client.query('INSERT INTO cartbee.events(id,store_id,envelope) VALUES($1,$2,$3)', [event.id, s, JSON.stringify(event)])
      },
      async list({ limit, cursor }) {
        let sequence = '0'
        if (cursor) {
          const row = (await client.query<{ sequence: string }>(
            'SELECT sequence FROM cartbee.events WHERE store_id=$1 AND id=$2', [s, cursor]
          )).rows[0]
          ensure(row, 'invalid_input', 'Invalid event cursor')
          sequence = row.sequence
        }
        const rows = (await client.query<{ envelope: DomainEvent }>(
          'SELECT envelope FROM cartbee.events WHERE store_id=$1 AND sequence > $2 ORDER BY sequence LIMIT $3',
          [s, sequence, limit + 1]
        )).rows
        const items = rows.slice(0, limit).map(row => row.envelope)
        return { items, nextCursor: rows.length > limit ? items.at(-1)!.id : null }
      }
    },
    idempotency: {
      async get(key) {
        return (await client.query<IdempotencyRecord>(
          'SELECT fingerprint,result FROM cartbee.idempotency WHERE store_id=$1 AND key=$2', [s, key]
        )).rows[0]
      },
      async put(key, record) {
        await client.query('INSERT INTO cartbee.idempotency(store_id,key,fingerprint,result) VALUES($1,$2,$3,$4)',
          [s, key, record.fingerprint, JSON.stringify(record.result)])
      }
    }
  }
}