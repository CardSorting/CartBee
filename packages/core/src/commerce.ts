import { canonicalJson, ensure, integer, metadata, object, requireGrant, text } from '@cartbee/domain'
import type {
  Authority, CallbackRequest, Checkout, CommerceRepository, CommerceTransaction, DomainEvent,
  EventPayloads, EventType, Fulfillment, FulfillmentResolution, Json, Order, Payment, PaymentProvider,
  PaymentProviders, PaymentResult, ProviderCallback, ProviderOperation, ProviderRefundOperation,
  RecoveryTask, Refund, RefundResult, RuntimePrimitives
} from '@cartbee/domain'

export function createPaymentRegistry(): PaymentProviders {
  const providers = new Map<string, PaymentProvider>()
  const key = (store: string, name: string) => JSON.stringify([store,name])
  return {
    get: (store, name) => providers.get(key(store,name)),
    register(store, name, provider) {
      ensure(/^[a-z0-9][a-z0-9-]{0,47}$/.test(name), 'invalid_input', 'Invalid provider name')
      ensure(!providers.has(key(store,name)), 'conflict', 'Provider already registered for store', 409)
      ensure(typeof provider.createPayment === 'function' && typeof provider.refund === 'function', 'invalid_input', 'Invalid provider contract')
      providers.set(key(store,name), provider)
    },
    unregister: (store, name) => { providers.delete(key(store,name)) }
  }
}

interface Dependencies {
  repository: CommerceRepository
  runtime: RuntimePrimitives
  providers: PaymentProviders
  reservationMs: number
  operationTimeoutMs: number
  reconcileDelayMs: number
  emit<K extends EventType>(tx: CommerceTransaction, a: Authority, type: K, entity: DomainEvent['entity'], payload: EventPayloads[K]): Promise<void>
  mutate<T>(a: Authority, operation: string, key: string, input: unknown, work: (tx: CommerceTransaction) => Promise<T>): Promise<T>
  ownedCheckout(tx: CommerceTransaction, a: Authority, id: string): Promise<Checkout>
  ownedOrder(tx: CommerceTransaction, a: Authority, id: string): Promise<Order>
}

