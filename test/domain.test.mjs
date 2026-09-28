import test from 'node:test'
import assert from 'node:assert/strict'
import { assertOpen, cartTotal, integer, lineTotal, metadata, productInput, requireGrant } from '@cartbee/domain'

test('money and quantity validation is pure and bounded', () => {
  assert.equal(lineTotal(1999, 3), 5997)
  for (const value of [-1, 1.1, NaN, Infinity, '1', null, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => integer(value, 'quantity'))
  }
  assert.throws(() => lineTotal(10, 0))
  assert.throws(() => lineTotal(10, 10_001))
  assert.equal(cartTotal([]), 0)
  assert.throws(() => assertOpen({ status: 'checkout' }), { code: 'conflict' })
})
test('catalog rejects invalid currencies, duplicate SKUs, invalid metadata', () => {
  const input = { slug: 'shirt', title: 'Shirt', variants: [{ title: 'Small', sku: 'S', price: { amount: 2500, currency: 'USD' } }] }
  assert.equal(productInput(input, 'USD').variants[0].price.amount, 2500)
  assert.throws(() => productInput(input, 'EUR'))
  assert.throws(() => productInput({ ...input, variants: [...input.variants, ...input.variants] }, 'USD'))
  assert.throws(() => productInput({ ...input, slug: 'Not A Slug' }, 'USD'))
  assert.throws(() => metadata({ value: NaN }))
  assert.throws(() => metadata({ value: undefined }))
  assert.throws(() => metadata({ value: 'x'.repeat(17_000) }))
  assert.throws(() => requireGrant({ grants: [] }, 'products:write'), { code: 'forbidden' })
})