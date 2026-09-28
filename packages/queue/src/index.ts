import { createHash } from 'node:crypto'
import { BroccoliDatabaseKernel } from '@noorm/broccolidb'
import { BroccoliQueue } from 'broccoli-queue'
import type { WorkerHandle } from 'broccoli-queue'
import { ensure } from '@cartbee/domain'
import type { Authority, DomainEvent, EventOutbox, EventType, Json, PaymentProviders, RecoveryWork, RecoveryTask, FulfillmentCapabilities } from '@cartbee/domain'
import type { JobContext, PluginContext, PluginInstallation } from '@cartbee/plugin-sdk'

interface Subscription {
  storeId: string
  type: EventType
  queueName: string
  handler: (event: DomainEvent, context: JobContext) => Promise<void>
}
export interface WorkerRuntimeOptions {
  workspaceRoot: string
  outbox: EventOutbox
  plugins?: readonly PluginInstallation[]
  providers?: PaymentProviders
  recovery?: RecoveryWork
  fulfillments?: FulfillmentCapabilities
  leaseDurationMs?: number
  pollMs?: number
  attempts?: number
  retryDelayMs?: number
  onError?: (error: unknown) => void
}

/**
 * One owner per persistent workspace. Queue delivery is at least once.
 * No raw repository, filesystem or unrestricted authority is provided to plugins.
 */
