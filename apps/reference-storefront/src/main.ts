import { createCartBee } from '@cartbee/sdk'
import type { CartBee, Checkout, Product } from '@cartbee/sdk'

const form = document.querySelector<HTMLFormElement>('#connect')!
const status = document.querySelector<HTMLElement>('#status')!
const products = document.querySelector<HTMLElement>('#products')!
const catalog = document.querySelector<HTMLElement>('#catalog')!
const purchase = document.querySelector<HTMLElement>('#purchase')!
const summary = document.querySelector<HTMLElement>('#summary')!
const complete = document.querySelector<HTMLButtonElement>('#complete')!
const more = document.querySelector<HTMLButtonElement>('#more')!
let client: CartBee
let checkout: Checkout | undefined
let nextCursor: string | null = null
let completionKey: string | undefined
let paymentKey: string | undefined
let orderId: string | undefined
let paymentId: string | undefined
let finished = false
let busy = false
let focusAfterWork: HTMLElement | undefined

function message(value: string, error = false) {
  status.textContent = value
  status.dataset.error = String(error)
}
async function act(work: () => Promise<void>) {
  if (busy) return
  busy = true
  for (const control of document.querySelectorAll<HTMLButtonElement>('button')) control.disabled = true
  try { await work() }
  catch (error) {
    message(`${error instanceof Error ? error.message : 'Request failed'}. Check the connection and try again. Payment retries keep the same operation.`, true)
  } finally {
    busy = false
    for (const control of document.querySelectorAll<HTMLButtonElement>('button')) control.disabled = false
    if (finished) complete.disabled = true
    focusAfterWork?.focus()
    focusAfterWork = undefined
  }
}

function renderProduct(product: Product) {
  const row = document.createElement('article')
  row.className = 'product'
  const details = document.createElement('div')
  const title = document.createElement('h3')
  title.textContent = product.title
  const price = document.createElement('p')
  const label = document.createElement('label')
  label.textContent = 'Variant'
  const select = document.createElement('select')
  select.setAttribute('aria-label', `${product.title} variant`)
  for (const variant of product.variants) {
    const option = document.createElement('option')
    option.value = variant.id
    option.textContent = variant.title
    select.append(option)
  }
  const showPrice = () => {
    const variant = product.variants.find(v => v.id === select.value)!
    // Display raw minor units rather than assuming every currency has two decimals.
    price.textContent = `${variant.price.amount} ${variant.price.currency} minor units`
  }
  select.addEventListener('change', showPrice)
  showPrice()
  const buy = document.createElement('button')
  buy.type = 'button'
  buy.textContent = 'Begin checkout'
  buy.setAttribute('aria-label', `Begin checkout for ${product.title}`)
  buy.addEventListener('click', () => void act(async () => {
    message('Creating your cart and checkout…')
    const cart = await client.carts.create()
    await client.carts.add(cart.id, { variantId: select.value })
    checkout = await client.checkout.create(cart.id)
    completionKey = crypto.randomUUID()
    paymentKey = crypto.randomUUID()
    orderId = undefined
    paymentId = undefined
    finished = false
    complete.textContent = 'Pay with test provider' 
    summary.textContent = `${product.title} · ${checkout.total} ${checkout.currency} minor units`
    purchase.hidden = false
    message('Checkout is ready. Review your order below.')
    focusAfterWork = complete
  }))
  details.append(title, price)
  label.append(select)
  row.append(details, label, buy)
  products.append(row)
}

async function load(cursor?: string) {
  const page = await client.products.list({ cursor })
  for (const product of page.items) renderProduct(product)
  nextCursor = page.nextCursor
  more.hidden = !nextCursor
  catalog.hidden = false
  message(products.childElementCount
    ? 'Catalog loaded. Choose a variant to begin checkout.'
    : 'No products yet. Create a product and set inventory through the operator API.')
}

form.addEventListener('submit', event => {
  event.preventDefault()
  void act(async () => {
    const data = new FormData(form)
    client = createCartBee({ endpoint: String(data.get('endpoint')), key: String(data.get('key')) })
    products.replaceChildren()
    purchase.hidden = true
    checkout = undefined
    finished = false
    message('Loading your catalog…')
    await load()
  })
})
more.addEventListener('click', () => void act(async () => {
  if (nextCursor) await load(nextCursor)
}))
complete.addEventListener('click', () => void act(async () => {
  if (!checkout || finished) return
  message('Checking out with the local test provider…')
  if (!orderId) orderId = (await client.checkout.complete(checkout.id, { idempotencyKey: completionKey })).id
  const payment = paymentId ? await client.payments.get(paymentId)
    : await client.checkout.pay(checkout.id, { provider: 'test' }, { idempotencyKey: paymentKey })
  paymentId = payment.id
  const order = await client.orders.get(orderId)
  summary.textContent = `Order ${order.id} · ${order.total} ${order.currency} minor units · ${order.status} · Payment ${payment.state}`
  finished = ['confirmed', 'completed', 'cancelled'].includes(order.status)
  complete.textContent = finished ? 'Test payment finished' : 'Refresh payment status'
  message(order.status === 'confirmed' ? 'Order confirmed. Test payment captured; no real money moved.'
    : order.status === 'cancelled' ? 'Order cancelled. Check payment status with your engine operator.'
    : 'Payment is awaiting a result. Refresh to check its status.')
}))
