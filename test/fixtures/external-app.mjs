// This is the entire commerce integration of an unrelated application.
// Its only CartBee import is the published SDK entrypoint.
import { createCartBee } from '@cartbee/sdk'

export async function buyFromExistingApplication({ endpoint, key, slug }) {
  const cartbee = createCartBee({ endpoint, key })
  const product = await cartbee.products.get(slug)
  const cart = await cartbee.carts.create()
  await cartbee.carts.add(cart.id, { variantId: product.variants[0].id })
  const checkout = await cartbee.checkout.create(cart.id)
  const order = await cartbee.checkout.complete(checkout.id)
  return {
    product, cart, checkout, order,
    fetchedOrder: await cartbee.orders.get(order.id),
    fetchedCart: await cartbee.carts.get(cart.id)
  }
}