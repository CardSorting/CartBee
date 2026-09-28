import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { PostgresRepository } from '@cartbee/database'
import { createEngine } from '@cartbee/core'
import { createApi } from '@cartbee/api'
import { createNodeServer, nodePrimitives, staticKeyAuth, cartSecretFactory } from '@cartbee/api/node'
import { createCartBee } from '@cartbee/sdk'
import { temporaryPostgres } from './helpers/postgres.mjs'

import { createPaymentRegistry } from '@cartbee/core'
import { createTestProvider } from '@cartbee/payment-test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('plain HTML frontend works over cross-origin HTTP at desktop and mobile widths', { timeout: 45_000 }, async t => {
  const postgres = await temporaryPostgres()
  const testWorkspace = await mkdtemp(join(tmpdir(), 'cartbee-browser-test-'))
  const repo = new PostgresRepository({ connectionString: postgres.connectionString })
  let api, frontend, browser
  t.after(async () => {
    await browser?.close()
    for (const server of [frontend, api]) if (server) await new Promise(resolve => server.close(resolve))
    await repo.close()
    await postgres.close()
    await rm(testWorkspace, { recursive: true, force: true })
  })
  await repo.migrate()
  await repo.provisionStore({ id: 'browser', name: 'Browser test', currency: 'USD' })
  frontend = createServer(async (request, response) => {
    const files = {
      '/': ['index.html', 'text/html'],
      '/main.js': ['main.js', 'text/javascript'],
      '/style.css': ['style.css', 'text/css']
    }
    const file = files[request.url]
    if (!file) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'content-type': file[1] })
    response.end(await readFile(new URL(`../apps/reference-storefront/dist/${file[0]}`, import.meta.url)))
  })
  frontend.listen(0, '127.0.0.1')
  await once(frontend, 'listening')
  const origin = `http://127.0.0.1:${frontend.address().port}`
  const providers = createPaymentRegistry()
  providers.register('browser', 'test', createTestProvider({ callbackSecret: 'browser-test-secret-at-least-32-chars-long', workspaceRoot: testWorkspace }))
  api = createNodeServer(createApi({
    engine: createEngine({ repository: repo, runtime: nodePrimitives, providers }),
    digest: nodePrimitives.digest, requestId: nodePrimitives.id,
    cartSecret: cartSecretFactory('browser-test-secret'.repeat(3)),
    allowedOrigins: [origin],
    authenticate: staticKeyAuth([
      { key: 'public', principal: { storeId: 'browser', actor: { type: 'anonymous', id: 'browser' }, grants: ['products:read', 'carts:create'] } },
      { key: 'operator', principal: { storeId: 'browser', actor: { type: 'operator', id: 'browser-test' }, grants: ['products:write', 'inventory:write', 'events:read'] } }
    ])
  }))
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const endpoint = `http://127.0.0.1:${api.address().port}/v1`
  const admin = createCartBee({ endpoint, key: 'operator' })
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: true
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  await page.getByLabel('API endpoint').fill(endpoint)
  await page.getByLabel('Public key', { exact: true }).fill('invalid')
  await page.getByRole('button', { name: 'Load products' }).click()
  await page.waitForFunction(() => document.querySelector('#status').dataset.error === 'true')
  assert.match(await page.locator('#status').textContent(), /Invalid API key/)
  await page.getByLabel('Public key', { exact: true }).fill('public')
  await page.getByRole('button', { name: 'Load products' }).click()
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('No products yet'))
  const product = await admin.products.create({
    slug: 'browser-shirt', title: 'Browser test shirt',
    variants: [{ title: 'Medium', sku: 'BROWSER-M', price: { amount: 2500, currency: 'USD' } }]
  })
  await admin.inventory.set(product.variants[0].id, 2)
  await page.getByRole('button', { name: 'Load products' }).click()
  await page.getByRole('heading', { name: 'Browser test shirt' }).waitFor()
  await mkdir('.state/verification', { recursive: true })
  for (const [name, width, height] of [['desktop', 1280, 900], ['mobile', 390, 844]]) {
    await page.setViewportSize({ width, height })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflows`)
    assert.ok(await page.getByRole('button', { name: 'Begin checkout for Browser test shirt' }).isVisible())
    await page.screenshot({ path: `.state/verification/${name}.png`, fullPage: true })
  }
  await page.getByRole('button', { name: 'Begin checkout for Browser test shirt' }).click()
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Checkout is ready'))
  assert.equal(await page.evaluate(() => document.activeElement.id), 'complete')
  await page.getByRole('button', { name: 'Pay with test provider' }).click()
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Order confirmed'))
  assert.match(await page.locator('#summary').textContent(), /2500 USD minor units · confirmed · Payment captured/)
  assert.equal(await page.getByRole('button', { name: 'Test payment finished' }).isDisabled(), true)
  const events = (await admin.events.list()).items
  assert.equal(events.filter(event => event.type === 'order.created').length, 1)
  assert.equal(events.filter(event => event.type === 'payment.captured').length, 1)
  assert.equal(events.filter(event => event.type === 'order.confirmed').length, 1)
  assert.equal(events.filter(event => event.type === 'inventory.committed').length, 1)
  assert.deepEqual(errors, [])
})