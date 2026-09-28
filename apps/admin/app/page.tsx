'use client'

import React, { useState, useEffect, useCallback, useId } from 'react'
import {
  createCartBee,
  type CartBee,
  type Product,
  type Order,
  type AttentionItem,
  type PluginInfo,
  type StoreSettings,
  type ContentEntry,
  type Reservation,
  type InventoryItem
} from '@cartbee/sdk'

interface EditingVariant {
  id?: string
  productId?: string
  title: string
  sku: string
  price: { amount: number; currency: string }
  metadata?: Record<string, unknown>
  initialStock?: number
}

interface EditingProduct {
  id?: string
  title?: string
  slug?: string
  description?: string
  status?: 'active' | 'archived'
  variants?: EditingVariant[]
}

export default function AdminPage() {
  const [endpoint, setEndpoint] = useState<string>('http://127.0.0.1:3000/v1')
  const [operatorKey, setOperatorKey] = useState<string>('acceptance-operator')
  const [isConfiguring, setIsConfiguring] = useState<boolean>(false)
  
  const [client, setClient] = useState<CartBee | null>(null)
  const [settings, setSettings] = useState<StoreSettings | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'overview' | 'products' | 'orders' | 'inventory' | 'operations' | 'content' | 'plugins' | 'settings'>('overview')

  // Data states
  const [attentionItems, setAttentionItems] = useState<AttentionItem[]>([])
  const [recentOrders, setRecentOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [contentEntries, setContentEntries] = useState<ContentEntry[]>([])
  const [plugins, setPlugins] = useState<PluginInfo[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [inventoryMap, setInventoryMap] = useState<Record<string, number>>({})

  // Modals & form states
  const [editingProduct, setEditingProduct] = useState<EditingProduct | null>(null)
  const [productFormError, setProductFormError] = useState<string | null>(null)
  const [inspectingOrder, setInspectingOrder] = useState<Order | null>(null)
  const [refundOrder, setRefundOrder] = useState<Order | null>(null)
  const [refundAmount, setRefundAmount] = useState<string>('')
  const [refundReason, setRefundReason] = useState<string>('Customer return')
  const [refundConfirmed, setRefundConfirmed] = useState<boolean>(false)
  const [refundError, setRefundError] = useState<string | null>(null)
  const [refundResult, setRefundResult] = useState<string | null>(null)

  const [adjustingVariant, setAdjustingVariant] = useState<{ id: string; title: string; current: number } | null>(null)
  const [adjustMode, setAdjustMode] = useState<'delta' | 'exact'>('delta')
  const [adjustValue, setAdjustValue] = useState<string>('')
  const [adjustReason, setAdjustReason] = useState<string>('Physical count')

  const [editingContent, setEditingContent] = useState<Partial<ContentEntry> | null>(null)
  const [contentFormError, setContentFormError] = useState<string | null>(null)

  const [settingsName, setSettingsName] = useState<string>('')
  const [settingsReservationMs, setSettingsReservationMs] = useState<string>('900000')
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null)

  // Product filters
  const [productSearch, setProductSearch] = useState<string>('')
  const [productStatusFilter, setProductStatusFilter] = useState<'all' | 'active' | 'archived'>('all')

  // Order filter
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all')

  // Content filter
  const [contentTypeFilter, setContentTypeFilter] = useState<string>('')
  const [contentStatusFilter, setContentStatusFilter] = useState<string>('all')

  const [loading, setLoading] = useState<boolean>(false)
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  // Initialize client and connect
  const connect = useCallback(async (ep: string, key: string) => {
    setLoading(true)
    setAuthError(null)
    try {
      const c = createCartBee({ endpoint: ep, key })
      const s = await c.admin.settings.get()
      setClient(c)
      setSettings(s)
      setSettingsName(s.name)
      setSettingsReservationMs(String(s.reservationMs))
      setIsConfiguring(false)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to CartBee'
      setAuthError(msg)
      setClient(null)
      setSettings(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Attempt auto-connect with defaults or env vars if present
    const envEp = process.env.NEXT_PUBLIC_CARTBEE_ENDPOINT || endpoint
    const envKey = process.env.NEXT_PUBLIC_CARTBEE_OPERATOR_KEY || operatorKey
    connect(envEp, envKey)
  }, [connect])

  // Data fetching based on active tab
  const refreshData = useCallback(async () => {
    if (!client) return
    try {
      // Fetch attention items
      const attention = await client.admin.operations.list()
      setAttentionItems(attention)

      // Fetch products
      const pRes = await client.admin.products.list({
        search: productSearch || undefined,
        status: productStatusFilter === 'all' ? undefined : productStatusFilter
      })
      setProducts(pRes.items)

      // Fetch inventory for product variants
      const inv: Record<string, number> = {}
      for (const prod of pRes.items) {
        for (const v of prod.variants) {
          try {
            const item = await client.admin.inventory.get(v.id)
            inv[v.id] = item.quantity
          } catch {
            inv[v.id] = 0
          }
        }
      }
      setInventoryMap(inv)

      // Fetch orders
      const oRes = await client.admin.orders.list({
        status: orderStatusFilter === 'all' ? undefined : (orderStatusFilter as Order['status'])
      })
      setOrders(oRes.items)
      setRecentOrders(oRes.items.slice(0, 5))

      // Fetch active reservations
      const resList = await client.admin.inventory.reservations()
      setReservations(resList)

      // Fetch content
      const cRes = await client.content.list({
        type: contentTypeFilter || undefined,
        status: contentStatusFilter === 'all' ? undefined : (contentStatusFilter as ContentEntry['status'])
      })
      setContentEntries(cRes.items)

      // Fetch plugins
      const plugList = await client.admin.plugins.list()
      setPlugins(plugList)
    } catch (err) {
      console.error('Error refreshing operator data:', err)
    }
  }, [client, productSearch, productStatusFilter, orderStatusFilter, contentTypeFilter, contentStatusFilter])

  useEffect(() => {
    if (client) refreshData()
  }, [client, refreshData])

  // Product Operations
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client || !editingProduct) return
    setProductFormError(null)
    try {
      if (editingProduct.id) {
        // Update product
        await client.admin.products.update(editingProduct.id, {
          title: editingProduct.title,
          slug: editingProduct.slug,
          description: editingProduct.description,
          status: editingProduct.status,
          variants: editingProduct.variants?.map(v => ({
            id: v.id,
            title: v.title,
            sku: v.sku,
            price: v.price
          }))
        })
        setActionNotice({ type: 'success', message: `Product "${editingProduct.title}" updated.` })
      } else {
        // Create product
        const currency = settings?.currency ?? 'USD'
        const created = await client.admin.products.create({
          title: editingProduct.title || 'Untitled',
          slug: editingProduct.slug || 'untitled',
          description: editingProduct.description || '',
          status: editingProduct.status ?? 'active',
          variants: (editingProduct.variants && editingProduct.variants.length > 0)
            ? editingProduct.variants.map(v => ({ title: v.title, sku: v.sku, price: { amount: v.price.amount, currency } }))
            : [{ title: 'Default', sku: `${editingProduct.slug || 'sku'}-default`, price: { amount: 1000, currency } }]
        })

        // If initial inventory was specified for variants
        if (editingProduct.variants) {
          for (let i = 0; i < created.variants.length; i++) {
            const v = created.variants[i]
            const initialQty = (editingProduct.variants[i] as { initialStock?: number })?.initialStock
            if (initialQty && initialQty > 0) {
              await client.admin.inventory.set(v.id, initialQty)
            }
          }
        }
        setActionNotice({ type: 'success', message: `Product "${created.title}" created.` })
      }
      setEditingProduct(null)
      await refreshData()
    } catch (err) {
      setProductFormError(err instanceof Error ? err.message : 'Failed to save product')
    }
  }

  const handleToggleArchiveProduct = async (prod: Product) => {
    if (!client) return
    try {
      if (prod.status === 'active') {
        await client.admin.products.archive(prod.id)
        setActionNotice({ type: 'success', message: `Product "${prod.title}" archived.` })
      } else {
        await client.admin.products.unarchive(prod.id)
        setActionNotice({ type: 'success', message: `Product "${prod.title}" unarchived.` })
      }
      await refreshData()
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Archive action failed' })
    }
  }

  // Inventory Adjustment
  const handleSaveInventory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client || !adjustingVariant) return
    const val = parseInt(adjustValue, 10)
    if (isNaN(val)) return
    try {
      if (adjustMode === 'delta') {
        await client.admin.inventory.adjust(adjustingVariant.id, { delta: val, reason: adjustReason })
      } else {
        await client.admin.inventory.adjust(adjustingVariant.id, { quantity: val, reason: adjustReason })
      }
      setActionNotice({ type: 'success', message: `Inventory adjusted for ${adjustingVariant.title}.` })
      setAdjustingVariant(null)
      setAdjustValue('')
      await refreshData()
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Inventory adjustment failed' })
    }
  }

  // Order & Fulfillment Operations
  const handleCancelOrder = async (order: Order) => {
    if (!client) return
    if (!confirm(`Cancel order ${order.id}?`)) return
    try {
      await client.orders.cancel(order.id)
      setActionNotice({ type: 'success', message: `Order ${order.id} cancelled.` })
      await refreshData()
      if (inspectingOrder?.id === order.id) {
        setInspectingOrder(await client.orders.get(order.id))
      }
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Failed to cancel order' })
    }
  }

  const handleFulfillmentAction = async (order: Order, action: 'request' | 'begin' | 'complete') => {
    if (!client) return
    try {
      if (action === 'request') {
        await client.fulfillments.request(order.id)
        setActionNotice({ type: 'success', message: `Fulfillment requested for order ${order.id}.` })
      } else if (action === 'begin' && order.fulfillmentId) {
        await client.fulfillments.begin(order.fulfillmentId)
        setActionNotice({ type: 'success', message: `Fulfillment begun for order ${order.id}.` })
      } else if (action === 'complete' && order.fulfillmentId) {
        await client.fulfillments.resolve(order.fulfillmentId, { outcome: 'SUCCESS' })
        setActionNotice({ type: 'success', message: `Fulfillment completed for order ${order.id}.` })
      }
      await refreshData()
      if (inspectingOrder?.id === order.id) {
        setInspectingOrder(await client.orders.get(order.id))
      }
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Fulfillment action failed' })
    }
  }

  // Refund Operations
  const handleOpenRefundModal = (order: Order) => {
    setRefundOrder(order)
    setRefundAmount('')
    setRefundReason('Customer return')
    setRefundConfirmed(false)
    setRefundError(null)
    setRefundResult(null)
  }

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client || !refundOrder) return
    if (!refundOrder.paymentId) {
      setRefundError('Order has no payment ID to refund.')
      return
    }
    const amt = parseInt(refundAmount, 10)
    if (isNaN(amt) || amt <= 0) {
      setRefundError('Enter a valid refund amount in minor currency units.')
      return
    }
    setRefundError(null)
    setRefundResult(null)
    try {
      const res = await client.refunds.create({
        paymentId: refundOrder.paymentId,
        amount: amt,
        reason: refundReason
      })
      if (res.outcome === 'SUCCESS') {
        setRefundResult(`Refund completed: ${res.amount} ${res.currency} refunded.`)
      } else if (res.outcome === 'UNKNOWN') {
        setRefundResult(`Provider outcome is UNKNOWN. This refund has been flagged for reconciliation in Operations.`)
      } else {
        setRefundError(`Refund failed with provider.`)
      }
      await refreshData()
      if (inspectingOrder?.id === refundOrder.id) {
        setInspectingOrder(await client.orders.get(refundOrder.id))
      }
    } catch (err) {
      setRefundError(err instanceof Error ? err.message : 'Refund failed')
    }
  }

  // Reconcile Operations
  const handleReconcile = async (item: AttentionItem) => {
    if (!client) return
    try {
      if (item.kind === 'payment') {
        const res = await client.payments.reconcile(item.entityId)
        setActionNotice({ type: 'success', message: `Reconciled payment ${item.entityId}: state is now ${res.state}.` })
      } else if (item.kind === 'refund') {
        const res = await client.refunds.reconcile(item.entityId)
        setActionNotice({ type: 'success', message: `Reconciled refund ${item.entityId}: state is now ${res.state}.` })
      }
      await refreshData()
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Reconciliation failed' })
    }
  }

  // Content Operations
  const handleSaveContent = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client || !editingContent) return
    setContentFormError(null)
    try {
      if (editingContent.id) {
        await client.content.update(editingContent.id, {
          slug: editingContent.slug,
          status: editingContent.status,
          data: editingContent.data,
          metadata: editingContent.metadata
        })
        setActionNotice({ type: 'success', message: `Content "${editingContent.slug}" updated.` })
      } else {
        await client.content.create({
          type: editingContent.type || 'page',
          slug: editingContent.slug || 'untitled',
          status: editingContent.status || 'draft',
          data: editingContent.data || {},
          metadata: editingContent.metadata || {}
        })
        setActionNotice({ type: 'success', message: `Content "${editingContent.slug}" created.` })
      }
      setEditingContent(null)
      await refreshData()
    } catch (err) {
      setContentFormError(err instanceof Error ? err.message : 'Failed to save content')
    }
  }

  const handlePublishContent = async (entry: ContentEntry) => {
    if (!client) return
    try {
      await client.content.publish(entry.id)
      setActionNotice({ type: 'success', message: `Content "${entry.slug}" published.` })
      await refreshData()
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Publish failed' })
    }
  }

  const handleArchiveContent = async (entry: ContentEntry) => {
    if (!client) return
    try {
      await client.content.archive(entry.id)
      setActionNotice({ type: 'success', message: `Content "${entry.slug}" archived.` })
      await refreshData()
    } catch (err) {
      setActionNotice({ type: 'danger', message: err instanceof Error ? err.message : 'Archive failed' })
    }
  }

  // Settings Save
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client) return
    setSettingsNotice(null)
    try {
      const resMs = parseInt(settingsReservationMs, 10)
      const updated = await client.admin.settings.update({
        name: settingsName,
        reservationMs: isNaN(resMs) ? 900000 : resMs
      })
      setSettings(updated)
      setSettingsNotice('Store settings saved successfully.')
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : 'Failed to save settings')
    }
  }

  const formatMoney = (amount: number, curr = settings?.currency ?? 'USD') => {
    return `${(amount / 100).toFixed(2)} ${curr}`
  }

  return (
    <div className="admin-shell">
      {/* Top Header */}
      <header className="admin-header" role="banner">
        <div className="brand-section">
          <span className="brand-title">CartBee Admin</span>
          <span className="brand-sub">
            {settings ? `${settings.name} (${settings.currency})` : 'Disconnected'}
          </span>
        </div>

        <div className="conn-bar">
          {isConfiguring ? (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                id="operator-endpoint-input"
                className="conn-input"
                placeholder="API Endpoint URL"
                value={endpoint}
                onChange={e => setEndpoint(e.target.value)}
                aria-label="CartBee API Endpoint"
              />
              <input
                id="operator-key-input"
                type="password"
                className="conn-input"
                placeholder="Operator API Key"
                value={operatorKey}
                onChange={e => setOperatorKey(e.target.value)}
                aria-label="Operator API Key"
              />
              <button
                id="connect-btn"
                className="btn btn-primary btn-sm"
                onClick={() => connect(endpoint, operatorKey)}
                disabled={loading}
              >
                {loading ? 'Verifying...' : 'Connect'}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setIsConfiguring(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className={`badge ${client ? 'badge-success' : 'badge-danger'}`}>
                {client ? 'Connected' : 'Offline'}
              </span>
              <button
                id="configure-connection-btn"
                className="btn btn-sm"
                onClick={() => setIsConfiguring(true)}
              >
                Change Key
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Navigation Bar */}
      <nav className="nav-bar" role="navigation" aria-label="Main Navigation">
        <button
          id="nav-overview"
          className={`nav-tab ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          Overview
          {attentionItems.length > 0 && <span className="badge-count">{attentionItems.length}</span>}
        </button>
        <button
          id="nav-products"
          className={`nav-tab ${activeTab === 'products' ? 'active' : ''}`}
          onClick={() => setActiveTab('products')}
        >
          Products
        </button>
        <button
          id="nav-orders"
          className={`nav-tab ${activeTab === 'orders' ? 'active' : ''}`}
          onClick={() => setActiveTab('orders')}
        >
          Orders
        </button>
        <button
          id="nav-inventory"
          className={`nav-tab ${activeTab === 'inventory' ? 'active' : ''}`}
          onClick={() => setActiveTab('inventory')}
        >
          Inventory
        </button>
        <button
          id="nav-operations"
          className={`nav-tab ${activeTab === 'operations' ? 'active' : ''}`}
          onClick={() => setActiveTab('operations')}
        >
          Operations
          {attentionItems.length > 0 && <span className="badge-count">{attentionItems.length}</span>}
        </button>
        <button
          id="nav-content"
          className={`nav-tab ${activeTab === 'content' ? 'active' : ''}`}
          onClick={() => setActiveTab('content')}
        >
          Content
        </button>
        <button
          id="nav-plugins"
          className={`nav-tab ${activeTab === 'plugins' ? 'active' : ''}`}
          onClick={() => setActiveTab('plugins')}
        >
          Plugins
        </button>
        <button
          id="nav-settings"
          className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          Settings
        </button>
      </nav>

      {/* Main Content Area */}
      <main className="admin-main" role="main">
        {authError && (
          <div className="alert alert-danger" role="alert">
            <strong>Connection / Authority Error:</strong> {authError}
          </div>
        )}

        {actionNotice && (
          <div className={`alert alert-${actionNotice.type}`} role="status">
            {actionNotice.message}
            <button
              onClick={() => setActionNotice(null)}
              style={{ float: 'right', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {/* TAB: OVERVIEW */}
        {activeTab === 'overview' && (
          <section id="tab-overview-content" aria-labelledby="overview-title">
            <h1 id="overview-title" style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
              Store Overview
            </h1>

            <div className="meta-grid">
              <div className="meta-item">
                <div className="meta-label">Operational Status</div>
                <div className="meta-value">
                  {attentionItems.length > 0 ? (
                    <span style={{ color: 'var(--status-danger-text)' }}>Requires Attention ({attentionItems.length})</span>
                  ) : (
                    <span style={{ color: 'var(--status-success-text)' }}>Operational</span>
                  )}
                </div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Active Products</div>
                <div className="meta-value">{products.filter(p => p.status === 'active').length}</div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Orders</div>
                <div className="meta-value">{orders.length}</div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Active Reservations</div>
                <div className="meta-value">{reservations.length}</div>
              </div>
            </div>

            {/* Exceptional states requiring attention */}
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">Operations Requiring Attention</h2>
                <button className="btn btn-sm" onClick={() => setActiveTab('operations')}>
                  View All Operations
                </button>
              </div>
              <div className="panel-body" style={{ padding: 0 }}>
                {attentionItems.length === 0 ? (
                  <div className="empty-state">
                    <p className="empty-state-title">No operations require attention.</p>
                    <p className="empty-state-desc">All payment, refund, and background jobs are in settled states.</p>
                  </div>
                ) : (
                  <div className="table-wrapper" style={{ border: 'none' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Operation</th>
                          <th>Entity ID</th>
                          <th>State</th>
                          <th>Attempts</th>
                          <th>Details / Error</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attentionItems.map(item => (
                          <tr key={item.id}>
                            <td><span className="badge badge-warning">{item.kind}</span></td>
                            <td className="code-cell">{item.entityId}</td>
                            <td><span className="badge badge-danger">{item.state}</span></td>
                            <td>{item.attempts}</td>
                            <td>{item.lastError || JSON.stringify(item.details)}</td>
                            <td>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => handleReconcile(item)}
                              >
                                Reconcile
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Recent Orders */}
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">Recent Orders</h2>
                <button className="btn btn-sm" onClick={() => setActiveTab('orders')}>
                  View All Orders
                </button>
              </div>
              <div className="panel-body" style={{ padding: 0 }}>
                {recentOrders.length === 0 ? (
                  <div className="empty-state">
                    <p className="empty-state-title">No orders yet.</p>
                    <p className="empty-state-desc">Orders placed via the storefront or API will appear here.</p>
                  </div>
                ) : (
                  <div className="table-wrapper" style={{ border: 'none' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Order ID</th>
                          <th>Date</th>
                          <th>Order</th>
                          <th>Payment</th>
                          <th>Fulfillment</th>
                          <th>Total</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentOrders.map(order => (
                          <tr key={order.id}>
                            <td className="code-cell">{order.id}</td>
                            <td>{new Date(order.createdAt).toLocaleDateString()}</td>
                            <td><span className={`badge badge-${order.status === 'confirmed' ? 'success' : order.status === 'cancelled' ? 'danger' : 'neutral'}`}>{order.status}</span></td>
                            <td><span className={`badge badge-${order.paymentStatus === 'captured' ? 'success' : order.paymentStatus === 'failed' ? 'danger' : 'warning'}`}>{order.paymentStatus}</span></td>
                            <td><span className="badge badge-neutral">{order.fulfillmentId ? 'assigned' : 'pending'}</span></td>
                            <td className="code-cell">{formatMoney(order.total, order.currency)}</td>
                            <td>
                              <button
                                className="btn btn-sm"
                                onClick={() => { setInspectingOrder(order); setActiveTab('orders') }}
                              >
                                Inspect
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB: PRODUCTS */}
        {activeTab === 'products' && (
          <section id="tab-products-content" aria-labelledby="products-title">
            <div className="toolbar">
              <h1 id="products-title" style={{ fontSize: 16, fontWeight: 700 }}>
                Products
              </h1>
              <div className="filter-group">
                <input
                  id="product-search-input"
                  className="filter-input"
                  placeholder="Search products..."
                  value={productSearch}
                  onChange={e => setProductSearch(e.target.value)}
                  aria-label="Search products"
                />
                <select
                  id="product-status-select"
                  className="filter-input"
                  value={productStatusFilter}
                  onChange={e => setProductStatusFilter(e.target.value as 'all' | 'active' | 'archived')}
                  aria-label="Filter by product status"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active Only</option>
                  <option value="archived">Archived Only</option>
                </select>
                <button
                  id="create-product-btn"
                  className="btn btn-primary"
                  onClick={() => setEditingProduct({
                    title: '',
                    slug: '',
                    description: '',
                    status: 'active',
                    variants: [{ id: '', title: 'Default', sku: '', price: { amount: 1000, currency: settings?.currency ?? 'USD' }, metadata: {} }]
                  })}
                >
                  + New Product
                </button>
              </div>
            </div>

            <div className="table-wrapper">
              {products.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">No products yet — create your first product.</p>
                  <p className="empty-state-desc">Products created here will become available to storefront clients via the CartBee SDK.</p>
                  <button
                    className="btn btn-primary"
                    onClick={() => setEditingProduct({
                      title: '',
                      slug: '',
                      description: '',
                      status: 'active',
                      variants: [{ id: '', title: 'Default', sku: '', price: { amount: 1000, currency: settings?.currency ?? 'USD' }, metadata: {} }]
                    })}
                  >
                    Create Product
                  </button>
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Slug</th>
                      <th>Status</th>
                      <th>Variants</th>
                      <th>Price</th>
                      <th>Stock</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map(prod => {
                      const totalStock = prod.variants.reduce((sum, v) => sum + (inventoryMap[v.id] ?? 0), 0)
                      return (
                        <tr key={prod.id}>
                          <td><strong>{prod.title}</strong></td>
                          <td className="code-cell">{prod.slug}</td>
                          <td>
                            <span className={`badge badge-${prod.status === 'active' ? 'success' : 'neutral'}`}>
                              {prod.status}
                            </span>
                          </td>
                          <td>{prod.variants.length}</td>
                          <td className="code-cell">
                            {formatMoney(prod.variants[0]?.price.amount ?? 0, prod.variants[0]?.price.currency)}
                          </td>
                          <td className="code-cell">{totalStock}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                className="btn btn-sm"
                                onClick={() => setEditingProduct({ ...prod })}
                              >
                                Edit
                              </button>
                              <button
                                className="btn btn-sm"
                                onClick={() => handleToggleArchiveProduct(prod)}
                              >
                                {prod.status === 'active' ? 'Archive' : 'Unarchive'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* TAB: ORDERS */}
        {activeTab === 'orders' && (
          <section id="tab-orders-content" aria-labelledby="orders-title">
            <div className="toolbar">
              <h1 id="orders-title" style={{ fontSize: 16, fontWeight: 700 }}>
                Orders
              </h1>
              <div className="filter-group">
                <select
                  id="order-status-filter"
                  className="filter-input"
                  value={orderStatusFilter}
                  onChange={e => setOrderStatusFilter(e.target.value)}
                  aria-label="Filter by order lifecycle status"
                >
                  <option value="all">All Orders</option>
                  <option value="open">Open</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="table-wrapper">
              {orders.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">No orders yet.</p>
                  <p className="empty-state-desc">Orders placed through your checkout flow will be tracked here.</p>
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Order ID</th>
                      <th>Date</th>
                      <th>Order Status</th>
                      <th>Payment Status</th>
                      <th>Fulfillment Status</th>
                      <th>Total</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map(order => (
                      <tr key={order.id}>
                        <td className="code-cell">{order.id}</td>
                        <td>{new Date(order.createdAt).toLocaleString()}</td>
                        <td>
                          <span className={`badge badge-${order.status === 'confirmed' ? 'success' : order.status === 'cancelled' ? 'danger' : 'neutral'}`}>
                            {order.status}
                          </span>
                        </td>
                        <td>
                          <span className={`badge badge-${order.paymentStatus === 'captured' ? 'success' : order.paymentStatus === 'failed' ? 'danger' : 'warning'}`}>
                            {order.paymentStatus}
                          </span>
                        </td>
                        <td>
                          <span className={`badge badge-${order.fulfillmentId ? 'info' : 'neutral'}`}>
                            {order.fulfillmentId ? 'Assigned' : 'Pending'}
                          </span>
                        </td>
                        <td className="code-cell">{formatMoney(order.total, order.currency)}</td>
                        <td>
                          <button
                            className="btn btn-sm"
                            onClick={() => setInspectingOrder(order)}
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* TAB: INVENTORY */}
        {activeTab === 'inventory' && (
          <section id="tab-inventory-content" aria-labelledby="inventory-title">
            <h1 id="inventory-title" style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
              Inventory Management
            </h1>

            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">Available Stock by Variant</h2>
              </div>
              <div className="panel-body" style={{ padding: 0 }}>
                <div className="table-wrapper" style={{ border: 'none' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Variant</th>
                        <th>SKU</th>
                        <th>Available Stock</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.flatMap(prod =>
                        prod.variants.map(v => (
                          <tr key={v.id}>
                            <td><strong>{prod.title}</strong></td>
                            <td>{v.title}</td>
                            <td className="code-cell">{v.sku}</td>
                            <td className="code-cell">
                              <span style={{ fontWeight: 600, color: (inventoryMap[v.id] ?? 0) <= 0 ? 'var(--status-danger-text)' : 'inherit' }}>
                                {inventoryMap[v.id] ?? 0}
                              </span>
                            </td>
                            <td>
                              <button
                                className="btn btn-sm"
                                onClick={() => setAdjustingVariant({
                                  id: v.id,
                                  title: `${prod.title} — ${v.title} (${v.sku})`,
                                  current: inventoryMap[v.id] ?? 0
                                })}
                              >
                                Adjust Stock
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Active reservations */}
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">Active Inventory Reservations</h2>
              </div>
              <div className="panel-body" style={{ padding: 0 }}>
                {reservations.length === 0 ? (
                  <div className="empty-state">
                    <p className="empty-state-title">No active reservations.</p>
                    <p className="empty-state-desc">Inventory is reserved during active checkouts and expires if checkout is abandoned.</p>
                  </div>
                ) : (
                  <div className="table-wrapper" style={{ border: 'none' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Reservation ID</th>
                          <th>Order ID</th>
                          <th>State</th>
                          <th>Expires At</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reservations.map(res => (
                          <tr key={res.id}>
                            <td className="code-cell">{res.id}</td>
                            <td className="code-cell">{res.orderId}</td>
                            <td><span className="badge badge-warning">{res.state}</span></td>
                            <td>{new Date(res.expiresAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB: OPERATIONS / RECONCILIATION */}
        {activeTab === 'operations' && (
          <section id="tab-operations-content" aria-labelledby="operations-title">
            <h1 id="operations-title" style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
              Operations & Reconciliation
            </h1>
            <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
              Exceptional states that require attention: UNKNOWN provider outcomes, failed background tasks, and expired holds.
            </p>

            <div className="table-wrapper">
              {attentionItems.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">No operations require attention.</p>
                  <p className="empty-state-desc">All payment, refund, and queue operations have settled cleanly.</p>
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>Entity ID</th>
                      <th>State</th>
                      <th>Attempts</th>
                      <th>Due / Next Action</th>
                      <th>Error Description</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attentionItems.map(item => (
                      <tr key={item.id}>
                        <td><span className="badge badge-warning">{item.kind}</span></td>
                        <td className="code-cell">{item.entityId}</td>
                        <td><span className="badge badge-danger">{item.state}</span></td>
                        <td>{item.attempts}</td>
                        <td>{item.dueAt ? new Date(item.dueAt).toLocaleTimeString() : 'Immediate'}</td>
                        <td>{item.lastError || JSON.stringify(item.details)}</td>
                        <td>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => handleReconcile(item)}
                          >
                            Reconcile
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* TAB: CONTENT (CMS PRIMITIVES) */}
        {activeTab === 'content' && (
          <section id="tab-content-content" aria-labelledby="content-title">
            <div className="toolbar">
              <h1 id="content-title" style={{ fontSize: 16, fontWeight: 700 }}>
                Structured Content
              </h1>
              <div className="filter-group">
                <input
                  id="content-type-filter"
                  className="filter-input"
                  placeholder="Filter by type (e.g. banner)"
                  value={contentTypeFilter}
                  onChange={e => setContentTypeFilter(e.target.value)}
                  aria-label="Filter by content type"
                />
                <select
                  id="content-status-filter"
                  className="filter-input"
                  value={contentStatusFilter}
                  onChange={e => setContentStatusFilter(e.target.value)}
                  aria-label="Filter by content status"
                >
                  <option value="all">All Statuses</option>
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
                <button
                  id="create-content-btn"
                  className="btn btn-primary"
                  onClick={() => setEditingContent({
                    type: 'page',
                    slug: '',
                    status: 'draft',
                    data: { headline: 'Welcome', body: 'Structured content for your headless storefront.' },
                    metadata: {}
                  })}
                >
                  + New Content Entry
                </button>
              </div>
            </div>

            <div className="table-wrapper">
              {contentEntries.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">No content entries yet — create structured commerce content.</p>
                  <p className="empty-state-desc">CartBee stores structured content entries consumed by your storefront.</p>
                  <button
                    className="btn btn-primary"
                    onClick={() => setEditingContent({
                      type: 'page',
                      slug: '',
                      status: 'draft',
                      data: { headline: 'Welcome', body: 'Structured content for your headless storefront.' },
                      metadata: {}
                    })}
                  >
                    Create Content Entry
                  </button>
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Slug</th>
                      <th>Status</th>
                      <th>Updated At</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contentEntries.map(entry => (
                      <tr key={entry.id}>
                        <td><span className="badge badge-info">{entry.type}</span></td>
                        <td className="code-cell"><strong>{entry.slug}</strong></td>
                        <td>
                          <span className={`badge badge-${entry.status === 'published' ? 'success' : entry.status === 'archived' ? 'danger' : 'neutral'}`}>
                            {entry.status}
                          </span>
                        </td>
                        <td>{new Date(entry.updatedAt).toLocaleString()}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              className="btn btn-sm"
                              onClick={() => setEditingContent({ ...entry })}
                            >
                              Edit
                            </button>
                            {entry.status !== 'published' && (
                              <button
                                className="btn btn-sm btn-primary"
                                onClick={() => handlePublishContent(entry)}
                              >
                                Publish
                              </button>
                            )}
                            {entry.status !== 'archived' && (
                              <button
                                className="btn btn-sm"
                                onClick={() => handleArchiveContent(entry)}
                              >
                                Archive
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* TAB: PLUGINS */}
        {activeTab === 'plugins' && (
          <section id="tab-plugins-content" aria-labelledby="plugins-title">
            <h1 id="plugins-title" style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
              Installed Plugins
            </h1>
            <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
              Plugin installation is configuration-driven. This surface provides operational visibility into granted capabilities and status.
            </p>

            <div className="table-wrapper">
              {plugins.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-title">No plugins reporting failures or installed for this store.</p>
                  <p className="empty-state-desc">Plugins are registered in the server runtime configuration.</p>
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Plugin Name</th>
                      <th>Store ID</th>
                      <th>Status</th>
                      <th>Granted Capabilities</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plugins.map(plug => (
                      <tr key={plug.name}>
                        <td><strong>{plug.name}</strong></td>
                        <td className="code-cell">{plug.storeId}</td>
                        <td><span className="badge badge-success">{plug.status}</span></td>
                        <td>
                          <pre style={{ margin: 0, fontSize: 11, fontFamily: 'var(--font-mono)' }}>
                            {JSON.stringify(plug.grants)}
                          </pre>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* TAB: SETTINGS */}
        {activeTab === 'settings' && (
          <section id="tab-settings-content" aria-labelledby="settings-title">
            <h1 id="settings-title" style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
              Store Settings
            </h1>

            {settingsNotice && (
              <div className="alert alert-info">{settingsNotice}</div>
            )}

            <form onSubmit={handleSaveSettings} style={{ maxWidth: 540 }}>
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">Store Identity</h2>
                </div>
                <div className="panel-body">
                  <div className="form-group">
                    <label className="form-label" htmlFor="setting-store-id">Store ID</label>
                    <input
                      id="setting-store-id"
                      className="form-control"
                      value={settings?.id ?? ''}
                      disabled
                      aria-disabled="true"
                    />
                    <div className="form-hint">Store identifier is immutable.</div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="setting-store-name">Store Name</label>
                    <input
                      id="setting-store-name"
                      className="form-control"
                      value={settingsName}
                      onChange={e => setSettingsName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="setting-currency">Store Currency</label>
                    <input
                      id="setting-currency"
                      className="form-control"
                      value={settings?.currency ?? 'USD'}
                      disabled
                      aria-disabled="true"
                    />
                    <div className="form-hint">Currency is an engine invariant and cannot be modified.</div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="setting-reservation">Inventory Hold Duration (ms)</label>
                    <input
                      id="setting-reservation"
                      type="number"
                      className="form-control"
                      value={settingsReservationMs}
                      onChange={e => setSettingsReservationMs(e.target.value)}
                      min="1000"
                      max="86400000"
                      required
                    />
                    <div className="form-hint">Duration of bounded stock reservations during checkout (e.g. 900000 = 15 minutes).</div>
                  </div>

                  <button id="save-settings-btn" type="submit" className="btn btn-primary">
                    Save Settings
                  </button>
                </div>
              </div>
            </form>

            <div className="panel" style={{ maxWidth: 540 }}>
              <div className="panel-header">
                <h2 className="panel-title">Configured Payment Providers</h2>
              </div>
              <div className="panel-body">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <strong>Test Provider (@cartbee/payment-test)</strong>
                    <div className="form-hint">Deterministic simulated payments and refunds for development.</div>
                  </div>
                  <span className="badge badge-success">Ready</span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* MODAL: PRODUCT CREATE / EDIT */}
        {editingProduct && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="product-modal-title">
            <div className="modal-content">
              <form onSubmit={handleSaveProduct}>
                <div className="modal-header">
                  <h2 id="product-modal-title" className="panel-title">
                    {editingProduct.id ? 'Edit Product' : 'Create Product'}
                  </h2>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditingProduct(null)}
                    aria-label="Close dialog"
                  >
                    ×
                  </button>
                </div>
                <div className="modal-body">
                  {productFormError && <div className="alert alert-danger">{productFormError}</div>}

                  <div className="form-group">
                    <label className="form-label" htmlFor="prod-form-title">Product Title</label>
                    <input
                      id="prod-form-title"
                      className="form-control"
                      value={editingProduct.title ?? ''}
                      onChange={e => setEditingProduct({ ...editingProduct, title: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="prod-form-slug">Slug (URL-safe identifier)</label>
                    <input
                      id="prod-form-slug"
                      className="form-control"
                      value={editingProduct.slug ?? ''}
                      onChange={e => setEditingProduct({ ...editingProduct, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                      required
                    />
                    <div className="form-hint">Lowercase words separated by hyphens (e.g. coffee-beans)</div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="prod-form-desc">Description</label>
                    <textarea
                      id="prod-form-desc"
                      className="form-control"
                      value={editingProduct.description ?? ''}
                      onChange={e => setEditingProduct({ ...editingProduct, description: e.target.value })}
                      maxLength={2000}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="prod-form-status">Status</label>
                    <select
                      id="prod-form-status"
                      className="form-control"
                      value={editingProduct.status ?? 'active'}
                      onChange={e => setEditingProduct({ ...editingProduct, status: e.target.value as 'active' | 'archived' })}
                    >
                      <option value="active">Active</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>

                  <div style={{ marginTop: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <label className="form-label" style={{ margin: 0 }}>Product Variants</label>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const vars = editingProduct.variants ?? []
                          setEditingProduct({
                            ...editingProduct,
                            variants: [
                              ...vars,
                              {
                                id: '',
                                title: `Variant ${vars.length + 1}`,
                                sku: `${editingProduct.slug || 'sku'}-v${vars.length + 1}`,
                                price: { amount: 1000, currency: settings?.currency ?? 'USD' },
                                metadata: {}
                              }
                            ]
                          })
                        }}
                      >
                        + Add Variant
                      </button>
                    </div>

                    {editingProduct.variants?.map((v, idx) => (
                      <div key={idx} style={{ background: 'var(--bg-subtle)', padding: 8, borderRadius: 4, marginBottom: 8 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 6 }}>
                          <div>
                            <label className="form-label" style={{ fontSize: 11 }} htmlFor={`var-title-${idx}`}>Variant Title</label>
                            <input
                              id={`var-title-${idx}`}
                              className="form-control"
                              value={v.title}
                              onChange={e => {
                                const copy = [...(editingProduct.variants ?? [])]
                                copy[idx] = { ...copy[idx], title: e.target.value }
                                setEditingProduct({ ...editingProduct, variants: copy })
                              }}
                              required
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: 11 }} htmlFor={`var-sku-${idx}`}>SKU</label>
                            <input
                              id={`var-sku-${idx}`}
                              className="form-control"
                              value={v.sku}
                              onChange={e => {
                                const copy = [...(editingProduct.variants ?? [])]
                                copy[idx] = { ...copy[idx], sku: e.target.value }
                                setEditingProduct({ ...editingProduct, variants: copy })
                              }}
                              required
                            />
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div>
                            <label className="form-label" style={{ fontSize: 11 }} htmlFor={`var-price-${idx}`}>
                              Price ({v.price.currency} minor units)
                            </label>
                            <input
                              id={`var-price-${idx}`}
                              type="number"
                              className="form-control"
                              value={v.price.amount}
                              onChange={e => {
                                const copy = [...(editingProduct.variants ?? [])]
                                copy[idx] = {
                                  ...copy[idx],
                                  price: { ...copy[idx].price, amount: parseInt(e.target.value, 10) || 0 }
                                }
                                setEditingProduct({ ...editingProduct, variants: copy })
                              }}
                              min="0"
                              required
                            />
                          </div>

                          {!editingProduct.id && (
                            <div>
                              <label className="form-label" style={{ fontSize: 11 }} htmlFor={`var-stock-${idx}`}>Initial Stock</label>
                              <input
                                id={`var-stock-${idx}`}
                                type="number"
                                className="form-control"
                                defaultValue={(v as { initialStock?: number }).initialStock ?? 10}
                                onChange={e => {
                                  const copy = [...(editingProduct.variants ?? [])] as Array<{ initialStock?: number }>
                                  copy[idx].initialStock = parseInt(e.target.value, 10) || 0
                                  setEditingProduct({ ...editingProduct, variants: copy as Product['variants'] })
                                }}
                                min="0"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setEditingProduct(null)}>
                    Cancel
                  </button>
                  <button id="submit-product-form-btn" type="submit" className="btn btn-primary">
                    {editingProduct.id ? 'Save Changes' : 'Create Product'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: INSPECT ORDER */}
        {inspectingOrder && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="order-modal-title">
            <div className="modal-content">
              <div className="modal-header">
                <h2 id="order-modal-title" className="panel-title">Order Details: {inspectingOrder.id}</h2>
                <button type="button" className="btn btn-sm" onClick={() => setInspectingOrder(null)} aria-label="Close dialog">×</button>
              </div>
              <div className="modal-body">
                <div className="meta-grid" style={{ marginBottom: 12 }}>
                  <div className="meta-item">
                    <div className="meta-label">ORDER LIFECYCLE</div>
                    <div className="meta-value">{inspectingOrder.status}</div>
                  </div>
                  <div className="meta-item">
                    <div className="meta-label">PAYMENT</div>
                    <div className="meta-value">{inspectingOrder.paymentStatus}</div>
                  </div>
                  <div className="meta-item">
                    <div className="meta-label">FULFILLMENT</div>
                    <div className="meta-value">{inspectingOrder.fulfillmentId ? 'Assigned' : 'None'}</div>
                  </div>
                </div>

                <div className="panel" style={{ marginBottom: 12 }}>
                  <div className="panel-header"><h3 className="panel-title">Line Items</h3></div>
                  <div className="panel-body" style={{ padding: 0 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th>SKU</th>
                          <th>Qty</th>
                          <th>Unit Price</th>
                          <th>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inspectingOrder.items.map((line, idx) => (
                          <tr key={idx}>
                            <td>{line.productTitle} ({line.variantTitle})</td>
                            <td className="code-cell">{line.sku}</td>
                            <td>{line.quantity}</td>
                            <td className="code-cell">{formatMoney(line.unitPrice.amount, line.unitPrice.currency)}</td>
                            <td className="code-cell">{formatMoney(line.total, line.unitPrice.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Operator Actions for Order */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                  {inspectingOrder.status === 'open' && (
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => handleCancelOrder(inspectingOrder)}
                    >
                      Cancel Order
                    </button>
                  )}

                  {inspectingOrder.paymentStatus === 'captured' && (
                    <button
                      id="inspect-issue-refund-btn"
                      className="btn btn-sm"
                      onClick={() => handleOpenRefundModal(inspectingOrder)}
                    >
                      Issue Refund
                    </button>
                  )}

                  {!inspectingOrder.fulfillmentId && inspectingOrder.paymentStatus === 'captured' && (
                    <button
                      id="inspect-request-fulfillment-btn"
                      className="btn btn-sm btn-primary"
                      onClick={() => handleFulfillmentAction(inspectingOrder, 'request')}
                    >
                      Request Fulfillment
                    </button>
                  )}

                  {inspectingOrder.fulfillmentId && (
                    <>
                      <button
                        className="btn btn-sm"
                        onClick={() => handleFulfillmentAction(inspectingOrder, 'begin')}
                      >
                        Begin Fulfillment
                      </button>
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => handleFulfillmentAction(inspectingOrder, 'complete')}
                      >
                        Complete Fulfillment
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn" onClick={() => setInspectingOrder(null)}>Close</button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: SERIOUS REFUND WORKFLOW */}
        {refundOrder && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="refund-modal-title">
            <div className="modal-content">
              <form onSubmit={handleSubmitRefund}>
                <div className="modal-header">
                  <h2 id="refund-modal-title" className="panel-title">Issue Refund for Order {refundOrder.id}</h2>
                  <button type="button" className="btn btn-sm" onClick={() => setRefundOrder(null)} aria-label="Close dialog">×</button>
                </div>
                <div className="modal-body">
                  <div className="alert alert-warning" style={{ fontSize: 11 }}>
                    <strong>Caution:</strong> Refunds directly trigger external payment provider transactions and cannot be undone.
                  </div>

                  <div className="meta-grid" style={{ marginBottom: 12 }}>
                    <div className="meta-item">
                      <div className="meta-label">Captured Amount</div>
                      <div className="meta-value">{formatMoney(refundOrder.total, refundOrder.currency)}</div>
                    </div>
                    <div className="meta-item">
                      <div className="meta-label">Payment ID</div>
                      <div className="meta-value" style={{ fontSize: 11 }}>{refundOrder.paymentId ?? 'N/A'}</div>
                    </div>
                  </div>

                  {refundError && <div className="alert alert-danger">{refundError}</div>}
                  {refundResult && <div className="alert alert-success">{refundResult}</div>}

                  <div className="form-group">
                    <label className="form-label" htmlFor="refund-amt-input">
                      Refund Amount ({refundOrder.currency} in minor integer units, e.g. 1000 = $10.00)
                    </label>
                    <input
                      id="refund-amt-input"
                      type="number"
                      className="form-control"
                      value={refundAmount}
                      onChange={e => setRefundAmount(e.target.value)}
                      min="1"
                      max={refundOrder.total}
                      required
                    />
                    <div className="form-hint">Maximum refundable: {formatMoney(refundOrder.total, refundOrder.currency)}</div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="refund-reason-input">Reason</label>
                    <input
                      id="refund-reason-input"
                      className="form-control"
                      value={refundReason}
                      onChange={e => setRefundReason(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group" style={{ marginTop: 12 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        id="refund-confirm-checkbox"
                        type="checkbox"
                        checked={refundConfirmed}
                        onChange={e => setRefundConfirmed(e.target.checked)}
                        required
                      />
                      <span>I explicitly confirm issuing this provider refund.</span>
                    </label>
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setRefundOrder(null)}>Cancel</button>
                  <button
                    id="submit-refund-btn"
                    type="submit"
                    className="btn btn-danger"
                    disabled={!refundConfirmed || !refundAmount}
                  >
                    Submit Refund
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: INVENTORY ADJUSTMENT */}
        {adjustingVariant && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="adjust-modal-title">
            <div className="modal-content">
              <form onSubmit={handleSaveInventory}>
                <div className="modal-header">
                  <h2 id="adjust-modal-title" className="panel-title">Adjust Inventory</h2>
                  <button type="button" className="btn btn-sm" onClick={() => setAdjustingVariant(null)} aria-label="Close dialog">×</button>
                </div>
                <div className="modal-body">
                  <div style={{ marginBottom: 12 }}>
                    <strong>{adjustingVariant.title}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Current stock: {adjustingVariant.current}</div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="adjust-mode-select">Adjustment Type</label>
                    <select
                      id="adjust-mode-select"
                      className="form-control"
                      value={adjustMode}
                      onChange={e => setAdjustMode(e.target.value as 'delta' | 'exact')}
                    >
                      <option value="delta">Add or subtract delta (+/-)</option>
                      <option value="exact">Set exact available quantity</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="adjust-value-input">
                      {adjustMode === 'delta' ? 'Delta (e.g. +10 or -5)' : 'Exact Quantity'}
                    </label>
                    <input
                      id="adjust-value-input"
                      type="number"
                      className="form-control"
                      value={adjustValue}
                      onChange={e => setAdjustValue(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="adjust-reason-input">Reason</label>
                    <input
                      id="adjust-reason-input"
                      className="form-control"
                      value={adjustReason}
                      onChange={e => setAdjustReason(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setAdjustingVariant(null)}>Cancel</button>
                  <button id="submit-adjust-btn" type="submit" className="btn btn-primary">Save Adjustment</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: CONTENT CREATE / EDIT */}
        {editingContent && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="content-modal-title">
            <div className="modal-content">
              <form onSubmit={handleSaveContent}>
                <div className="modal-header">
                  <h2 id="content-modal-title" className="panel-title">
                    {editingContent.id ? 'Edit Content Entry' : 'Create Content Entry'}
                  </h2>
                  <button type="button" className="btn btn-sm" onClick={() => setEditingContent(null)} aria-label="Close dialog">×</button>
                </div>
                <div className="modal-body">
                  {contentFormError && <div className="alert alert-danger">{contentFormError}</div>}

                  <div className="form-group">
                    <label className="form-label" htmlFor="content-type-input">Content Type</label>
                    <input
                      id="content-type-input"
                      className="form-control"
                      value={editingContent.type ?? ''}
                      onChange={e => setEditingContent({ ...editingContent, type: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                      disabled={!!editingContent.id}
                      required
                    />
                    <div className="form-hint">Type name (e.g. banner, page, announcement, article)</div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="content-slug-input">Slug</label>
                    <input
                      id="content-slug-input"
                      className="form-control"
                      value={editingContent.slug ?? ''}
                      onChange={e => setEditingContent({ ...editingContent, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="content-status-select">Status</label>
                    <select
                      id="content-status-select"
                      className="form-control"
                      value={editingContent.status ?? 'draft'}
                      onChange={e => setEditingContent({ ...editingContent, status: e.target.value as ContentEntry['status'] })}
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="content-data-input">Structured JSON Data</label>
                    <textarea
                      id="content-data-input"
                      className="form-control"
                      value={typeof editingContent.data === 'object' ? JSON.stringify(editingContent.data, null, 2) : ''}
                      onChange={e => {
                        try {
                          const parsed = JSON.parse(e.target.value)
                          setEditingContent({ ...editingContent, data: parsed })
                          setContentFormError(null)
                        } catch {
                          setContentFormError('Invalid JSON format in structured data.')
                        }
                      }}
                      rows={6}
                    />
                    <div className="form-hint">Portable structured data payload rendered by external storefronts.</div>
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn" onClick={() => setEditingContent(null)}>Cancel</button>
                  <button id="submit-content-btn" type="submit" className="btn btn-primary">Save Content</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
