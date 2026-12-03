import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxRedeemable, nextTier, priceSale, tierFor } from '../src/lib/loyalty.js'

test('tiers follow lifetime points', () => {
  assert.equal(tierFor(0).id, 'silver')
  assert.equal(tierFor(1999).id, 'silver')
  assert.equal(tierFor(2000).id, 'gold')
  assert.equal(tierFor(5000).id, 'platinum')
  assert.deepEqual(
    { id: nextTier(1850).id, pointsNeeded: nextTier(1850).pointsNeeded },
    { id: 'gold', pointsNeeded: 150 },
  )
  assert.equal(nextTier(9000), null)
})

test('1 point per Rs 100, times the tier multiplier, rounded down', () => {
  const sale = (rupees, lifetime) => priceSale({ amountCents: rupees * 100, balance: 0, lifetimePoints: lifetime }).earnedPoints
  assert.equal(sale(2599, 0), 25) // Silver: 25.99 → 25
  assert.equal(sale(2599, 2000), 32) // Gold: 25.99 × 1.25 → 32
  assert.equal(sale(2599, 5000), 38) // Platinum: 25.99 × 1.5 → 38
})

test('redeeming 200 points takes Rs 100 off, and points are earned on the rest', () => {
  const s = priceSale({ amountCents: 1500_00, redeemPoints: 200, balance: 450, lifetimePoints: 100 })
  assert.equal(s.discountCents, 100_00)
  assert.equal(s.payableCents, 1400_00)
  assert.equal(s.earnedPoints, 14)
  assert.equal(s.newBalance, 450 - 200 + 14)
})

test('a sale that crosses 2,000 lifetime points moves the member to Gold', () => {
  const s = priceSale({ amountCents: 15000_00, balance: 1200, lifetimePoints: 1900 })
  assert.equal(s.earnedPoints, 150) // earned at the Silver rate: the tier applies from the next sale
  assert.equal(s.newTier, 'gold')
  assert.ok(s.tierChanged)
})

test('redeeming is refused when it is not whole blocks, too much, or more than the sale', () => {
  const base = { amountCents: 1000_00, balance: 500, lifetimePoints: 0 }
  assert.throws(() => priceSale({ ...base, redeemPoints: 150 }), /blocks of 100/)
  assert.throws(() => priceSale({ ...base, redeemPoints: 600 }), /only has 500/)
  // 100 points = Rs 50, so a Rs 1,000 sale can take at most 2,000 points.
  assert.equal(maxRedeemable(5000, 1000_00), 2000)
  assert.throws(() => priceSale({ amountCents: 100_00, redeemPoints: 300, balance: 5000, lifetimePoints: 0 }), /more than the sale/)
})

test('bad amounts are refused', () => {
  assert.throws(() => priceSale({ amountCents: 0, balance: 0, lifetimePoints: 0 }), /sale amount/)
  assert.throws(() => priceSale({ amountCents: 12.5, balance: 0, lifetimePoints: 0 }), /sale amount/)
  assert.throws(() => priceSale({ amountCents: 2_000_000_00, balance: 0, lifetimePoints: 0 }), /too large/)
})
