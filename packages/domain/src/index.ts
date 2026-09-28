export * from './commerce.js'
import type { CommerceRecords, OrderState, PaymentState, RecoveryTask } from './commerce.js'
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type Metadata = { [key: string]: Json }
export type ActorType = 'anonymous' | 'customer' | 'operator' | 'plugin' | 'service' | 'administrator'
export interface Actor { type: ActorType; id: string }
export type Grant = 'products:read' | 'products:write' | 'inventory:read' | 'inventory:write'
  | 'carts:create' | 'carts:manage' | 'orders:read' | 'orders:cancel' | 'events:read'
  | 'payments:read' | 'payments:write' | 'refunds:read' | 'refunds:write' | 'fulfillments:read' | 'fulfillments:write'
  | 'content:read' | 'content:write' | 'settings:read' | 'settings:write' | 'operations:read' | 'plugins:read'

export interface Authority {
  storeId: string
  actor: Actor
  grants: readonly Grant[]
  requestId: string
  /** Verified by the transport, never supplied in a JSON body. */
  cartTokenHash?: string
}

export interface Store { id: string; name: string; currency: string }
export interface Price { amount: number; currency: string }
export type ProductStatus = 'active' | 'archived'

export interface ProductVariant {
  id: string
  productId: string
  title: string
  sku: string
  price: Price
  metadata: Metadata
}
export interface Product {
  id: string
  slug: string
  title: string
  description?: string
  status: ProductStatus
  metadata: Metadata
  variants: ProductVariant[]
  createdAt?: string
  updatedAt?: string
}
export interface CreateProduct {
  slug: string
  title: string
  description?: string
  status?: ProductStatus
  metadata?: Metadata
  variants: { title: string; sku: string; price: Price; metadata?: Metadata }[]
}
export interface UpdateProduct {
  slug?: string
  title?: string
  description?: string
  status?: ProductStatus
  metadata?: Metadata
  variants?: { id?: string; title: string; sku: string; price: Price; metadata?: Metadata }[]
}

export interface InventoryItem { variantId: string; quantity: number }
export interface InventoryAdjustInput { delta?: number; quantity?: number; reason?: string }

export interface LineItem {
  variantId: string
  productTitle: string
  variantTitle: string
  sku: string
  quantity: number
  unitPrice: Price
  total: number
}
export interface Cart {
  id: string
  status: 'open' | 'checkout' | 'completed'
  currency: string
  items: LineItem[]
  total: number
}
export interface CreatedCart extends Cart { accessToken: string }
export interface Checkout {
  id: string
  cartId: string
  status: 'started' | 'completed'
  currency: string
  items: LineItem[]
  total: number
  /** Only present when the host configures a developer-owned checkout URL. */
  url?: string
}
export interface Order {
  id: string
  checkoutId: string
  cartId: string
  status: OrderState
  /** Read-only projection of the separate payment record. */
  paymentStatus: PaymentState
  paymentId: string | null
  fulfillmentId: string | null
  currency: string
  items: LineItem[]
  total: number
  createdAt: string
}
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface ListOptions { limit?: number; cursor?: string }
export interface ProductListOptions extends ListOptions { status?: ProductStatus; search?: string }
export interface OrderListOptions extends ListOptions { status?: OrderState }

export type ContentStatus = 'draft' | 'published' | 'archived'
export interface ContentEntry {
  id: string
  storeId: string
  type: string
  slug: string
  status: ContentStatus
  data: Metadata
  metadata: Metadata
  createdAt: string
  updatedAt: string
}
export interface CreateContentEntry {
  type: string
  slug: string
  status?: ContentStatus
  data?: Metadata
  metadata?: Metadata
}
export interface UpdateContentEntry {
  slug?: string
  status?: ContentStatus
  data?: Metadata
  metadata?: Metadata
}
export interface ContentListOptions extends ListOptions {
  type?: string
  status?: ContentStatus
}

export interface MediaAsset {
  id: string
  url: string
  mimeType: string
  size?: number
  alt?: string
  width?: number
  height?: number
}

export interface StoreSettings {
  id: string
  name: string
  currency: string
  reservationMs: number
  metadata: Metadata
  updatedAt: string
}
export interface UpdateStoreSettings {
  name?: string
  reservationMs?: number
  metadata?: Metadata
}

export interface AttentionItem {
  id: string
  kind: 'payment' | 'refund' | 'reservation' | 'plugin'
  entityId: string
  state: string
  lastError: string | null
  dueAt: string | null
  attempts: number
  details: Metadata
}

