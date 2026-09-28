import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { PostgresRepository } from '@cartbee/database'
import { createCartBee } from '@cartbee/sdk'
import { temporaryPostgres } from './helpers/postgres.mjs'
import { buyFromExistingApplication } from './fixtures/external-app.mjs'

test('production Next host serves the complete SDK slice and shuts down cleanly', { timeout: 45_000 }, async t => {
  const postgres = await temporaryPostgres()
  const state = await mkdtemp(join(tmpdir(), 'cartbee-host-'))
  const repo = new PostgresRepository({ connectionString: postgres.connectionString })
  let child
  let exited
  let output = ''
  t.after(async () => {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM')
      const kill = setTimeout(() => child.kill('SIGKILL'), 10_000)
      await exited
      clearTimeout(kill)
    }
    await repo.close()
    await postgres.close()
    await rm(state, { recursive: true, force: true })
  })
  await repo.migrate()
  await repo.provisionStore({ id: 'host-test', name: 'Host test', currency: 'USD' })
  const reservation = createServer()
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const operatorKey = randomBytes(32).toString('hex')
  child = spawn(process.execPath, ['start.mjs'], {
    cwd: new URL('../apps/server/', import.meta.url),
    env: {
      ...process.env, NEXT_TELEMETRY_DISABLED: '1', DATABASE_URL: postgres.connectionString,
      CARTBEE_STORE_ID: 'host-test', CARTBEE_PUBLIC_KEY: 'host-public',
      CARTBEE_OPERATOR_KEY: operatorKey, CART_TOKEN_SECRET: randomBytes(32).toString('hex'),
      CARTBEE_STATE_DIR: state, HOST: '127.0.0.1', PORT: String(port)
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stdout.on('data', chunk => { output += chunk })
  child.stderr.on('data', chunk => { output += chunk })
  exited = once(child, 'exit')
  const end = Date.now() + 20_000
  while (!output.includes('CartBee API:') && Date.now() < end && child.exitCode === null) {
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.match(output, /CartBee API:/, output)
  const endpoint = `http://127.0.0.1:${port}/v1`
  const admin = createCartBee({ endpoint, key: operatorKey })
  const product = await admin.products.create({
    slug: 'host-shirt', title: 'Host shirt',
    variants: [{ title: 'Default', sku: 'HOST', price: { amount: 1200, currency: 'USD' } }]
  })
  await admin.inventory.set(product.variants[0].id, 2)
  const result = await buyFromExistingApplication({ endpoint, key: 'host-public', slug: 'host-shirt' })
  assert.equal(result.order.total, 1200)
  const logDeadline = Date.now() + 5_000
  while (!output.includes(result.order.id) && Date.now() < logDeadline) {
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.ok(output.includes(result.order.id), `Plugin did not execute in the host:\n${output}`)
  child.kill('SIGTERM')
  const kill = setTimeout(() => child.kill('SIGKILL'), 10_000)
  const [code, signal] = await exited
  clearTimeout(kill)
  assert.equal(code, 0, `Host shutdown failed (${signal}):\n${output}`)
})