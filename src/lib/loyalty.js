// The loyalty rules, kept free of the database so they are easy to test and change.

export const TIERS = [
  { id: 'silver', name: 'Silver', min: 0, multiplier: 1 },
  { id: 'gold', name: 'Gold', min: 2000, multiplier: 1.25 },
  { id: 'platinum', name: 'Platinum', min: 5000, multiplier: 1.5 },
]

// 1 point per Rs 100 spent (before the tier multiplier).
export const CENTS_PER_POINT_EARNED = 100_00
// Points are redeemed in blocks of 100, each worth Rs 50.
export const REDEEM_BLOCK = 100
export const CENTS_PER_POINT_REDEEMED = 50

// The largest single sale the till accepts: Rs 1,000,000. Bridal jewellery is expensive.
export const MAX_SALE_CENTS = 1_000_000_00

/** The tier for a number of lifetime points. */
export function tierFor(lifetimePoints) {
  return TIERS.findLast((t) => lifetimePoints >= t.min)
}

/** The next tier and how many points it needs, or null at the top. */
export function nextTier(lifetimePoints) {
  const next = TIERS.find((t) => t.min > lifetimePoints)
  return next ? { ...next, pointsNeeded: next.min - lifetimePoints } : null
}

/** The most points a member could redeem on a sale. */
export function maxRedeemable(balance, amountCents) {
  const byBalance = Math.floor(balance / REDEEM_BLOCK) * REDEEM_BLOCK
  const byAmount = Math.floor(amountCents / (CENTS_PER_POINT_REDEEMED * REDEEM_BLOCK)) * REDEEM_BLOCK
  return Math.max(0, Math.min(byBalance, byAmount))
}

/**
 * Works out a sale: the discount from redeemed points, then the points earned
 * on what is left to pay. Throws a plain Error with a message for the cashier
 * when the sale isn't allowed.
 */
export function priceSale({ amountCents, redeemPoints = 0, balance, lifetimePoints }) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('Enter the sale amount.')
  if (amountCents > MAX_SALE_CENTS) throw new Error('That amount is too large for one sale.')
  if (!Number.isInteger(redeemPoints) || redeemPoints < 0) throw new Error('Points to redeem must be a whole number.')
  if (redeemPoints % REDEEM_BLOCK !== 0) throw new Error(`Points are redeemed in blocks of ${REDEEM_BLOCK}.`)
  if (redeemPoints > balance) throw new Error(`The member only has ${balance} points.`)
  if (redeemPoints > maxRedeemable(balance, amountCents)) throw new Error('The discount can’t be more than the sale.')

  const tier = tierFor(lifetimePoints)
  const discountCents = redeemPoints * CENTS_PER_POINT_REDEEMED
  const payableCents = amountCents - discountCents
  const earnedPoints = Math.floor((payableCents / CENTS_PER_POINT_EARNED) * tier.multiplier)
  const newLifetime = lifetimePoints + earnedPoints
  const newTier = tierFor(newLifetime)

  return {
    tier: tier.id,
    discountCents,
    payableCents,
    earnedPoints,
    newBalance: balance - redeemPoints + earnedPoints,
    newLifetime,
    newTier: newTier.id,
    tierChanged: newTier.id !== tier.id,
  }
}