export interface PluginInfo {
  name: string
  storeId: string
  grants: {
    events?: readonly EventType[]
    jobs?: readonly string[]
    payments?: readonly string[]
    fulfillments?: readonly ('read' | 'write')[]
  }
  status: 'active' | 'disabled'
}

export interface EventPayloads {
  'product.created': { productId: string }
  'product.updated': { productId: string }
  'product.archived': { productId: string }
  'inventory.changed': { variantId: string; quantity: number }
  'cart.created': { cartId: string }
  'cart.updated': { cartId: string }
  'checkout.created': { checkoutId: string; cartId: string }
  'checkout.started': { checkoutId: string; cartId: string }
  'checkout.completed': { checkoutId: string; orderId: string }
  'order.created': { orderId: string; checkoutId: string; total: number; currency: string }
  'payment.pending': { paymentId: string; orderId: string }
  'payment.authorized': { paymentId: string; orderId: string }
  'payment.captured': { paymentId: string; orderId: string }
  'payment.failed': { paymentId: string; orderId: string }
  'payment.refunded': { paymentId: string; orderId: string; refundId: string; amount: number; totalRefunded: number }
  'order.confirmed': { orderId: string }
  'order.cancelled': { orderId: string }
  'order.completed': { orderId: string }
  'inventory.reserved': { orderId: string; reservationId: string }
  'inventory.committed': { orderId: string; reservationId: string }
  'inventory.released': { orderId: string; reservationId: string }
  'fulfillment.requested': { fulfillmentId: string; orderId: string }
  'fulfillment.completed': { fulfillmentId: string; orderId: string }
  'fulfillment.cancelled': { fulfillmentId: string; orderId: string }
  'refund.created': { refundId: string; paymentId: string; orderId: string; amount: number }
  'refund.completed': { refundId: string; paymentId: string; orderId: string; amount: number }
  'refund.failed': { refundId: string; paymentId: string; orderId: string; amount: number }
  'content.created': { contentId: string; type: string; slug: string }
  'content.updated': { contentId: string; type: string; slug: string }
  'content.published': { contentId: string; type: string; slug: string }
  'content.archived': { contentId: string; type: string; slug: string }
  'settings.updated': { storeId: string }
}
export type EventType = keyof EventPayloads
export type DomainEvent<K extends EventType = EventType> = {
  [T in K]: {
    id: string
    type: T
    schemaVersion: 1
    occurredAt: string
    storeId: string
    context: { actor: Actor; requestId: string }
    entity: { type: 'product' | 'inventory' | 'cart' | 'checkout' | 'order' | 'payment' | 'refund' | 'fulfillment' | 'content' | 'settings'; id: string }
    payload: EventPayloads[T]
  }
}[K]

export type ErrorCode = 'invalid_input' | 'unauthorized' | 'forbidden' | 'not_found'
  | 'conflict' | 'out_of_stock' | 'internal_error'
