// Independent client implementation.
// Its ONLY CartBee import is the published SDK entrypoint.
import { createCartBee, CartBeeError } from '@cartbee/sdk'

export async function runAcceptanceCommerceFlow({ endpoint, storefrontKey, operatorKey, productSlug }) {
  // Step 1: Frontend initializes with public storefront key
  const shopper = createCartBee({ endpoint, key: storefrontKey })
  const operator = createCartBee({ endpoint, key: operatorKey })

  // 1. Fetch a product
  const product = await shopper.products.get(productSlug)
  const variant = product.variants[0]

  // 2. Create a cart
  const cart = await shopper.carts.create()

  // 3. Add the final available unit
  await shopper.carts.add(cart.id, { variantId: variant.id, quantity: 1 })

  // 4. Checkout
  const checkout = await shopper.checkout.create(cart.id)
  const unpaidOrder = await shopper.checkout.complete(checkout.id)

  // 5. Execute payment through the test provider
  const payment = await shopper.checkout.pay(checkout.id, { provider: 'test' })

  // 6. Produce exactly one valid payment outcome
  const fetchedPayment = await shopper.payments.get(payment.id)

  // 7. Confirm exactly one order
  const confirmedOrder = await shopper.orders.get(unpaidOrder.id)

  // 8. Verify inventory cannot be oversold (attempting to add/checkout final unit fails)
  const secondShopper = createCartBee({ endpoint, key: storefrontKey })
  const secondCart = await secondShopper.carts.create()
  let secondCartOutOfStock = false
  try {
    await secondShopper.carts.add(secondCart.id, { variantId: variant.id, quantity: 1 })
  } catch (err) {
    if (err instanceof CartBeeError && (err.code === 'out_of_stock' || err.status === 409)) {
      secondCartOutOfStock = true
    }
  }

  // 12. Issue a partial refund (using operator authority)
  const partialAmount = Math.floor(payment.amount / 2)
  const partialRefund = await operator.refunds.create({
    paymentId: payment.id,
    amount: partialAmount,
    reason: 'Acceptance test: partial refund'
  })

  // 13. Issue the remaining refund
  const remainingAmount = payment.amount - partialAmount
  const remainingRefund = await operator.refunds.create({
    paymentId: payment.id,
    amount: remainingAmount,
    reason: 'Acceptance test: remaining refund'
  })

  // 14. Reject any refund beyond captured value
  let overRefundRejected = false
  try {
    await operator.refunds.create({
      paymentId: payment.id,
      amount: 1,
      reason: 'Acceptance test: excess refund'
    })
  } catch (err) {
    if (err instanceof CartBeeError && (err.code === 'conflict' || err.status === 409)) {
      overRefundRejected = true
    }
  }

  // 15. Complete fulfillment
  const fulfillmentId = confirmedOrder.fulfillmentId
  let fulfillmentCompleted = false
  if (fulfillmentId) {
    await operator.fulfillments.begin(fulfillmentId)
    const resolved = await operator.fulfillments.resolve(fulfillmentId, {
      outcome: 'SUCCESS',
      providerReference: 'ACCEPTANCE-TRACKING-123'
    })
    fulfillmentCompleted = resolved.state === 'fulfilled'
  }

  const finalOrder = await shopper.orders.get(unpaidOrder.id)

  return {
    product,
    cart,
    checkout,
    unpaidOrder,
    payment,
    fetchedPayment,
    confirmedOrder,
    secondCartOutOfStock,
    partialRefund,
    remainingRefund,
    overRefundRejected,
    fulfillmentCompleted,
    finalOrder
  }
}
