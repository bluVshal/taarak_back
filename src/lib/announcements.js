import { query } from '../db.js'
import { notify } from './push.js'
import { addDays, localDate } from './time.js'

// How many days before a festival members hear about it.
export const FESTIVAL_NOTICE_DAYS = 3

const dayName = (date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${date}T00:00:00Z`))

/**
 * The daily job (08:00 in Mauritius): tells members about offers starting
 * today and festivals coming up, following each member's preferences.
 * Each message has a ref, so running it twice in a day sends nothing new.
 */
export async function sendDailyAnnouncements(now = new Date()) {
  const today = localDate(now)
  let sent = 0

  const { rows: offers } = await query(
    `SELECT id, slug, title, description, percent, ends_at FROM offers
     WHERE (starts_at AT TIME ZONE 'Indian/Mauritius')::date = $1`,
    [today],
  )
  if (offers.length) {
    const { rows } = await query('SELECT id FROM members WHERE notify_sales')
    const ids = rows.map((r) => r.id)
    for (const offer of offers) {
      sent += await notify(ids, {
        kind: 'offer', ref: offer.slug, title: offer.title, body: offer.description, data: { offerId: offer.id },
      })
    }
  }

  const { rows: festivals } = await query(
    `SELECT f.id, f.slug, f.name, f.date, f.greeting, o.title AS offer
     FROM festivals f LEFT JOIN offers o ON o.festival_id = f.id
     WHERE f.date = $1`,
    [addDays(today, FESTIVAL_NOTICE_DAYS)],
  )
  if (festivals.length) {
    const { rows } = await query('SELECT id FROM members WHERE notify_festivals')
    const ids = rows.map((r) => r.id)
    for (const f of festivals) {
      sent += await notify(ids, {
        kind: 'festival', ref: `${f.slug}-${f.date}`,
        title: `${f.name} is on ${dayName(f.date)}`,
        body: f.offer ? `${f.greeting} ${f.offer}, in every branch.` : f.greeting,
        data: { festivalId: f.id },
      })
    }
  }

  return { offers: offers.length, festivals: festivals.length, sent }
}

/** A sample notification on demand, so visitors needn't wait for Divali. */
export async function sendTestNotification(memberId) {
  const { rows: [next] } = await query(
    `SELECT f.name, f.date, f.greeting, o.title AS offer FROM festivals f LEFT JOIN offers o ON o.festival_id = f.id
     WHERE f.date >= $1 ORDER BY f.date LIMIT 1`,
    [localDate()],
  )
  const title = next ? `${next.name} is on ${dayName(next.date)}` : 'Hello from Taarak Ramdas'
  const body = next?.offer ? `${next.greeting} ${next.offer}, in every branch.` : 'This is a test notification.'
  // A fresh ref each time, so the button always sends.
  await notify([memberId], { kind: 'test', ref: `test-${Date.now()}`, title, body })
  return { title, body }
}