export class CommerceError extends Error {
  constructor(public readonly code: ErrorCode, message: string, public readonly status: number) {
    super(message)
    this.name = 'CommerceError'
  }
}
export function ensure(condition: unknown, code: ErrorCode, message: string, status = 400): asserts condition {
  if (!condition) throw new CommerceError(code, message, status)
}
export function requireGrant(authority: Authority, grant: Grant): void {
  ensure(authority.grants.includes(grant), 'forbidden', `Missing capability: ${grant}`, 403)
}
export function text(value: unknown, label: string, max = 160): string {
  ensure(typeof value === 'string' && value.trim().length > 0 && value.length <= max,
    'invalid_input', `${label} must be a non-empty string of at most ${max} characters`)
  return value
}
export function integer(value: unknown, label: string, min = 0, max = 2_147_483_647): number {
  ensure(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max,
    'invalid_input', `${label} must be an integer between ${min} and ${max}`)
  return value
}
export function object(value: unknown, label = 'body'): Record<string, unknown> {
  ensure(value !== null && typeof value === 'object' && !Array.isArray(value),
    'invalid_input', `${label} must be an object`)
  return value as Record<string, unknown>
}
export function metadata(value: unknown): Metadata {
  if (value === undefined) return {}
  const result = object(value, 'metadata')
  function visit(v: unknown, depth: number): void {
    ensure(depth <= 10, 'invalid_input', 'metadata is too deeply nested')
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return
    if (typeof v === 'number') {
      ensure(Number.isFinite(v), 'invalid_input', 'metadata numbers must be finite')
      return
    }
    ensure(typeof v === 'object' && v !== null, 'invalid_input', 'metadata must contain JSON values')
    for (const item of Object.values(v)) visit(item, depth + 1)
  }
  visit(result, 0)
  ensure(JSON.stringify(result).length <= 16_384, 'invalid_input', 'metadata is too large')
  return result as Metadata
}
export function productInput(value: unknown, currency: string): CreateProduct {
  const input = object(value)
  const slug = text(input.slug, 'slug', 100)
  ensure(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug), 'invalid_input', 'slug must be lowercase URL-safe words')
  ensure(Array.isArray(input.variants) && input.variants.length > 0 && input.variants.length <= 100,
    'invalid_input', 'Provide between 1 and 100 variants')
  const description = typeof input.description === 'string' ? input.description.slice(0, 2000) : ''
  const status: ProductStatus = input.status === 'archived' ? 'archived' : 'active'
  const variants = input.variants.map((raw) => {
    const variant = object(raw, 'variant')
    const price = object(variant.price, 'price')
    ensure(price.currency === currency, 'invalid_input', `Price currency must be ${currency}`)
    return {
      title: text(variant.title, 'variant title'), sku: text(variant.sku, 'sku', 100),
      price: { amount: integer(price.amount, 'price amount'), currency },
      metadata: metadata(variant.metadata)
    }
  })
  ensure(new Set(variants.map(v => v.sku)).size === variants.length, 'invalid_input', 'Variant SKUs must be unique')
  return { slug, title: text(input.title, 'title'), description, status, metadata: metadata(input.metadata), variants }
}
export function updateProductInput(value: unknown, currency: string): UpdateProduct {
  const input = object(value)
  const result: UpdateProduct = {}
  if (input.slug !== undefined) {
    const slug = text(input.slug, 'slug', 100)
    ensure(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug), 'invalid_input', 'slug must be lowercase URL-safe words')
    result.slug = slug
  }
  if (input.title !== undefined) result.title = text(input.title, 'title')
  if (input.description !== undefined) {
    ensure(typeof input.description === 'string' && input.description.length <= 2000, 'invalid_input', 'description must be at most 2000 characters')
    result.description = input.description
  }
  if (input.status !== undefined) {
    ensure(input.status === 'active' || input.status === 'archived', 'invalid_input', 'Invalid product status')
    result.status = input.status
  }
  if (input.metadata !== undefined) result.metadata = metadata(input.metadata)
  if (input.variants !== undefined) {
    ensure(Array.isArray(input.variants) && input.variants.length > 0 && input.variants.length <= 100,
      'invalid_input', 'Provide between 1 and 100 variants')
    result.variants = input.variants.map(raw => {
      const v = object(raw, 'variant')
      const p = object(v.price, 'price')
      ensure(p.currency === currency, 'invalid_input', `Price currency must be ${currency}`)
      return {
        id: v.id ? text(v.id, 'variantId') : undefined,
        title: text(v.title, 'variant title'),
        sku: text(v.sku, 'sku', 100),
        price: { amount: integer(p.amount, 'price amount'), currency },
        metadata: metadata(v.metadata)
      }
    })
    ensure(new Set(result.variants.map(v => v.sku)).size === result.variants.length, 'invalid_input', 'Variant SKUs must be unique')
  }
  return result
}
export function contentInput(value: unknown): CreateContentEntry {
  const input = object(value)
  const type = text(input.type, 'type', 64)
  ensure(/^[a-z0-9-]+$/.test(type), 'invalid_input', 'type must be lowercase letters, numbers, and dashes')
  const slug = text(input.slug, 'slug', 128)
  ensure(/^[a-z0-9-]+$/.test(slug), 'invalid_input', 'slug must be lowercase letters, numbers, and dashes')
  const status: ContentStatus = input.status === 'published' ? 'published' : input.status === 'archived' ? 'archived' : 'draft'
  const data = metadata(input.data)
  const meta = metadata(input.metadata)
  return { type, slug, status, data, metadata: meta }
}
export function updateContentInput(value: unknown): UpdateContentEntry {
  const input = object(value)
  const result: UpdateContentEntry = {}
  if (input.slug !== undefined) {
    const slug = text(input.slug, 'slug', 128)
    ensure(/^[a-z0-9-]+$/.test(slug), 'invalid_input', 'slug must be lowercase letters, numbers, and dashes')
    result.slug = slug
  }
  if (input.status !== undefined) {
    ensure(['draft', 'published', 'archived'].includes(String(input.status)), 'invalid_input', 'Invalid content status')
    result.status = input.status as ContentStatus
  }
  if (input.data !== undefined) result.data = metadata(input.data)
  if (input.metadata !== undefined) result.metadata = metadata(input.metadata)
  return result
}
export function lineTotal(amount: number, quantity: number): number {
  integer(amount, 'amount')
  integer(quantity, 'quantity', 1, 10_000)
  const result = amount * quantity
  ensure(Number.isSafeInteger(result), 'invalid_input', 'Line total exceeds safe integer range')
  return result
}
export function cartTotal(items: readonly LineItem[]): number {
  const total = items.reduce((sum, item) => sum + lineTotal(item.unitPrice.amount, item.quantity), 0)
  ensure(Number.isSafeInteger(total), 'invalid_input', 'Cart total exceeds safe integer range')
  return total
}
export function assertOpen(cart: Cart): void {
  ensure(cart.status === 'open', 'conflict', 'Cart is locked by checkout', 409)
}
export function pagination(options: ListOptions = {}): { limit: number; cursor: string } {
  return { limit: integer(options.limit ?? 50, 'limit', 1, 100), cursor: options.cursor ?? '' }
}

