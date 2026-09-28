import type {
  Cart, Checkout, CreatedCart, CreateProduct, UpdateProduct, DomainEvent, InventoryItem, ListOptions, Order, Page, Product,
  Payment, PaymentInput, Refund, RefundInput, Fulfillment, FulfillmentResolution,
  ProductStatus, ProductListOptions, OrderState, OrderListOptions,
  ContentEntry, ContentStatus, CreateContentEntry, UpdateContentEntry, ContentListOptions,
  MediaAsset, StoreSettings, UpdateStoreSettings, AttentionItem, PluginInfo, InventoryAdjustInput, Reservation
} from '@cartbee/domain'
export type {
  Cart, Checkout, CreatedCart, CreateProduct, UpdateProduct, DomainEvent, InventoryItem, ListOptions,
  Metadata, Order, Page, Price, Product, ProductVariant, Payment, PaymentInput, PaymentState, Refund, RefundInput, Fulfillment, FulfillmentResolution, Outcome,
  ProductStatus, ProductListOptions, OrderState, OrderListOptions,
  ContentEntry, ContentStatus, CreateContentEntry, UpdateContentEntry, ContentListOptions,
  MediaAsset, StoreSettings, UpdateStoreSettings, AttentionItem, PluginInfo, InventoryAdjustInput, Reservation
} from '@cartbee/domain'

export interface CartBeeOptions {
  /** API base URL, including /v1. */
  endpoint: string
  /** Only a public/storefront key belongs in browser code. */
  key: string
  cartToken?: string
  fetch?: typeof globalThis.fetch
}
export interface RequestOptions { idempotencyKey?: string; cartToken?: string; signal?: AbortSignal }
export class CartBeeError extends Error {
  constructor(
    message: string, public readonly code: string,
    public readonly status: number, public readonly requestId?: string
  ) { super(message); this.name = 'CartBeeError' }
}

