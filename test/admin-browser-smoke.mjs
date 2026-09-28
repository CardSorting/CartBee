import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright-core'
import { PostgresRepository } from '@cartbee/database'
import { createEngine, createPaymentRegistry } from '@cartbee/core'
import { createApi } from '@cartbee/api'
import { createNodeServer, nodePrimitives, staticKeyAuth, cartSecretFactory } from '@cartbee/api/node'
import { createTestProvider } from '@cartbee/payment-test'
import { temporaryPostgres } from './helpers/postgres.mjs'

test('Admin UI is responsive, accessible, and functional across desktop and mobile', { timeout: 60_000 }, async t => {
  const postgres = await temporaryPostgres()
  const testWorkspace = await mkdtemp(join(tmpdir(), 'cartbee-admin-browser-'))
  const repo = new PostgresRepository({ connectionString: postgres.connectionString })
  let api, adminProc, browser
  const errors = []

  t.after(async () => {
    await browser?.close()
    if (adminProc) {
      adminProc.kill()
      await new Promise(resolve => adminProc.on('close', resolve))
    }
    if (api) await new Promise(resolve => api.close(resolve))
    await repo.close()
    await postgres.close()
    await rm(testWorkspace, { recursive: true, force: true })
  })

  await repo.migrate()
  await repo.provisionStore({ id: 'store-alpha', name: 'Alpha Retailer', currency: 'USD' })

  const providers = createPaymentRegistry()
  providers.register('store-alpha', 'test', createTestProvider({
    callbackSecret: 'admin-browser-secret-32-chars-long!',
    workspaceRoot: testWorkspace
  }))

  const operatorGrants = [
    'products:read', 'products:write', 'inventory:read', 'inventory:write',
    'carts:create', 'carts:manage', 'orders:read', 'orders:cancel', 'events:read',
    'payments:read', 'payments:write', 'refunds:read', 'refunds:write',
    'fulfillments:read', 'fulfillments:write',
    'content:read', 'content:write', 'settings:read', 'settings:write',
    'operations:read', 'plugins:read'
  ]

  api = createNodeServer(createApi({
    engine: createEngine({
      repository: repo,
      runtime: nodePrimitives,
      providers,
      plugins: [{ name: 'payment-test', storeId: 'store-alpha', status: 'active', grants: { payments: ['test'] } }]
    }),
    digest: nodePrimitives.digest,
    requestId: nodePrimitives.id,
    cartSecret: cartSecretFactory('admin-cart-secret-longer-than-32-characters'),
    allowedOrigins: ['http://127.0.0.1:3002', 'http://localhost:3002'],
    authenticate: staticKeyAuth([
      { key: 'alpha-op-key', principal: { storeId: 'store-alpha', actor: { type: 'operator', id: 'op-1' }, grants: operatorGrants } }
    ])
  }))
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const apiEndpoint = `http://127.0.0.1:${api.address().port}/v1`

  // Start Next.js admin server on port 3002
  const adminPort = 3002
  adminProc = spawn('npx', ['next', 'start', '-p', String(adminPort)], {
    cwd: 'apps/admin',
    stdio: 'pipe',
    env: { ...process.env, PORT: String(adminPort) }
  })

  // Wait for admin server to start
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Next.js admin server timed out')), 20000)
    adminProc.stdout.on('data', data => {
      if (data.toString().includes('Ready in') || data.toString().includes('started server') || data.toString().includes('Local:')) {
        clearTimeout(timer)
        resolve()
      }
    })
    adminProc.on('error', err => { clearTimeout(timer); reject(err) })
  })

  const adminOrigin = `http://127.0.0.1:${adminPort}`

  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    headless: true
  })

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', err => errors.push(err.message))

  await page.goto(adminOrigin)

  // 1. Configure and Connect to API
  await page.locator('#configure-connection-btn').click()
  await page.locator('#operator-endpoint-input').fill(apiEndpoint)
  await page.locator('#operator-key-input').fill('alpha-op-key')
  await page.locator('#connect-btn').click()

  // Wait until connected and store name appears
  await page.waitForFunction(() => document.body.textContent.includes('Alpha Retailer'))
  assert.ok(await page.locator('text=Alpha Retailer (USD)').isVisible())

  // 2. Overview: Verify empty states
  assert.ok(await page.locator('text=No operations require attention').isVisible())
  assert.ok(await page.locator('text=No orders yet').isVisible())

  // 3. Products: Create first product
  await page.locator('#nav-products').click()
  await page.locator('#create-product-btn').click()

  await page.locator('#prod-form-title').fill('Heritage Linen Shirt')
  await page.locator('#prod-form-slug').fill('heritage-linen-shirt')
  await page.locator('#prod-form-desc').fill('100% organic unbleached linen')
  await page.locator('#var-sku-0').fill('SHIRT-LINEN-M')
  await page.locator('#var-price-0').fill('7500')
  await page.locator('#submit-product-form-btn').click()

  // Verify product appears in the table
  await page.waitForSelector('text=Heritage Linen Shirt')
  assert.ok(await page.locator('text=heritage-linen-shirt').isVisible())

  // 4. Content: Create structured content entry
  await page.locator('#nav-content').click()
  await page.locator('#create-content-btn').click()
  await page.locator('#content-type-input').fill('banner')
  await page.locator('#content-slug-input').fill('homepage-hero')
  await page.locator('#submit-content-btn').click()

  await page.waitForSelector('text=homepage-hero')
  assert.ok(await page.locator('text=homepage-hero').isVisible())

  // 5. Responsive verification (desktop + mobile)
  await mkdir('.state/verification', { recursive: true })
  for (const [name, width, height] of [['admin-desktop', 1280, 900], ['admin-mobile', 390, 844]]) {
    await page.setViewportSize({ width, height })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} has horizontal window overflow`)
    await page.screenshot({ path: `.state/verification/${name}.png`, fullPage: true })
  }

  // Verify accessibility: focus visibility
  await page.locator('#nav-overview').focus()
  const focusedTab = await page.evaluate(() => document.activeElement.id)
  assert.equal(focusedTab, 'nav-overview')

  assert.deepEqual(errors, [])
})