export function commerceLifecycle(d: Dependencies) {
  const { repository, runtime, providers, emit, mutate } = d
  integer(d.reservationMs, 'reservationMs', 1, 86_400_000)
  integer(d.operationTimeoutMs, 'operationTimeoutMs', 1, 60_000)
  integer(d.reconcileDelayMs, 'reconcileDelayMs', 1, 3_600_000)
  const later = (ms: number) => new Date(Date.parse(runtime.now()) + ms).toISOString()
  const txFor = <T>(a: Authority, work: (tx: CommerceTransaction) => Promise<T>) => repository.transaction(a.storeId,work)
  const service = (storeId: string): Authority => ({ storeId, actor: { type: 'service', id: 'commerce-recovery' }, requestId: runtime.id(), grants: [] })
  const providerFor = (p: Payment) => {
    const provider = providers.get(p.storeId,p.provider)
    ensure(provider, 'conflict', 'Payment provider is not installed for this store', 409)
    return provider
  }
  const freshOperation = (id: string) => ({ operationKey: id, outcome: null, startedAt: null,
    reconcileAttempts: 0, nextReconcileAt: runtime.now(), lastError: null })
  const paymentInput = (p: Payment, signal: AbortSignal): ProviderOperation => ({
    storeId: p.storeId, paymentId: p.id, orderId: p.orderId, operationKey: p.operationKey,
    providerReference: p.providerReference, amount: p.amount, currency: p.currency, metadata: p.input, signal
  })
  const refundInput = (p: Payment, r: Refund, signal: AbortSignal): ProviderRefundOperation => ({
    ...paymentInput(p,signal), refundId: r.id, operationKey: r.operationKey, amount: r.amount,
    providerReference: r.providerReference, paymentReference: p.providerReference, metadata: r.metadata
  })
  async function bounded<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([Promise.resolve().then(() => work(controller.signal)), new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('Provider timeout')) }, d.operationTimeoutMs)
      })])
    } finally { if (timer) clearTimeout(timer) }
  }

  async function reserve(tx: CommerceTransaction, a: Authority, order: Order) {
    const now = runtime.now()
    const reservation = { id: runtime.id(), storeId: a.storeId, orderId: order.id,
      state: 'reserved' as const, expiresAt: later(d.reservationMs), createdAt: now, updatedAt: now }
    for (const line of order.items) {
      const stock = await tx.inventory.get(line.variantId)
      ensure(stock && stock.quantity >= line.quantity, 'out_of_stock', 'Not enough inventory', 409)
      stock.quantity -= line.quantity
      await tx.inventory.set(stock)
    }
    await tx.reservations.save(reservation)
    await emit(tx,a,'inventory.reserved',{ type: 'inventory', id: reservation.id },{ orderId: order.id, reservationId: reservation.id })
  }
  async function release(tx: CommerceTransaction, a: Authority, order: Order) {
    const reservation = await tx.reservations.forOrder(order.id)
    if (!reservation || reservation.state === 'released') return
    for (const line of order.items) {
      const stock = await tx.inventory.get(line.variantId)
      ensure(stock, 'conflict', 'Reserved inventory is missing', 409)
      stock.quantity = integer(stock.quantity + line.quantity, 'released stock', 0, Number.MAX_SAFE_INTEGER)
      await tx.inventory.set(stock)
    }
    reservation.state = 'released'; reservation.updatedAt = runtime.now()
    await tx.reservations.save(reservation)
    await emit(tx,a,'inventory.released',{ type: 'inventory', id: reservation.id },{ orderId: order.id, reservationId: reservation.id })
  }
  async function cancel(tx: CommerceTransaction, a: Authority, order: Order) {
    if (order.status === 'cancelled') return order
    ensure(order.status === 'open' || order.status === 'confirmed', 'conflict', 'Completed orders cannot be cancelled', 409)
    const payment = await tx.payments.forOrder(order.id)
    if (order.status === 'confirmed') ensure(payment?.state === 'refunded', 'conflict', 'Refund captured funds before cancellation', 409)
    const fulfillment = await tx.fulfillments.forOrder(order.id)
    ensure(!fulfillment || ['pending','cancelled'].includes(fulfillment.state), 'conflict', 'Fulfillment has already started', 409)
    if (fulfillment?.state === 'pending') {
      fulfillment.state = 'cancelled'; fulfillment.updatedAt = runtime.now()
      await tx.fulfillments.save(fulfillment)
      await emit(tx,a,'fulfillment.cancelled',{ type: 'fulfillment', id: fulfillment.id },{ fulfillmentId: fulfillment.id, orderId: order.id })
    }
    order.status = 'cancelled'
    await tx.orders.save(order)
    await release(tx,a,order)
    await emit(tx,a,'order.cancelled',{ type: 'order', id: order.id },{ orderId: order.id })
    return order
  }
  async function requestFulfillment(tx: CommerceTransaction, a: Authority, order: Order) {
    const existing = await tx.fulfillments.forOrder(order.id)
    if (existing) return existing
    ensure(order.status === 'confirmed', 'conflict', 'Only confirmed orders can be fulfilled', 409)
    const now = runtime.now(), id = runtime.id()
    const f: Fulfillment = { id, storeId: a.storeId, orderId: order.id, state: 'pending',
      outcome: null, operationKey: `${id}:fulfill`, providerReference: null, metadata: {}, createdAt: now, updatedAt: now }
    await tx.fulfillments.save(f)
    await emit(tx,a,'fulfillment.requested',{ type: 'fulfillment', id },{ fulfillmentId: id, orderId: order.id })
    return f
  }
  async function prepareRefund(tx: CommerceTransaction, a: Authority, p: Payment, amount: number, reason: string, meta: unknown) {
    ensure(['captured','partially_refunded'].includes(p.state), 'conflict', 'Payment has no refundable balance', 409)
    const refunds = await tx.refunds.forPayment(p.id)
    const allocated = refunds.filter(r => r.state !== 'failed').reduce((sum,r) => sum+r.amount,0)
    ensure(amount <= p.amount - allocated, 'conflict', 'Refund exceeds unallocated captured amount', 409)
    const now = runtime.now(), id = runtime.id()
    const r: Refund = { id, storeId: a.storeId, paymentId: p.id, orderId: p.orderId, amount,
      currency: p.currency, reason, metadata: metadata(meta), providerReference: null,
      state: 'pending', ...freshOperation(`${id}:refund`), createdAt: now, updatedAt: now }
    await tx.refunds.save(r)
    await emit(tx,a,'refund.created',{ type: 'refund', id },{ refundId: id, paymentId: p.id, orderId: p.orderId, amount })
    return r
  }
  function resultBase(result: PaymentResult | RefundResult) {
    object(result,'provider result')
    ensure(['SUCCESS','KNOWN_FAILURE','UNKNOWN'].includes(result.outcome), 'invalid_input', 'Provider must classify its outcome')
    if (result.providerReference !== undefined) text(result.providerReference,'providerReference',256)
    metadata(result.metadata)
  }
  function reference(current: string | null, incoming?: string) {
    ensure(!current || !incoming || current === incoming, 'conflict', 'Provider reference changed', 409)
    return incoming ?? current
  }
  async function applyPayment(tx: CommerceTransaction, a: Authority, p: Payment, operationKey: string, result: PaymentResult) {
    resultBase(result)
    if (p.operationKey !== operationKey) return p // Delayed response from a previous operation.
    const terminal = ['captured','partially_refunded','refunded','failed','cancelled'].includes(p.state)
    if (result.outcome === 'SUCCESS') {
      ensure(['pending','requires_action','authorized','captured'].includes(result.state), 'invalid_input', 'Invalid payment state')
      ensure(result.amount === p.amount && result.currency === p.currency, 'conflict', 'Provider amount or currency mismatch', 409)
      text(result.providerReference,'providerReference',256)
    } else if (result.outcome === 'KNOWN_FAILURE') {
      ensure(['failed','cancelled'].includes(result.state), 'invalid_input', 'Invalid failure state')
    }
    const ref = reference(p.providerReference,result.providerReference)
    if (terminal) {
      // Reordered notifications cannot undo a settled money transition.
      if (['failed','cancelled'].includes(p.state)) ensure(result.outcome !== 'SUCCESS' || result.state !== 'captured', 'conflict', 'Capture contradicts a definitive failure', 409)
      return p
    }
    if (result.outcome === 'UNKNOWN' && p.outcome === 'SUCCESS') return p
    if (result.outcome === 'SUCCESS') {
      const rank = { pending: 0, requires_action: 1, authorized: 2, captured: 3 }
      if (rank[result.state] < rank[p.state as keyof typeof rank]) return p
    }
    const previous = p.state
    p.providerReference = ref; p.metadata = metadata(result.metadata ?? p.metadata)
    p.outcome = result.outcome; p.updatedAt = runtime.now()
    if (result.outcome !== 'UNKNOWN') { p.state = result.state; p.lastError = null }
    p.nextReconcileAt = (result.outcome === 'UNKNOWN' || ['pending','requires_action'].includes(p.state)) && p.reconcileAttempts < 5
      ? later(d.reconcileDelayMs * 2 ** p.reconcileAttempts) : null
    await tx.payments.save(p)
    const order = (await tx.orders.get(p.orderId))!
    if (previous !== p.state && ['authorized','captured','failed'].includes(p.state)) {
      await emit(tx,a,`payment.${p.state}` as 'payment.authorized' | 'payment.captured' | 'payment.failed',
        { type: 'payment', id: p.id },{ paymentId: p.id, orderId: p.orderId })
    }
    if (['failed','cancelled'].includes(p.state) && order.status === 'open') await cancel(tx,a,order)
    if (p.state === 'captured') {
      const reservation = await tx.reservations.forOrder(order.id)
      if (order.status === 'open' && reservation?.state === 'reserved' && reservation.expiresAt > runtime.now()) {
        reservation.state = 'committed'; reservation.updatedAt = runtime.now()
        await tx.reservations.save(reservation)
        await emit(tx,a,'inventory.committed',{ type: 'inventory', id: reservation.id },{ orderId: order.id, reservationId: reservation.id })
        order.status = 'confirmed'; await tx.orders.save(order)
        await emit(tx,a,'order.confirmed',{ type: 'order', id: order.id },{ orderId: order.id })
        await requestFulfillment(tx,a,order)
      } else {
        if (order.status === 'open') await cancel(tx,a,order)
        ensure(order.status === 'cancelled', 'conflict', 'Captured order has inconsistent inventory', 409)
        // Atomic with the late capture: recovery can claim this refund once after a crash.
        if (p.amount > 0) await prepareRefund(tx,a,p,p.amount,'Payment captured after order cancellation',{})
      }
    }
    return p
  }
  async function applyRefund(tx: CommerceTransaction, a: Authority, r: Refund, result: RefundResult) {
    resultBase(result)
    if (result.outcome === 'SUCCESS') {
      ensure(result.amount === r.amount && result.currency === r.currency, 'conflict', 'Provider refund amount or currency mismatch', 409)
      text(result.providerReference,'providerReference',256)
    }
    const ref = reference(r.providerReference,result.providerReference)
    if (r.state !== 'pending') {
      ensure(!(r.state === 'failed' && result.outcome === 'SUCCESS'), 'conflict', 'Refund contradicts a definitive failure', 409)
      return r
    }
    r.providerReference = ref; r.outcome = result.outcome; r.updatedAt = runtime.now()
    r.metadata = metadata(result.metadata ?? r.metadata)
    r.nextReconcileAt = result.outcome === 'UNKNOWN' && r.reconcileAttempts < 5 ? later(d.reconcileDelayMs * 2 ** r.reconcileAttempts) : null
    if (result.outcome !== 'UNKNOWN') {
      r.state = result.outcome === 'SUCCESS' ? 'completed' : 'failed'; r.lastError = null
    }
    await tx.refunds.save(r)
    if (r.state !== 'pending') {
      await emit(tx,a,`refund.${r.state}`,{ type: 'refund', id: r.id },{ refundId: r.id, paymentId: r.paymentId, orderId: r.orderId, amount: r.amount })
      if (r.state === 'completed') {
        const p = (await tx.payments.get(r.paymentId))!
        const total = (await tx.refunds.forPayment(p.id)).filter(x => x.state === 'completed').reduce((sum,x) => sum+x.amount,0)
        ensure(total <= p.amount, 'conflict', 'Refund total exceeds captured amount', 409)
        p.state = total === p.amount ? 'refunded' : 'partially_refunded'; p.updatedAt = runtime.now()
        await tx.payments.save(p)
        await emit(tx,a,'payment.refunded',{ type: 'payment', id: p.id },{ paymentId: p.id, orderId: p.orderId, refundId: r.id, amount: r.amount, totalRefunded: total })
      }
    }
    return r
  }

  const inFlightPayments = new Map<string, Promise<Payment>>()
  const inFlightRefunds = new Map<string, Promise<Refund>>()

  async function executePayment(a: Authority, id: string, reconcile = false, manual = false): Promise<Payment> {
    const claim = await txFor(a,async tx => {
      const p = await tx.payments.get(text(id,'paymentId'))
      ensure(p,'not_found','Payment not found',404)
      const provider = providerFor(p)
      if (reconcile) {
        if (!(p.outcome === 'UNKNOWN' || ['pending','requires_action'].includes(p.state)) || p.startedAt === null) return { p }
        if (!manual && (!p.nextReconcileAt || p.nextReconcileAt > runtime.now())) return { p }
        if (p.reconcileAttempts >= 5 || !provider.getPaymentStatus) {
          p.nextReconcileAt = null; p.lastError = 'Reconciliation requires operator/provider attention'; await tx.payments.save(p); return { p }
        }
        p.reconcileAttempts++
      } else {
        if (p.startedAt !== null) return { p }
        const order = (await tx.orders.get(p.orderId))!
        const reservation = await tx.reservations.forOrder(order.id)
        if (order.status !== 'open' || reservation?.state !== 'reserved' || reservation.expiresAt <= runtime.now()) {
          await applyPayment(tx,a,p,p.operationKey,{ outcome: 'KNOWN_FAILURE', state: 'cancelled' })
          return { p }
        }
        p.startedAt = runtime.now(); p.outcome = 'UNKNOWN'
      }
      p.nextReconcileAt = later(d.operationTimeoutMs+d.reconcileDelayMs)
      p.updatedAt = runtime.now(); await tx.payments.save(p)
      return { p, provider }
    })
    if (!claim.provider) return claim.p
    const { p, provider } = claim
    let result: PaymentResult
    let error: string | null = null
    try {
      result = await bounded(signal => reconcile ? provider.getPaymentStatus!(paymentInput(p,signal))
        : p.operation === 'capture' ? provider.capture!(paymentInput(p,signal)) : provider.createPayment(paymentInput(p,signal)))
    } catch { result = { outcome: 'UNKNOWN' }; error = 'Provider threw or timed out; reconcile before further action' }
    try {
      return await txFor(a,async tx => {
        const current = (await tx.payments.get(id))!
        if (current.operationKey === p.operationKey && current.outcome === 'UNKNOWN') current.lastError = error
        return applyPayment(tx,a,current,p.operationKey,result)
      })
    } catch (err) {
      // Persist no guessed failure when a provider returned an invalid/contradictory result.
      if (!(err instanceof Error && 'code' in err && ['invalid_input','conflict'].includes(String(err.code)))) throw err
      return txFor(a,async tx => {
        const current = (await tx.payments.get(id))!
        current.lastError = 'Provider result rejected; reconciliation required'
        await tx.payments.save(current); return current
      })
    }
  }
  function runPayment(a: Authority, id: string, reconcile = false, manual = false): Promise<Payment> {
    if (!reconcile && inFlightPayments.has(id)) return inFlightPayments.get(id)!
    const promise = executePayment(a, id, reconcile, manual)
    if (!reconcile) {
      inFlightPayments.set(id, promise)
      promise.finally(() => inFlightPayments.delete(id))
    }
    return promise
  }
  async function executeRefund(a: Authority, id: string, reconcile = false, manual = false): Promise<Refund> {
    const claim = await txFor(a,async tx => {
      const r = await tx.refunds.get(text(id,'refundId')); ensure(r,'not_found','Refund not found',404)
      const p = (await tx.payments.get(r.paymentId))!, provider = providerFor(p)
      if (r.state !== 'pending') return { r, p }
      if (reconcile) {
        if (r.startedAt === null || (!manual && (!r.nextReconcileAt || r.nextReconcileAt > runtime.now()))) return { r, p }
        if (r.reconcileAttempts >= 5 || !provider.getRefundStatus) {
          r.nextReconcileAt = null; r.lastError = 'Reconciliation requires operator/provider attention'; await tx.refunds.save(r); return { r, p }
        }
        r.reconcileAttempts++
      } else {
        if (r.startedAt !== null) return { r, p }
        r.startedAt = runtime.now(); r.outcome = 'UNKNOWN'
      }
      r.nextReconcileAt = later(d.operationTimeoutMs+d.reconcileDelayMs)
      r.updatedAt = runtime.now(); await tx.refunds.save(r)
      return { r, p, provider }
    })
    if (!claim.provider) return claim.r
    const { r, p, provider } = claim
    let result: RefundResult, error: string | null = null
    try { result = await bounded(signal => reconcile ? provider.getRefundStatus!(refundInput(p,r,signal)) : provider.refund(refundInput(p,r,signal))) }
    catch { result = { outcome: 'UNKNOWN' }; error = 'Provider threw or timed out; reconcile before further action' }
    try {
      return await txFor(a,async tx => {
        const current = (await tx.refunds.get(id))!
        if (current.state === 'pending') current.lastError = error
        return applyRefund(tx,a,current,result)
      })
    } catch (err) {
      if (!(err instanceof Error && 'code' in err && ['invalid_input','conflict'].includes(String(err.code)))) throw err
      return txFor(a,async tx => { const current = (await tx.refunds.get(id))!; current.lastError = 'Provider result rejected; reconciliation required'; await tx.refunds.save(current); return current })
    }
  }
  function runRefund(a: Authority, id: string, reconcile = false, manual = false): Promise<Refund> {
    if (!reconcile && inFlightRefunds.has(id)) return inFlightRefunds.get(id)!
    const promise = executeRefund(a, id, reconcile, manual)
    if (!reconcile) {
      inFlightRefunds.set(id, promise)
      promise.finally(() => inFlightRefunds.delete(id))
    }
    return promise
  }

  const payments = {
    async start(a: Authority, checkoutId: string, input: unknown, key: string) {
      const body = object(input), name = text(body.provider,'provider',48), meta = metadata(body.metadata)
      const id = await mutate(a,`checkout.pay:${checkoutId}`,key,{ provider: name, metadata: meta },async tx => {
        const session = await d.ownedCheckout(tx,a,checkoutId)
        const order = await tx.orders.forCheckout(session.id)
        ensure(order,'conflict','Complete checkout before requesting payment',409)
        const existing = await tx.payments.forOrder(order.id)
        if (existing) {
          ensure(existing.provider === name && canonicalJson(existing.input) === canonicalJson(meta), 'conflict', 'An order has exactly one payment intent',409)
          return existing.id
        }
        ensure(order.status === 'open','conflict','Order is not open',409)
        ensure(providers.get(a.storeId,name),'invalid_input','Provider not installed for this store')
        const now = runtime.now(), id = runtime.id()
        const p: Payment = { id, storeId: a.storeId, orderId: order.id, provider: name, providerReference: null,
          amount: order.total, currency: order.currency, state: 'pending', operation: 'create',
          ...freshOperation(`${id}:create`), input: meta, metadata: {}, createdAt: now, updatedAt: now }
        await tx.payments.save(p)
        await emit(tx,a,'payment.pending',{ type: 'payment', id },{ paymentId: id, orderId: order.id })
        return id
      })
      return runPayment(a,id)
    },
    get(a: Authority, id: string) {
      return txFor(a,async tx => {
        const p = await tx.payments.get(text(id,'paymentId')); ensure(p,'not_found','Payment not found',404)
        if (!a.grants.includes('payments:read')) await d.ownedOrder(tx,a,p.orderId)
        return p
      })
    },
    async capture(a: Authority, id: string, key: string) {
      requireGrant(a,'payments:write')
      await mutate(a,`payments.capture:${id}`,key,null,async tx => {
        const p = await tx.payments.get(id); ensure(p,'not_found','Payment not found',404)
        if (p.operation === 'capture') return p.id
        const order = (await tx.orders.get(p.orderId))!
        ensure(order.status === 'open','conflict','Order is not open',409)
        ensure(p.state === 'authorized','conflict','Only authorized payments can be captured',409)
        ensure(providerFor(p).capture,'conflict','Provider does not support capture',409)
        Object.assign(p,freshOperation(`${id}:capture`)); p.operation = 'capture'; p.updatedAt = runtime.now()
        await tx.payments.save(p); return p.id
      })
      return runPayment(a,id)
    },
    reconcile(a: Authority, id: string) { requireGrant(a,'payments:write'); return runPayment(a,id,true,true) }
  }
  const refunds = {
    async create(a: Authority, input: unknown, key: string) {
      requireGrant(a,'refunds:write')
      const body = object(input), paymentId = text(body.paymentId,'paymentId')
      const amount = integer(body.amount,'amount',1,Number.MAX_SAFE_INTEGER), reason = body.reason === undefined ? '' : text(body.reason,'reason',500), meta = metadata(body.metadata)
      // Money keys are store + operation scoped, so another operator cannot replay a refund with the same key.
      const moneyAuthority = { ...a, actor: { type: 'service' as const, id: 'refund-idempotency' }, grants: [], cartTokenHash: undefined }
      const id = await mutate(moneyAuthority,'refunds.create',key,{ paymentId, amount, reason, metadata: meta },async tx => {
        const p = await tx.payments.get(paymentId); ensure(p,'not_found','Payment not found',404)
        return (await prepareRefund(tx,a,p,amount,reason,meta)).id
      })
      return runRefund(a,id)
    },
    get(a: Authority, id: string) {
      requireGrant(a,'refunds:read')
      return txFor(a,async tx => { const r = await tx.refunds.get(text(id,'refundId')); ensure(r,'not_found','Refund not found',404); return r })
    },
    reconcile(a: Authority, id: string) { requireGrant(a,'refunds:write'); return runRefund(a,id,true,true) }
  }
  const orders = {
    cancel(a: Authority, id: string, key: string) {
      requireGrant(a,'orders:cancel')
      return mutate(a,`orders.cancel:${id}`,key,null,async tx => {
        const order = await tx.orders.get(text(id,'orderId')); ensure(order,'not_found','Order not found',404)
        return cancel(tx,a,order)
      })
    }
  }
  const fulfillments = {
    get(a: Authority, id: string) {
      return txFor(a,async tx => {
        const f = await tx.fulfillments.get(text(id,'fulfillmentId')); ensure(f,'not_found','Fulfillment not found',404)
        if (!a.grants.includes('fulfillments:read')) await d.ownedOrder(tx,a,f.orderId)
        return f
      })
    },
    request(a: Authority, orderId: string, key: string) {
      requireGrant(a,'fulfillments:write')
      return mutate(a,`fulfillments.request:${orderId}`,key,null,async tx => {
        const order = await tx.orders.get(text(orderId,'orderId')); ensure(order,'not_found','Order not found',404)
        return requestFulfillment(tx,a,order)
      })
    },
    begin(a: Authority, id: string, key: string) {
      requireGrant(a,'fulfillments:write'); text(key,'Idempotency-Key',128)
      return txFor(a,async tx => {
        const f = await tx.fulfillments.get(text(id,'fulfillmentId')); ensure(f,'not_found','Fulfillment not found',404)
        if (f.state !== 'pending') return { fulfillment: f, claimed: false }
        const order = (await tx.orders.get(f.orderId))!
        ensure(order.status === 'confirmed','conflict','Order is not confirmed',409)
        f.state = 'processing'; f.outcome = 'UNKNOWN'; f.updatedAt = runtime.now()
        await tx.fulfillments.save(f); return { fulfillment: f, claimed: true }
      })
    },
    resolve(a: Authority, id: string, input: unknown, key: string) {
      requireGrant(a,'fulfillments:write')
      return mutate(a,`fulfillments.resolve:${id}`,key,input,async tx => {
        const body = object(input), outcome = body.outcome
        ensure(outcome === 'SUCCESS' || outcome === 'KNOWN_FAILURE' || outcome === 'UNKNOWN','invalid_input','Explicit outcome required')
        const f = await tx.fulfillments.get(text(id,'fulfillmentId')); ensure(f,'not_found','Fulfillment not found',404)
        if (f.outcome === outcome && ['fulfilled','cancelled'].includes(f.state)) return f
        ensure(f.state === 'processing','conflict','Fulfillment must be processing',409)
        f.outcome = outcome; f.metadata = metadata(body.metadata ?? f.metadata)
        if (body.providerReference !== undefined) f.providerReference = reference(f.providerReference,text(body.providerReference,'providerReference',256))
        f.updatedAt = runtime.now()
        if (outcome !== 'UNKNOWN') {
          f.state = outcome === 'SUCCESS' ? 'fulfilled' : 'cancelled'
          await emit(tx,a,outcome === 'SUCCESS' ? 'fulfillment.completed' : 'fulfillment.cancelled',
            { type: 'fulfillment', id },{ fulfillmentId: id, orderId: f.orderId })
          if (outcome === 'SUCCESS') {
            const order = (await tx.orders.get(f.orderId))!
            ensure(order.status === 'confirmed','conflict','Order is not confirmed',409)
            order.status = 'completed'; await tx.orders.save(order)
            await emit(tx,a,'order.completed',{ type: 'order', id: order.id },{ orderId: order.id })
          }
        }
        await tx.fulfillments.save(f); return f
      })
    },
    cancel(a: Authority, id: string, key: string) {
      requireGrant(a,'fulfillments:write')
      return mutate(a,`fulfillments.cancel:${id}`,key,null,async tx => {
        const f = await tx.fulfillments.get(text(id,'fulfillmentId')); ensure(f,'not_found','Fulfillment not found',404)
        if (f.state === 'cancelled') return f
        ensure(f.state === 'pending','conflict','Reconcile started fulfillment before cancellation',409)
        f.state = 'cancelled'; f.updatedAt = runtime.now(); await tx.fulfillments.save(f)
        await emit(tx,a,'fulfillment.cancelled',{ type: 'fulfillment', id },{ fulfillmentId: id, orderId: f.orderId }); return f
      })
    }
  }
  const callbacks = {
    async receive(storeId: string, name: string, request: CallbackRequest) {
      const provider = providers.get(text(storeId,'storeId'),text(name,'provider',48))
      ensure(provider?.verifyCallback,'not_found','Callback provider not found',404)
      const event: ProviderCallback = await bounded(() => provider.verifyCallback!(request))
      text(event.eventId,'provider event ID',256); text(event.operationKey,'operationKey',256)
      const a = service(storeId)
      return txFor(a,async tx => {
        const fingerprint = runtime.digest(canonicalJson(event))
        const prior = await tx.callbacks.get(name,event.eventId)
        if (prior) { ensure(prior === fingerprint,'conflict','Callback ID reused with different contents',409); return { received: true } }
        if (event.kind === 'payment') {
          const p = await tx.payments.get(text(event.paymentId,'paymentId'))
          ensure(p && p.provider === name,'not_found','Payment not found',404)
          ensure(p.startedAt !== null,'conflict','Payment operation has not started',409)
          await applyPayment(tx,a,p,event.operationKey,event.result)
        } else {
          ensure(event.kind === 'refund','invalid_input','Invalid callback kind')
          const r = await tx.refunds.get(text(event.refundId,'refundId'))
          ensure(r,'not_found','Refund not found',404)
          const p = (await tx.payments.get(r.paymentId))!
          ensure(p.provider === name,'not_found','Refund not found',404)
          ensure(r.startedAt !== null && r.operationKey === event.operationKey,'conflict','Refund operation mismatch',409)
          await applyRefund(tx,a,r,event.result)
        }
        await tx.callbacks.put(name,event.eventId,fingerprint,event)
        return { received: true }
      })
    }
  }
  const recovery = {
    pending: (limit = 100) => repository.recoveryTasks(runtime.now(),integer(limit,'limit',1,100)),
    async run(task: RecoveryTask) {
      const a = service(task.storeId)
      if (task.kind === 'reservation') {
        await txFor(a,async tx => {
          const order = await tx.orders.get(task.id), r = await tx.reservations.forOrder(task.id)
          if (order?.status === 'open' && r?.state === 'reserved' && r.expiresAt <= runtime.now()) await cancel(tx,a,order)
        })
      } else if (task.kind === 'payment') {
        const p = await txFor(a,tx => tx.payments.get(task.id))
        if (p) await runPayment(a,p.id,p.startedAt !== null)
      } else {
        const r = await txFor(a,tx => tx.refunds.get(task.id))
        if (r) await runRefund(a,r.id,r.startedAt !== null)
      }
    }
  }
  return { reserve, payments, refunds, orders, fulfillments, callbacks, recovery }
}