/** Fetch-only client: no routes, components, storage, middleware, or rendering conventions. */
export function createCartBee(options: CartBeeOptions) {
  const transport = options.fetch ?? globalThis.fetch
  const endpoint = options.endpoint.replace(/\/+$/, '')
  const cartTokens = new Map<string, string>()
  const checkoutCarts = new Map<string, string>()
  const orderCarts = new Map<string, string>()
  const paymentCarts = new Map<string, string>()
  const fulfillmentCarts = new Map<string, string>()
  const segment = encodeURIComponent

  async function request<T>(method: string, path: string, data?: unknown, config: RequestOptions = {}, cartId?: string): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${options.key}` }
    if (method !== 'GET') headers['idempotency-key'] = config.idempotencyKey ?? globalThis.crypto.randomUUID()
    if (data !== undefined) headers['content-type'] = 'application/json'
    const token = config.cartToken ?? (cartId ? cartTokens.get(cartId) : undefined) ?? options.cartToken
    if (token) headers['x-cart-token'] = token
    const response = await transport(`${endpoint}${path}`, {
      method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }), signal: config.signal
    })
    const result = await response.json()
    if (!response.ok) throw new CartBeeError(
      result.error?.message ?? 'CartBee request failed', result.error?.code ?? 'http_error',
      response.status, result.error?.requestId
    )
    return result as T
  }
  function query(page: ListOptions & { status?: string; search?: string; type?: string } = {}) {
    const params = new URLSearchParams()
    if (page.limit !== undefined) params.set('limit', String(page.limit))
    if (page.cursor) params.set('cursor', page.cursor)
    if (page.status) params.set('status', page.status)
    if (page.search) params.set('search', page.search)
    if (page.type) params.set('type', page.type)
    return params.size ? `?${params}` : ''
  }
  return {
    products: {
      list: (page?: ProductListOptions) => request<Page<Product>>('GET', `/products${query(page)}`),
      get: (idOrSlug: string) => request<Product>('GET', `/products/${segment(idOrSlug)}`),
      create: (input: CreateProduct, config?: RequestOptions) => request<Product>('POST', '/products', input, config),
      update: (id: string, input: UpdateProduct, config?: RequestOptions) => request<Product>('PUT', `/products/${segment(id)}`, input, config),
      archive: (id: string, config?: RequestOptions) => request<Product>('POST', `/products/${segment(id)}/archive`, {}, config),
      unarchive: (id: string, config?: RequestOptions) => request<Product>('POST', `/products/${segment(id)}/unarchive`, {}, config)
    },
    inventory: {
      get: (variantId: string) => request<InventoryItem>('GET', `/inventory/${segment(variantId)}`),
      set: (variantId: string, quantity: number, config?: RequestOptions) =>
        request<InventoryItem>('PUT', `/inventory/${segment(variantId)}`, { quantity }, config),
      adjust: (variantId: string, input: InventoryAdjustInput, config?: RequestOptions) =>
        request<InventoryItem>('POST', `/inventory/${segment(variantId)}/adjust`, input, config),
      reservations: (config?: RequestOptions) =>
        request<Reservation[]>('GET', '/inventory/reservations', undefined, config)
    },
    carts: {
      async create(config?: RequestOptions) {
        const cart = await request<CreatedCart>('POST', '/carts', {}, config)
        cartTokens.set(cart.id, cart.accessToken)
        return cart
      },
      get: (id: string, config?: RequestOptions) => request<Cart>('GET', `/carts/${segment(id)}`, undefined, config, id),
      add: (id: string, input: { variantId: string; quantity?: number }, config?: RequestOptions) =>
        request<Cart>('POST', `/carts/${segment(id)}/items`, input, config, id),
      remove: (id: string, variantId: string, config?: RequestOptions) =>
        request<Cart>('DELETE', `/carts/${segment(id)}/items/${segment(variantId)}`, undefined, config, id)
    },
    checkout: {
      async pay(id: string, input: PaymentInput, config?: RequestOptions) {
        const cartId = checkoutCarts.get(id)
        const payment = await request<Payment>('POST', `/checkout/${segment(id)}/pay`, input, config, cartId)
        if (cartId) paymentCarts.set(payment.id,cartId)
        return payment
      },
      async create(cartId: string, config?: RequestOptions) {
        const checkout = await request<Checkout>('POST', '/checkout', { cartId }, config, cartId)
        checkoutCarts.set(checkout.id, cartId)
        return checkout
      },
      get: (id: string, config?: RequestOptions) =>
        request<Checkout>('GET', `/checkout/${segment(id)}`, undefined, config, checkoutCarts.get(id)),
      async complete(id: string, config?: RequestOptions) {
        const order = await request<Order>('POST', `/checkout/${segment(id)}/complete`, {}, config, checkoutCarts.get(id))
        orderCarts.set(order.id, order.cartId)
        return order
      }
    },
    orders: {
      list: (options?: OrderListOptions, config?: RequestOptions) =>
        request<Page<Order>>('GET', `/orders${query(options)}`, undefined, config),
      async get(id: string, config?: RequestOptions) {
        const order = await request<Order>('GET', `/orders/${segment(id)}`, undefined, config, orderCarts.get(id))
        if (order.paymentId) paymentCarts.set(order.paymentId,order.cartId)
        if (order.fulfillmentId) fulfillmentCarts.set(order.fulfillmentId,order.cartId)
        return order
      },
      cancel: (id: string, config?: RequestOptions) => request<Order>('POST', `/orders/${segment(id)}/cancel`, {}, config)
    },
    payments: {
      get: (id: string, config?: RequestOptions) => request<Payment>('GET', `/payments/${segment(id)}`, undefined, config, paymentCarts.get(id)),
      capture: (id: string, config?: RequestOptions) => request<Payment>('POST', `/payments/${segment(id)}/capture`, {}, config),
      reconcile: (id: string, config?: RequestOptions) => request<Payment>('POST', `/payments/${segment(id)}/reconcile`, {}, config)
    },
    refunds: {
      create: (input: RefundInput, config?: RequestOptions) => request<Refund>('POST', '/refunds', input, config),
      get: (id: string, config?: RequestOptions) => request<Refund>('GET', `/refunds/${segment(id)}`, undefined, config),
      reconcile: (id: string, config?: RequestOptions) => request<Refund>('POST', `/refunds/${segment(id)}/reconcile`, {}, config)
    },
    fulfillments: {
      get: (id: string, config?: RequestOptions) => request<Fulfillment>('GET', `/fulfillments/${segment(id)}`, undefined, config, fulfillmentCarts.get(id)),
      request: (orderId: string, config?: RequestOptions) => request<Fulfillment>('POST', `/orders/${segment(orderId)}/fulfillments`, {}, config),
      begin: (id: string, config?: RequestOptions) => request<{ fulfillment: Fulfillment; claimed: boolean }>('POST', `/fulfillments/${segment(id)}/begin`, {}, config),
      resolve: (id: string, result: FulfillmentResolution, config?: RequestOptions) => request<Fulfillment>('POST', `/fulfillments/${segment(id)}/resolve`, result, config),
      cancel: (id: string, config?: RequestOptions) => request<Fulfillment>('POST', `/fulfillments/${segment(id)}/cancel`, {}, config)
    },
    events: { list: (page?: ListOptions) => request<Page<DomainEvent>>('GET', `/events${query(page)}`) },
    content: {
      list: (options?: ContentListOptions, config?: RequestOptions) =>
        request<Page<ContentEntry>>('GET', `/content${query(options)}`, undefined, config),
      get: (id: string, config?: RequestOptions) =>
        request<ContentEntry>('GET', `/content/${segment(id)}`, undefined, config),
      getBySlug: (type: string, slug: string, config?: RequestOptions) =>
        request<ContentEntry>('GET', `/content/by-slug/${segment(type)}/${segment(slug)}`, undefined, config),
      create: (input: CreateContentEntry, config?: RequestOptions) =>
        request<ContentEntry>('POST', '/content', input, config),
      update: (id: string, input: UpdateContentEntry, config?: RequestOptions) =>
        request<ContentEntry>('PUT', `/content/${segment(id)}`, input, config),
      publish: (id: string, config?: RequestOptions) =>
        request<ContentEntry>('POST', `/content/${segment(id)}/publish`, {}, config),
      archive: (id: string, config?: RequestOptions) =>
        request<ContentEntry>('POST', `/content/${segment(id)}/archive`, {}, config)
    },
    admin: {
      products: {
        list: (options?: ProductListOptions, config?: RequestOptions) =>
          request<Page<Product>>('GET', `/products${query(options)}`, undefined, config),
        get: (idOrSlug: string, config?: RequestOptions) =>
          request<Product>('GET', `/products/${segment(idOrSlug)}`, undefined, config),
        create: (input: CreateProduct, config?: RequestOptions) =>
          request<Product>('POST', '/products', input, config),
        update: (id: string, input: UpdateProduct, config?: RequestOptions) =>
          request<Product>('PUT', `/products/${segment(id)}`, input, config),
        archive: (id: string, config?: RequestOptions) =>
          request<Product>('POST', `/products/${segment(id)}/archive`, {}, config),
        unarchive: (id: string, config?: RequestOptions) =>
          request<Product>('POST', `/products/${segment(id)}/unarchive`, {}, config)
      },
      inventory: {
        get: (variantId: string, config?: RequestOptions) =>
          request<InventoryItem>('GET', `/inventory/${segment(variantId)}`, undefined, config),
        set: (variantId: string, quantity: number, config?: RequestOptions) =>
          request<InventoryItem>('PUT', `/inventory/${segment(variantId)}`, { quantity }, config),
        adjust: (variantId: string, input: InventoryAdjustInput, config?: RequestOptions) =>
          request<InventoryItem>('POST', `/inventory/${segment(variantId)}/adjust`, input, config),
        reservations: (config?: RequestOptions) =>
          request<Reservation[]>('GET', '/inventory/reservations', undefined, config)
      },
      orders: {
        list: (options?: OrderListOptions, config?: RequestOptions) =>
          request<Page<Order>>('GET', `/orders${query(options)}`, undefined, config),
        get: (id: string, config?: RequestOptions) =>
          request<Order>('GET', `/orders/${segment(id)}`, undefined, config),
        cancel: (id: string, config?: RequestOptions) =>
          request<Order>('POST', `/orders/${segment(id)}/cancel`, {}, config)
      },
      operations: {
        list: (config?: RequestOptions) =>
          request<AttentionItem[]>('GET', '/operations', undefined, config)
      },
      plugins: {
        list: (config?: RequestOptions) =>
          request<PluginInfo[]>('GET', '/plugins', undefined, config)
      },
      settings: {
        get: (config?: RequestOptions) =>
          request<StoreSettings>('GET', '/settings', undefined, config),
        update: (input: UpdateStoreSettings, config?: RequestOptions) =>
          request<StoreSettings>('PUT', '/settings', input, config)
      }
    }
  }
}
export type CartBee = ReturnType<typeof createCartBee>