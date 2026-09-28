// Generated from the approved public DTO allowlist. Run node scripts/sdk-types.mjs --write.
// No private package imports; do not edit generated contracts by hand.

export interface Actor { type: ActorType; id: string }

export type ActorType = 'anonymous' | 'customer' | 'operator' | 'plugin' | 'service' | 'administrator'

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

export interface Cart {
  id: string
  status: 'open' | 'checkout' | 'completed'
  currency: string
  items: LineItem[]
  total: number
}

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

export interface ContentListOptions extends ListOptions {
  type?: string
  status?: ContentStatus
}

export type ContentStatus = 'draft' | 'published' | 'archived'

export interface CreateContentEntry {
  type: string
  slug: string
  status?: ContentStatus
  data?: Metadata
  metadata?: Metadata
}

export interface CreateProduct {
  slug: string
  title: string
  description?: string
  status?: ProductStatus
  metadata?: Metadata
  variants: { title: string; sku: string; price: Price; metadata?: Metadata }[]
}

export interface CreatedCart extends Cart { accessToken: string }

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

export interface Fulfillment {
  id: string; storeId: string; orderId: string
  state: 'pending' | 'processing' | 'fulfilled' | 'cancelled'
  outcome: Outcome | null; operationKey: string
  providerReference: string | null; metadata: Metadata
  createdAt: string; updatedAt: string
}

export interface FulfillmentResolution {
  outcome: Outcome; providerReference?: string; metadata?: Metadata
}

export interface InventoryAdjustInput { delta?: number; quantity?: number; reason?: string }

export interface InventoryItem { variantId: string; quantity: number }

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

export interface LineItem {
  variantId: string
  productTitle: string
  variantTitle: string
  sku: string
  quantity: number
  unitPrice: Price
  total: number
}

export interface ListOptions { limit?: number; cursor?: string }

export interface MediaAsset {
  id: string
  url: string
  mimeType: string
  size?: number
  alt?: string
  width?: number
  height?: number
}

export type Metadata = { [key: string]: Json }

export interface Operation {
  operationKey: string
  outcome: Outcome | null
  startedAt: string | null
  reconcileAttempts: number
  nextReconcileAt: string | null
  lastError: string | null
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

export interface OrderListOptions extends ListOptions { status?: OrderState }

export type OrderState = 'open' | 'confirmed' | 'cancelled' | 'completed'

export type Outcome = 'SUCCESS' | 'KNOWN_FAILURE' | 'UNKNOWN'

export interface Page<T> { items: T[]; nextCursor: string | null }

export interface Payment extends Operation {
  id: string; storeId: string; orderId: string; provider: string
  providerReference: string | null
  amount: number; currency: string; state: PaymentState
  operation: 'create' | 'capture'
  input: Metadata; metadata: Metadata
  createdAt: string; updatedAt: string
}

export interface PaymentInput { provider: string; metadata?: Metadata }

export type PaymentState = 'pending' | 'requires_action' | 'authorized' | 'captured' | 'failed' | 'cancelled' | 'partially_refunded' | 'refunded'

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

export interface Price { amount: number; currency: string }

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

export interface ProductListOptions extends ListOptions { status?: ProductStatus; search?: string }

export type ProductStatus = 'active' | 'archived'

export interface ProductVariant {
  id: string
  productId: string
  title: string
  sku: string
  price: Price
  metadata: Metadata
}

export interface Refund extends Operation {
  id: string; storeId: string; paymentId: string; orderId: string
  amount: number; currency: string; reason: string; metadata: Metadata
  providerReference: string | null
  state: 'pending' | 'completed' | 'failed'
  createdAt: string; updatedAt: string
}

export interface RefundInput { paymentId: string; amount: number; reason?: string; metadata?: Metadata }

export interface Reservation {
  id: string; storeId: string; orderId: string
  state: 'reserved' | 'committed' | 'released'
  expiresAt: string; createdAt: string; updatedAt: string
}

export interface StoreSettings {
  id: string
  name: string
  currency: string
  reservationMs: number
  metadata: Metadata
  updatedAt: string
}

export interface UpdateContentEntry {
  slug?: string
  status?: ContentStatus
  data?: Metadata
  metadata?: Metadata
}

export interface UpdateProduct {
  slug?: string
  title?: string
  description?: string
  status?: ProductStatus
  metadata?: Metadata
  variants?: { id?: string; title: string; sku: string; price: Price; metadata?: Metadata }[]
}

export interface UpdateStoreSettings {
  name?: string
  reservationMs?: number
  metadata?: Metadata
}
