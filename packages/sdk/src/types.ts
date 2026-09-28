export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type Metadata = { [key: string]: Json }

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
  url?: string
}

export type OrderState = 'open' | 'confirmed' | 'cancelled' | 'completed'
export type PaymentState = 'pending' | 'requires_action' | 'authorized' | 'captured' | 'failed' | 'cancelled' | 'partially_refunded' | 'refunded'
export type Outcome = 'SUCCESS' | 'KNOWN_FAILURE' | 'UNKNOWN'

export interface Order {
  id: string
  checkoutId: string
  cartId: string
  status: OrderState
  paymentStatus: PaymentState
  paymentId: string | null
  fulfillmentId: string | null
  currency: string
  items: LineItem[]
  total: number
  createdAt: string
}

export interface PaymentInput {
  provider: string
  token: string
  metadata?: Metadata
}

export interface Payment {
  id: string
  storeId: string
  orderId: string
  provider: string
  providerReference?: string
  amount: number
  currency: string
  state: PaymentState
  operation: 'create' | 'capture'
  operationKey: string
  outcome?: Outcome
  startedAt?: string
  reconcileAttempts: number
  nextReconcileAt?: string
  lastError?: string
  input: Json
  metadata: Metadata
  createdAt: string
  updatedAt: string
}

export interface RefundInput {
  paymentId: string
  amount?: number
  reason: string
  metadata?: Metadata
}

export interface Refund {
  id: string
  storeId: string
  paymentId: string
  orderId: string
  amount: number
  currency: string
  reason: string
  metadata: Metadata
  providerReference?: string
  state: 'pending' | 'completed' | 'failed'
  operationKey: string
  outcome?: Outcome
  startedAt?: string
  reconcileAttempts: number
  nextReconcileAt?: string
  lastError?: string
  createdAt: string
  updatedAt: string
}

export interface Reservation {
  id: string
  storeId: string
  orderId: string
  state: 'reserved' | 'committed' | 'released'
  expiresAt: string
  createdAt: string
  updatedAt: string
}

export interface Fulfillment {
  id: string
  storeId: string
  orderId: string
  state: 'pending' | 'processing' | 'fulfilled' | 'cancelled'
  outcome?: Outcome
  operationKey: string
  providerReference?: string
  metadata: Metadata
  createdAt: string
  updatedAt: string
}

export interface FulfillmentResolution {
  state: 'fulfilled' | 'cancelled'
  providerReference?: string
  metadata?: Metadata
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
    events?: readonly string[]
    jobs?: readonly string[]
    payments?: readonly string[]
    fulfillments?: readonly ('read' | 'write')[]
  }
  status: 'active' | 'disabled'
}

export interface DomainEvent {
  id: string
  type: string
  schemaVersion: 1
  occurredAt: string
  storeId: string
  context: { actor: { type: string; id: string }; requestId: string }
  entity: { type: string; id: string }
  payload: Record<string, unknown>
}