/** Internal persistence ports. These are not HTTP DTOs or consumer database APIs. */
export interface StoredCart { cart: Cart; tokenHash: string }
export interface IdempotencyRecord { fingerprint: string; result: Json }
export interface CommerceTransaction extends CommerceRecords {
  store: Store
  products: {
    list(options: { limit: number; cursor: string; status?: ProductStatus; search?: string }): Promise<Product[]>
    get(idOrSlug: string): Promise<Product | undefined>
    variant(id: string): Promise<{ product: Product; variant: ProductVariant } | undefined>
    insert(product: Product): Promise<void>
    update(product: Product): Promise<void>
  }
  inventory: { get(variantId: string): Promise<InventoryItem | undefined>; set(item: InventoryItem): Promise<void> }
  carts: { get(id: string): Promise<StoredCart | undefined>; save(cart: StoredCart): Promise<void> }
  checkout: {
    get(id: string): Promise<Checkout | undefined>
    forCart(cartId: string): Promise<Checkout | undefined>
    save(checkout: Checkout): Promise<void>
  }
  orders: {
    get(id: string): Promise<Order | undefined>
    list(options: { limit: number; cursor: string; status?: OrderState }): Promise<Order[]>
    forCheckout(checkoutId: string): Promise<Order | undefined>
    insert(order: Order): Promise<void>
    save(order: Order): Promise<void>
  }
  content: {
    list(options: { limit: number; cursor: string; type?: string; status?: ContentStatus }): Promise<ContentEntry[]>
    get(id: string): Promise<ContentEntry | undefined>
    getBySlug(type: string, slug: string): Promise<ContentEntry | undefined>
    save(entry: ContentEntry): Promise<void>
  }
  settings: {
    get(): Promise<StoreSettings>
    update(settings: StoreSettings): Promise<void>
  }
  operations: {
    attention(): Promise<AttentionItem[]>
  }
  events: { append(event: DomainEvent): Promise<void>; list(options: { limit: number; cursor: string }): Promise<Page<DomainEvent>> }
  idempotency: { get(key: string): Promise<IdempotencyRecord | undefined>; put(key: string, record: IdempotencyRecord): Promise<void> }
}
export interface CommerceRepository {
  recoveryTasks(now: string, limit: number): Promise<RecoveryTask[]>
  transaction<T>(storeId: string, work: (tx: CommerceTransaction) => Promise<T>): Promise<T>
}
export interface EventOutbox {
  pending(limit: number): Promise<DomainEvent[]>
  dispatched(eventId: string): Promise<void>
}
export interface RuntimePrimitives {
  id(): string
  now(): string
  digest(value: string): string
}
/** Stable JSON fingerprints survive object key ordering in transports and JSONB. */
export function canonicalJson(value: unknown): string {
  const normalize = (v: unknown): unknown => Array.isArray(v) ? v.map(normalize)
    : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a.localeCompare(b)).map(([k,x]) => [k,normalize(x)])) : v
  return JSON.stringify(normalize(value))
}
