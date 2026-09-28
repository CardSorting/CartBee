import type { DomainEvent, EventType, Json, PaymentProvider, Fulfillment, FulfillmentResolution } from '@cartbee/domain'
export type { DomainEvent, EventType, Json, PaymentProvider, PaymentResult, RefundResult, ProviderOperation, ProviderRefundOperation, ProviderCallback } from '@cartbee/domain'

export interface JobContext {
  /** Stable across retries. Use this with the external system's idempotency mechanism. */
  idempotencyKey: string
  signal: AbortSignal
}
export interface PluginContext {
  payments: { registerProvider(name: string, provider: PaymentProvider): void }
  fulfillments: {
    get(id: string): Promise<Fulfillment>
    begin(id: string, idempotencyKey: string): Promise<{ fulfillment: Fulfillment; claimed: boolean }>
    resolve(id: string, result: FulfillmentResolution, idempotencyKey: string): Promise<Fulfillment>
  }
  events: {
    on<K extends EventType>(type: K, handler: (event: DomainEvent<K>, context: JobContext) => Promise<void>): void
  }
  jobs: {
    register(name: string, handler: (data: Json, context: JobContext) => Promise<void>): void
    enqueue(name: string, data: Json, options: { idempotencyKey: string }): Promise<string>
  }
}
export interface Plugin { name: string; setup(context: PluginContext): void }
export interface PluginInstallation {
  plugin: Plugin
  /** Host-owned grants, never taken from plugin declarations. */
  storeId: string
  grants: { events?: readonly EventType[]; jobs?: readonly string[]; payments?: readonly string[]; fulfillments?: readonly ('read' | 'write')[] }
}
export function definePlugin(plugin: Plugin): Plugin { return plugin }