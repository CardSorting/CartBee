import { mkdir, open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { ensure } from '@cartbee/domain'
import type { PaymentProvider, PaymentResult, ProviderCallback, ProviderOperation, ProviderRefundOperation, RefundResult } from '@cartbee/domain'
import { definePlugin } from '@cartbee/plugin-sdk'

/** No network, cards or money. Results are deterministic across process restarts. */
export function createTestProvider(options: { callbackSecret: string; workspaceRoot: string }): PaymentProvider {
  ensure(options.callbackSecret.length >= 32, 'invalid_input', 'Test callback secret must have at least 32 characters')
  const payment = (input: ProviderOperation, lookup = false): PaymentResult => {
    const mode = input.metadata.outcome ?? 'success'
    const base = { providerReference: `test:${input.paymentId}`, amount: input.amount, currency: input.currency }
    if (mode === 'failure') return { outcome: 'KNOWN_FAILURE', state: 'failed' }
    if (mode === 'unknown_before_execution') return lookup ? { outcome: 'KNOWN_FAILURE', state: 'cancelled' } : { outcome: 'UNKNOWN' }
    if (mode === 'unresolved' || (!lookup && ['timeout','unknown'].includes(String(mode)))) return { outcome: 'UNKNOWN' }
    return { outcome: 'SUCCESS', state: mode === 'requires_action' ? 'requires_action' : mode === 'authorized' && !input.operationKey.endsWith(':capture') ? 'authorized' : 'captured', ...base }
  }
  const refund = (input: ProviderRefundOperation, lookup = false): RefundResult => {
    const mode = input.metadata.outcome ?? 'success'
    if (mode === 'failure') return { outcome: 'KNOWN_FAILURE' }
    if (mode === 'unresolved' || (!lookup && ['timeout','unknown'].includes(String(mode)))) return { outcome: 'UNKNOWN' }
    return { outcome: 'SUCCESS', providerReference: `test-refund:${input.refundId}`, amount: input.amount, currency: input.currency }
  }
  const timeout = (signal: AbortSignal) => new Promise<never>((_,reject) => {
    if (signal.aborted) reject(new Error('Test timeout'))
    else signal.addEventListener('abort',() => reject(new Error('Test timeout')), { once: true })
  })
  const path = (key: string) => join(options.workspaceRoot,createHash('sha256').update(key).digest('hex')+'.json')
  async function lookup<T extends PaymentResult | RefundResult>(key: string): Promise<T | { outcome: 'UNKNOWN' }> {
    try { return JSON.parse(await readFile(path(key),'utf8')) as T }
    catch { return { outcome: 'UNKNOWN' } }
  }
  async function record<T extends PaymentResult | RefundResult>(key: string, result: T): Promise<T | { outcome: 'UNKNOWN' }> {
    await mkdir(options.workspaceRoot,{ recursive: true })
    let file
    try { file = await open(path(key),'wx') }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return lookup<T>(key)
      throw error
    }
    try { await file.writeFile(JSON.stringify(result)); await file.sync() }
    finally { await file.close() }
    return result
  }
  return {
    async createPayment(input) {
      const result = await record(input.operationKey,payment(input,true))
      if (input.metadata.outcome === 'timeout') return timeout(input.signal)
      return ['unknown','unknown_before_execution'].includes(String(input.metadata.outcome)) ? { outcome: 'UNKNOWN' } : result
    },
    async capture(input) { return record(input.operationKey,payment(input,true)) },
    async refund(input) {
      const result = await record(input.operationKey,refund(input,true))
      if (input.metadata.outcome === 'timeout') return timeout(input.signal)
      return input.metadata.outcome === 'unknown' ? { outcome: 'UNKNOWN' } : result
    },
    async getPaymentStatus(input) { return lookup<PaymentResult>(input.operationKey) },
    async getRefundStatus(input) { return lookup<RefundResult>(input.operationKey) },
    async verifyCallback(request) {
      const signature = request.headers['x-test-signature'] ?? ''
      const expected = createHmac('sha256',options.callbackSecret).update(request.body).digest('hex')
      ensure(signature.length === expected.length && timingSafeEqual(Buffer.from(signature),Buffer.from(expected)), 'unauthorized', 'Invalid test callback signature',401)
      try { return JSON.parse(new TextDecoder('utf-8',{ fatal: true }).decode(request.body)) as ProviderCallback }
      catch { throw new Error('Invalid test callback JSON') }
    }
  }
}
export function testPaymentPlugin(options: { callbackSecret: string; workspaceRoot: string }) {
  return definePlugin({ name: 'payment-test', setup(ctx) { ctx.payments.registerProvider('test',createTestProvider(options)) } })
}
export function signTestCallback(event: ProviderCallback, secret: string) {
  const body = JSON.stringify(event)
  return { body, headers: { 'content-type': 'application/json', 'x-test-signature': createHmac('sha256',secret).update(body).digest('hex') } }
}
