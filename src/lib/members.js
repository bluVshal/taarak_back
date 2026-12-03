import { randomInt } from 'node:crypto'
import { query, transaction } from '../db.js'
import { formatCardNumber, newCardNumber, qrToken } from './card.js'
import { HttpError } from './errors.js'
import { nextTier, tierFor } from './loyalty.js'
import { fakePerson, insertMany, random, sampleHistory } from './seed.js'
import { addDays, localDate } from './time.js'

// A new demo member starts just short of Gold (between about 1,850 and 1,990
// points), so one decent purchase at the till moves them up a tier and shows
// off the tier-change notification.
const DEMO_LIFETIME = 1850

/** Creates a made-up member with a few months of history. */
export async function createDemoMember() {
  const pick = random(randomInt(1, 2 ** 31))
  const person = fakePerson(pick)
  const now = new Date()
  return transaction(async (client) => {
    const { rows: branches } = await client.query('SELECT id FROM branches ORDER BY id')
    const branchIds = branches.map((b) => b.id)
    const { history, points, lifetime } = sampleHistory(pick, branchIds, now, { targetLifetime: DEMO_LIFETIME, maxLifetime: 1990 })
    const { rows: [member] } = await client.query(
      `INSERT INTO members (card_number, first_name, last_name, email, phone, home_branch_id, points, lifetime_points, member_since)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [newCardNumber(), person.first_name, person.last_name, person.email, person.phone, pick(branchIds),
        points, lifetime, addDays(localDate(now), -300 - randomInt(400))],
    )
    await insertMany(client, 'transactions', {
      member_id: ['int', history.map(() => member.id)],
      branch_id: ['int', history.map((t) => t.branch_id)],
      amount_cents: ['int', history.map((t) => t.amount_cents)],
      redeemed_points: ['int', history.map((t) => t.redeemed_points)],
      discount_cents: ['int', history.map((t) => t.discount_cents)],
      earned_points: ['int', history.map((t) => t.earned_points)],
      tier: ['text', history.map((t) => t.tier)],
      created_at: ['timestamptz', history.map((t) => t.created_at)],
    })
    await client.query(
      `INSERT INTO notifications (member_id, kind, ref, title, body) VALUES ($1, 'test', 'welcome', $2, $3)`,
      [member.id, 'Welcome to Taarak Rewards', 'Show your card at any of our four shops to earn points on every purchase.'],
    )
    return member.id
  })
}

/** Everything the app's card and profile screens show. */
export async function memberProfile(id) {
  const { rows: [m] } = await query(
    `SELECT m.id, m.card_number, m.first_name, m.last_name, m.email, m.phone, m.points, m.lifetime_points,
            m.notify_sales, m.notify_festivals, m.member_since, b.name AS home_branch
     FROM members m LEFT JOIN branches b ON b.id = m.home_branch_id WHERE m.id = $1`,
    [id],
  )
  if (!m) return null
  const tier = tierFor(m.lifetime_points)
  const next = nextTier(m.lifetime_points)
  return {
    id: m.id,
    firstName: m.first_name,
    lastName: m.last_name,
    email: m.email,
    phone: m.phone,
    memberSince: m.member_since,
    homeBranch: m.home_branch,
    card: { number: m.card_number, display: formatCardNumber(m.card_number) },
    points: m.points,
    lifetimePoints: m.lifetime_points,
    tier: { id: tier.id, name: tier.name, multiplier: tier.multiplier },
    nextTier: next && { id: next.id, name: next.name, min: next.min, pointsNeeded: next.pointsNeeded },
    preferences: { sales: m.notify_sales, festivals: m.notify_festivals },
  }
}

export async function cardCode(id) {
  const { rows: [m] } = await query('SELECT card_number FROM members WHERE id = $1', [id])
  if (!m) throw new HttpError(404, 'Member not found.')
  return { number: m.card_number, display: formatCardNumber(m.card_number), qr: qrToken(m.card_number) }
}

export async function setPreferences(id, { sales, festivals }) {
  if ((sales !== undefined && typeof sales !== 'boolean') || (festivals !== undefined && typeof festivals !== 'boolean')) {
    throw new HttpError(400, 'Preferences must be true or false.')
  }
  await query(
    `UPDATE members SET notify_sales = COALESCE($2, notify_sales), notify_festivals = COALESCE($3, notify_festivals)
     WHERE id = $1`,
    [id, sales ?? null, festivals ?? null],
  )
  return (await memberProfile(id)).preferences
}

export async function memberTransactions(id, limit = 50) {
  const { rows } = await query(
    `SELECT t.id, t.amount_cents, t.redeemed_points, t.discount_cents, t.earned_points, t.tier, t.created_at,
            b.name AS branch
     FROM transactions t JOIN branches b ON b.id = t.branch_id
     WHERE t.member_id = $1 ORDER BY t.created_at DESC LIMIT $2`,
    [id, limit],
  )
  return rows
}

export async function memberNotifications(id) {
  const { rows } = await query(
    `SELECT id, kind, title, body, created_at, read_at FROM notifications
     WHERE member_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
    [id],
  )
  return rows
}

export async function markNotificationsRead(id) {
  await query('UPDATE notifications SET read_at = now() WHERE member_id = $1 AND read_at IS NULL', [id])
}

export async function savePushToken(memberId, token) {
  await query(
    `INSERT INTO push_tokens (token, member_id) VALUES ($1, $2)
     ON CONFLICT (token) DO UPDATE SET member_id = EXCLUDED.member_id, created_at = now()`,
    [token, memberId],
  )
}
