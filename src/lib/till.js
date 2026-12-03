import { query, transaction } from '../db.js'
import { readRedeemPass, signRedeemPass } from './auth.js'
import { readMemberCode } from './card.js'
import { HttpError } from './errors.js'
import { maxRedeemable, priceSale, TIERS, tierFor } from './loyalty.js'
import { notify } from './push.js'

const tierName = (id) => TIERS.find((t) => t.id === id).name
const rupees = (cents) => `Rs ${(cents / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`

function parseCode(code) {
  try {
    return readMemberCode(code)
  } catch (error) {
    throw new HttpError(400, error.message)
  }
}

/**
 * What the cashier sees after scanning: enough to check it's the right person,
 * and no more. First name and initial only, no contact details.
 */
export async function lookupMember(staff, code, amountCents) {
  const { cardNumber, via, window } = parseCode(code)
  const { rows: [m] } = await query(
    'SELECT id, first_name, last_name, card_number, points, lifetime_points FROM members WHERE card_number = $1',
    [cardNumber],
  )
  if (!m) throw new HttpError(404, 'No member has that card. Check the number and try again.')
  const tier = tierFor(m.lifetime_points)
  return {
    name: `${m.first_name} ${m.last_name[0]}.`,
    cardEnding: m.card_number.slice(-4),
    via,
    cardNumber,
    // Only a fresh QR code allows points to be used.
    redeemPass: via === 'qr' ? signRedeemPass(m.id, staff.id, `${cardNumber}:${window}`) : null,
    points: m.points,
    tier: { id: tier.id, name: tier.name, multiplier: tier.multiplier },
    maxRedeemable: Number.isInteger(amountCents) ? maxRedeemable(m.points, amountCents) : null,
  }
}

/**
 * Records a sale: redeems points, earns points, and moves the member up a
 * tier if they've earned enough. Then tells the member's phone.
 *
 * Safe to retry. The till sends a fresh `idempotencyKey` for each sale; if the
 * same key arrives again (a double tap, or a retry after the connection dropped
 * before the till heard back), the original result is returned and nothing is
 * credited twice. Two different sales for the same member at the same moment
 * are serialised by locking the member's row, so neither overwrites the other.
 */
export async function recordSale(staff, { code, amountCents, redeemPoints = 0, redeemPass, idempotencyKey }) {
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9-]{16,64}$/.test(idempotencyKey)) {
    throw new HttpError(400, 'Each sale needs an idempotencyKey (16–64 letters, digits or dashes).')
  }
  const { cardNumber } = parseCode(code)

  const outcome = await transaction(async (client) => {
    const { rows: [member] } = await client.query(
      'SELECT id, first_name, points, lifetime_points FROM members WHERE card_number = $1 FOR UPDATE',
      [cardNumber],
    )
    if (!member) throw new HttpError(404, 'No member has that card. Check the number and try again.')

    // Checked after taking the lock: if a retry of this sale was already
    // recorded, even a moment ago by a request we were waiting on, we see it now.
    const { rows: [already] } = await client.query('SELECT * FROM transactions WHERE idempotency_key = $1', [idempotencyKey])
    if (already) {
      if (already.member_id !== member.id || already.amount_cents !== amountCents || already.redeemed_points !== redeemPoints) {
        throw new HttpError(409, 'That sale id was already used for a different sale.')
      }
      return { replay: true, sale: already, member: await balances(client, member.id) }
    }

    let sale
    try {
      sale = priceSale({ amountCents, redeemPoints, balance: member.points, lifetimePoints: member.lifetime_points })
    } catch (error) {
      throw new HttpError(400, error.message)
    }

    // Checked after the retry test above, so a retry still works once the pass has expired.
    let redeemCode = null
    if (redeemPoints > 0) {
      redeemCode = readRedeemPass(redeemPass, member.id, staff.id)
      if (!redeemCode) throw new HttpError(403, 'To use points, scan the QR code on the customer’s card again.')
      const { rowCount: used } = await client.query('SELECT 1 FROM transactions WHERE redeem_code = $1', [redeemCode])
      if (used) throw new HttpError(409, 'That QR code was already used for points. Scan a new one.')
    }

    const { rows: [row] } = await client.query(
      `INSERT INTO transactions (member_id, branch_id, staff_id, idempotency_key, amount_cents, redeemed_points,
                                 discount_cents, earned_points, tier, redeem_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [member.id, staff.branch_id, staff.id, idempotencyKey, amountCents, redeemPoints,
        sale.discountCents, sale.earnedPoints, sale.tier, redeemCode],
    )
    await client.query(
      'UPDATE members SET points = $2, lifetime_points = $3 WHERE id = $1',
      [member.id, sale.newBalance, sale.newLifetime],
    )
    return { replay: false, sale: row, member: { id: member.id, points: sale.newBalance, lifetimePoints: sale.newLifetime }, priced: sale }
  })

  const result = present(outcome)
  // Only a new sale notifies the member; a replay already did.
  if (!outcome.replay) await tellMember(outcome, staff)
  return result
}

async function balances(client, id) {
  const { rows: [m] } = await client.query('SELECT id, points, lifetime_points FROM members WHERE id = $1', [id])
  return { id: m.id, points: m.points, lifetimePoints: m.lifetime_points }
}

function present({ replay, sale, member }) {
  const tier = tierFor(member.lifetimePoints)
  return {
    id: sale.id,
    replay,
    amountCents: sale.amount_cents,
    discountCents: sale.discount_cents,
    payableCents: sale.amount_cents - sale.discount_cents,
    redeemedPoints: sale.redeemed_points,
    earnedPoints: sale.earned_points,
    member: { points: member.points, tier: { id: tier.id, name: tier.name } },
    tierChanged: sale.tier !== tier.id,
    createdAt: sale.created_at,
  }
}

async function tellMember({ sale, member, priced }, staff) {
  const { rows: [branch] } = await query('SELECT name FROM branches WHERE id = $1', [staff.branch_id])
  const parts = [`${rupees(sale.amount_cents - sale.discount_cents)} at ${branch.name}.`]
  if (sale.redeemed_points) parts.push(`You used ${sale.redeemed_points} points for ${rupees(sale.discount_cents)} off.`)
  parts.push(`Your balance is now ${member.points.toLocaleString('en-GB')} points.`)
  await notify([member.id], {
    kind: 'points', ref: `sale-${sale.id}`,
    title: sale.earned_points ? `+${sale.earned_points} points` : 'Purchase recorded',
    body: parts.join(' '),
    data: { saleId: sale.id },
  })
  if (priced.tierChanged) {
    const name = tierName(priced.newTier)
    const multiplier = TIERS.find((t) => t.id === priced.newTier).multiplier
    await notify([member.id], {
      kind: 'tier', ref: priced.newTier,
      title: `Welcome to ${name}`,
      body: `You now earn ${multiplier}× points on every purchase.`,
    })
  }
}

/** The branch's latest sales, for the till's sidebar. */
export async function recentSales(branchId) {
  const { rows } = await query(
    `SELECT t.id, t.amount_cents, t.discount_cents, t.redeemed_points, t.earned_points, t.created_at,
            m.first_name || ' ' || left(m.last_name, 1) || '.' AS member, right(m.card_number, 4) AS card_ending
     FROM transactions t JOIN members m ON m.id = t.member_id
     WHERE t.branch_id = $1 ORDER BY t.created_at DESC LIMIT 15`,
    [branchId],
  )
  return rows
}
