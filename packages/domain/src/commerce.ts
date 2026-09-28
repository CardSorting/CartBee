import type { Authority, Metadata, Order } from './index.js'

export type Outcome = 'SUCCESS' | 'KNOWN_FAILURE' | 'UNKNOWN'
export type PaymentState = 'pending' | 'requires_action' | 'authorized' | 'captured' | 'failed' | 'cancelled' | 'partially_refunded' | 'refunded'
export type OrderState = 'open' | 'confirmed' | 'cancelled' | 'completed'
export interface Operation {
  operationKey: string
  outcome: Outcome | null
  startedAt: string | null
  reconcileAttempts: number
  nextReconcileAt: string | null
  lastError: string | null
}
export interface Payment extends Operation {
  id: string; storeId: string; orderId: string; provider: string
  providerReference: string | null
  amount: number; currency: string; state: PaymentState
  operation: 'create' | 'capture'
  input: Metadata; metadata: Metadata
  createdAt: string; updatedAt: string
}
export interface Refund extends Operation {
  id: string; storeId: string; paymentId: string; orderId: string
  amount: number; currency: string; reason: string; metadata: Metadata
  providerReference: string | null
  state: 'pending' | 'completed' | 'failed'
  createdAt: string; updatedAt: string
}
export interface Reservation {
  id: string; storeId: string; orderId: string
  state: 'reserved' | 'committed' | 'released'
  expiresAt: string; createdAt: string; updatedAt: string
}
export interface Fulfillment {
  id: string; storeId: string; orderId: string
  state: 'pending' | 'processing' | 'fulfilled' | 'cancelled'
  outcome: Outcome | null; operationKey: string
  providerReference: string | null; metadata: Metadata
  createdAt: string; updatedAt: string
}
export interface PaymentInput { provider: string; metadata?: Metadata }
export interface RefundInput { paymentId: string; amount: number; reason?: string; metadata?: Metadata }
export interface ProviderOperation {
  storeId: string; paymentId: string; orderId: string; operationKey: string
  providerReference: string | null; amount: number; currency: string
  metadata: Metadata; signal: AbortSignal
}
export interface ProviderRefundOperation extends ProviderOperation { refundId: string; paymentReference: string | null }
export type PaymentResult =
  | { outcome: 'SUCCESS'; state: 'pending' | 'requires_action' | 'authorized' | 'captured'; providerReference: string; amount: number; currency: string; metadata?: Metadata }
  | { outcome: 'KNOWN_FAILURE'; state: 'failed' | 'cancelled'; providerReference?: string; metadata?: Metadata }
  | { outcome: 'UNKNOWN'; providerReference?: string; metadata?: Metadata }
export type RefundResult =
  | { outcome: 'SUCCESS'; providerReference: string; amount: number; currency: string; metadata?: Metadata }
  | { outcome: 'KNOWN_FAILURE'; providerReference?: string; metadata?: Metadata }
  | { outcome: 'UNKNOWN'; providerReference?: string; metadata?: Metadata }
export type ProviderCallback =
  | { eventId: string; kind: 'payment'; paymentId: string; operationKey: string; result: PaymentResult }
  | { eventId: string; kind: 'refund'; refundId: string; operationKey: string; result: RefundResult }
export interface CallbackRequest { body: Uint8Array; headers: Readonly<Record<string, string>> }
export interface PaymentProvider {
  createPayment(input: ProviderOperation): Promise<PaymentResult>
  capture?(input: ProviderOperation): Promise<PaymentResult>
  refund(input: ProviderRefundOperation): Promise<RefundResult>
  /** Read-only lookup MUST support operationKey when no provider reference was saved. */
  getPaymentStatus?(input: ProviderOperation): Promise<PaymentResult>
  getRefundStatus?(input: ProviderRefundOperation): Promise<RefundResult>
  /** Authenticate the raw bytes before returning a normalized event. */
  verifyCallback?(request: CallbackRequest): Promise<ProviderCallback>
}
export interface PaymentProviders {
  get(storeId: string, name: string): PaymentProvider | undefined
  register(storeId: string, name: string, provider: PaymentProvider): void
  unregister(storeId: string, name: string): void
}
export interface RecoveryTask {
  key: string; storeId: string; id: string
  kind: 'reservation' | 'payment' | 'refund'
}
export interface RecoveryWork {
  pending(limit?: number): Promise<RecoveryTask[]>
  run(task: RecoveryTask): Promise<void>
}
export interface FulfillmentResolution {
  outcome: Outcome; providerReference?: string; metadata?: Metadata
}
/** Narrow host adapter used to bind plugin authority; no database access. */
export interface FulfillmentCapabilities {
  get(a: Authority, id: string): Promise<Fulfillment>
  begin(a: Authority, id: string, key: string): Promise<{ fulfillment: Fulfillment; claimed: boolean }>
  resolve(a: Authority, id: string, input: FulfillmentResolution, key: string): Promise<Fulfillment>
}
export interface CommerceRecords {
  payments: {
    get(id: string): Promise<Payment | undefined>
    forOrder(id: string): Promise<Payment | undefined>
    save(payment: Payment): Promise<void>
  }
  refunds: {
    get(id: string): Promise<Refund | undefined>
    forPayment(id: string): Promise<Refund[]>
    list(options: { limit: number; cursor: string }): Promise<Refund[]>
    save(refund: Refund): Promise<void>
  }
  reservations: {
    forOrder(id: string): Promise<Reservation | undefined>
    active(limit?: number): Promise<Reservation[]>
    save(reservation: Reservation): Promise<void>
  }
  fulfillments: {
    get(id: string): Promise<Fulfillment | undefined>
    forOrder(id: string): Promise<Fulfillment | undefined>
    save(fulfillment: Fulfillment): Promise<void>
  }
  callbacks: {
    get(provider: string, eventId: string): Promise<string | undefined>
    put(provider: string, eventId: string, fingerprint: string, event: ProviderCallback): Promise<void>
  }
}