export async function createWorkerRuntime(options: WorkerRuntimeOptions) {
  const db = new BroccoliDatabaseKernel({ workspaceRoot: options.workspaceRoot })
  const queue = new BroccoliQueue({
    db, namespace: 'cartbee',
    defaultJobOptions: {
      attempts: options.attempts ?? 3,
      backoff: { type: 'exponential', delayMs: options.retryDelayMs ?? 1_000, maxDelayMs: 30_000 }
    }
  })
  let closed = false
  const report = (error: unknown) => {
    if (closed && error instanceof Error && error.message.includes('closing')) return
    if (options.onError) options.onError(error)
    else console.error('[cartbee worker]', error)
  }
  queue.on('error', report)
  await queue.start()
  const subscriptions: Subscription[] = []
  const workers: WorkerHandle[] = []
  const installations = new Set<string>()
  const registeredProviders: { storeId: string; name: string }[] = []
  const workerOptions = { leaseDurationMs: options.leaseDurationMs ?? 30_000 }
  try {
    if (options.recovery) workers.push(queue.process<RecoveryTask>('cartbee:recovery', async job => {
      await options.recovery!.run(job.data)
      return null
    }, workerOptions))
    for (const installation of options.plugins ?? []) {
      const { plugin, storeId, grants } = installation
      ensure(/^[a-z0-9][a-z0-9-]{0,47}$/.test(plugin.name), 'invalid_input', 'Invalid plugin name')
      const prefix = createHash('sha256').update(JSON.stringify([storeId, plugin.name])).digest('hex').slice(0, 32)
      ensure(!installations.has(prefix), 'conflict', 'Plugin already installed for this store', 409)
      installations.add(prefix)
      const registeredJobs = new Map<string, string>()
      const registeredEvents = new Set<EventType>()
      let settingUp = true
      const authority = (): Authority => ({ storeId, actor: { type: 'plugin', id: plugin.name },
        requestId: createHash('sha256').update(`${prefix}:${Date.now()}:${Math.random()}`).digest('hex'),
        grants: [ ...(grants.fulfillments?.includes('read') ? ['fulfillments:read' as const] : []),
          ...(grants.fulfillments?.includes('write') ? ['fulfillments:write' as const] : []) ] })
      const fulfillment = (grant: 'read' | 'write') => {
        ensure(options.fulfillments && grants.fulfillments?.includes(grant), 'forbidden', 'Fulfillment capability not granted', 403)
        return options.fulfillments
      }
      const context: PluginContext = {
        payments: {
          registerProvider(name, provider) {
            ensure(settingUp, 'conflict', 'Providers must be registered during setup', 409)
            ensure(options.providers && grants.payments?.includes(name), 'forbidden', 'Payment provider not granted', 403)
            options.providers.register(storeId, name, provider)
            registeredProviders.push({ storeId, name })
          }
        },
        fulfillments: {
          get: id => fulfillment('read').get(authority(),id),
          begin: (id,key) => fulfillment('write').begin(authority(),id,key),
          resolve: (id,result,key) => fulfillment('write').resolve(authority(),id,result,key)
        },
        events: {
          on(type, handler) {
            ensure(settingUp, 'conflict', 'Subscriptions must be registered during setup', 409)
            ensure(grants.events?.includes(type), 'forbidden', `Event not granted: ${type}`, 403)
            ensure(!registeredEvents.has(type), 'conflict', 'Only one handler per event type per plugin', 409)
            registeredEvents.add(type)
            subscriptions.push({
              storeId, type, queueName: `${prefix}:event:${type}`,
              handler: handler as Subscription['handler']
            })
          }
        },
        jobs: {
          register(name, handler) {
            ensure(settingUp, 'conflict', 'Jobs must be registered during setup', 409)
            ensure(/^[a-z0-9][a-z0-9.-]{0,47}$/.test(name), 'invalid_input', 'Invalid job name')
            ensure(grants.jobs?.includes(name), 'forbidden', `Job not granted: ${name}`, 403)
            ensure(!registeredJobs.has(name), 'conflict', 'Job already registered', 409)
            const queueName = `${prefix}:job:${name}`
            registeredJobs.set(name, queueName)
            workers.push(queue.process<Json>(queueName, async (job, ctx) => {
              await handler(job.data, { signal: ctx.signal, idempotencyKey: job.idempotencyKey! })
              return null
            }, workerOptions))
          },
          async enqueue(name, data, { idempotencyKey }) {
            const queueName = registeredJobs.get(name)
            ensure(queueName && grants.jobs?.includes(name), 'forbidden', 'Job not registered or granted', 403)
            return (await queue.add(queueName, data, { idempotencyKey })).id
          }
        }
      }
      plugin.setup(context)
      settingUp = false
    }
    for (const sub of subscriptions) {
      workers.push(queue.process<DomainEvent>(sub.queueName, async (job, ctx) => {
        await sub.handler(job.data, { idempotencyKey: job.idempotencyKey!, signal: ctx.signal })
        return null
      }, workerOptions))
    }
    for (const worker of workers) await worker.start()
  } catch (error) {
    await queue.close()
    await db.stop()
    for (const p of registeredProviders) options.providers?.unregister(p.storeId,p.name)
    throw error
  }

  let running: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  async function dispatch(): Promise<void> {
    if (closed) return
    if (running) return running
    running = (async () => {
      if (options.recovery) for (const task of await options.recovery.pending(100)) {
        await queue.add('cartbee:recovery', task, { idempotencyKey: task.key })
      }
      for (const event of await options.outbox.pending(100)) {
        const targets = subscriptions.filter(sub => sub.storeId === event.storeId && sub.type === event.type)
        for (const sub of targets) {
          await queue.add(sub.queueName, event, { idempotencyKey: event.id })
        }
        // If enqueue fails, this is not reached. A crash before this update safely re-enqueues by key.
        await options.outbox.dispatched(event.id)
      }
    })()
    try { await running } finally { running = undefined }
  }
  function schedule() {
    if (closed) return
    timer = setTimeout(() => {
      void dispatch().catch(report).finally(schedule)
    }, options.pollMs ?? 250)
    timer.unref?.()
  }
  schedule()
  return {
    queue,
    dispatch,
    async close() {
      closed = true
      if (timer) clearTimeout(timer)
      await running?.catch(report)
      await queue.close()
      await db.stop()
      for (const p of registeredProviders) options.providers?.unregister(p.storeId,p.name)
    }
  }
}