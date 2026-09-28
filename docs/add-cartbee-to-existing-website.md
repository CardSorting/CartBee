# Add CartBee Commerce to an Existing Website

This guide begins from an arbitrary, existing website written in plain HTML.
You do **not** need Next.js, React, Node on your frontend, a shopping cart plugin,
or an entire site rewrite.

CartBee's invariant:
> *"I already built the experience. I just need commerce."*

---

## 1. Start with your existing HTML

Suppose you have an existing static portfolio or landing page with a product:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Handmade Pottery by Clara</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 600px; margin: 40px auto; padding: 0 16px; }
    .product-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 24px; }
    button { background: #0f172a; color: white; border: none; padding: 10px 18px; border-radius: 6px; cursor: pointer; font-size: 15px; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .status { margin-top: 16px; font-size: 14px; color: #475569; }
  </style>
</head>
<body>
  <div class="product-card">
    <h1>Handcrafted Ceramic Mug</h1>
    <p>Hand-thrown speckled stoneware mug with matte glaze. Only a few made.</p>
    <p><strong>$35.00</strong> (3500 minor units)</p>
    <button id="buy-btn" type="button">Buy now</button>
    <div id="status" class="status" role="status" aria-live="polite"></div>
  </div>

  <script type="module" src="./shop.js"></script>
</body>
</html>
```

No CartBee markup, framework container, or special tags are required.

---

## 2. Connect CartBee with `@cartbee/sdk`

In `./shop.js`, import `@cartbee/sdk`. The SDK is fetch-only and has zero dependencies:

```javascript
import { createCartBee } from 'https://esm.sh/@cartbee/sdk@0.1.0' // or import from your bundler

// 1. Initialize with your API endpoint and public storefront key.
// Never expose an operator key in client-side code!
const cartbee = createCartBee({
  endpoint: 'https://api.yourdomain.com/v1',
  key: 'pk_live_your_storefront_key'
})

const buyButton = document.querySelector('#buy-btn')
const statusText = document.querySelector('#status')

function setStatus(msg, error = false) {
  statusText.textContent = msg
  statusText.style.color = error ? '#dc2626' : '#16a34a'
}

buyButton.addEventListener('click', async () => {
  buyButton.disabled = true
  setStatus('Starting checkout…')

  try {
    // 2. Fetch the product catalog details by slug
    const product = await cartbee.products.get('ceramic-mug')
    const variantId = product.variants[0].id

    // 3. Create a cart and add the item
    // CartBee generates a secure token stored in the SDK instance
    const cart = await cartbee.carts.create()
    await cartbee.carts.add(cart.id, { variantId, quantity: 1 })

    // 4. Create a checkout quote (freezes price and cart contents)
    const checkout = await cartbee.checkout.create(cart.id)
    setStatus(`Cart ready. Total: ${checkout.total} ${checkout.currency}. Processing payment…`)

    // 5. Complete checkout: reserves stock and creates an open order
    const order = await cartbee.checkout.complete(checkout.id)

    // 6. Pay using your configured payment provider (e.g. 'stripe' or local 'test' provider)
    // Pass a stable idempotency key for network retries
    const payment = await cartbee.checkout.pay(checkout.id, {
      provider: 'test' // or 'stripe' in production
    }, {
      idempotencyKey: crypto.randomUUID()
    })

    // 7. Verify final order status
    const confirmedOrder = await cartbee.orders.get(order.id)

    if (confirmedOrder.status === 'confirmed') {
      setStatus(`Order #${confirmedOrder.id.slice(0, 8)} confirmed! Payment captured. Thank you!`)
      buyButton.textContent = 'Purchased'
    } else {
      setStatus(`Order status: ${confirmedOrder.status} (${payment.state}).`)
    }
  } catch (err) {
    console.error('Checkout error:', err)
    if (err.code === 'out_of_stock') {
      setStatus('Sorry, this item is sold out!', true)
      buyButton.textContent = 'Sold out'
    } else {
      setStatus(err.message || 'Payment failed. Please try again.', true)
      buyButton.disabled = false
    }
  }
})
```

---

## 3. How the Lifecycle Works Behind the Scenes

When the customer clicks **Buy now**:
1. **Cart Creation**: Creates a cart and issues a hashed capability token `X-Cart-Token` kept in the SDK.
2. **Checkout Freezing**: Quotes the catalog price and locks the cart from tampering.
3. **Checkout Complete**: Generates an open order and places a **bounded inventory reservation** (default 15 minutes). If the customer walks away or payment fails, the stock is automatically returned to available inventory.
4. **Payment Execution**: CartBee calls the payment provider. If the provider returns `SUCCESS`:
   - Inventory reservation is atomically **committed**.
   - Order state advances to **confirmed**.
   - A **fulfillment record** is automatically requested.
   - Domain events (`payment.captured`, `order.confirmed`, `fulfillment.requested`) are written to PostgreSQL outbox for background plugins.
5. **No Framework Lock-in**: Your frontend stays exactly as you designed it.

---

## 4. Testing Locally

While developing locally, you can use `@cartbee/payment-test` with zero credit cards, no Stripe account, and no network dependencies:

1. Enable the test provider in your CartBee server `.env`:
   ```sh
   CARTBEE_TEST_PAYMENT=true
   CARTBEE_TEST_CALLBACK_SECRET=a_random_32_character_secret_string
   ```
2. In your frontend client, use `{ provider: 'test' }`.
3. To simulate edge cases in development:
   - `{ provider: 'test', metadata: { outcome: 'failure' } }` tests payment rejection.
   - `{ provider: 'test', metadata: { outcome: 'requires_action' } }` tests asynchronous webhooks.
   - `{ provider: 'test', metadata: { outcome: 'timeout' } }` tests network timeouts and automated reconciliation.

That is the entire integration.
