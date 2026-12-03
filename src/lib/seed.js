import { newCardNumber } from './card.js'
import { tierFor } from './loyalty.js'
import { addDays, localDate, localTime, weekday } from './time.js'

// Four fictional branches. Phone numbers start with 000, which no real line uses.
// The streets are real streets in each town, but no
// address has a number and none belongs to a real shop. Photos are illustrations.
const WEEKDAYS = [['09:00', '18:00'], ['09:00', '18:00'], ['09:00', '18:00'], ['09:00', '18:00'], ['09:00', '18:00']]
export const BRANCHES = [
  {
    slug: 'port-louis', name: 'Port Louis', street: 'Rue Desforges', town: 'Port Louis', phone: '+230 000 0101',
    latitude: -20.1619, longitude: 57.5005, hours: [null, ...WEEKDAYS, ['09:00', '16:00']],
  },
  {
    slug: 'rose-hill', name: 'Rose-Hill', street: 'Royal Road', town: 'Rose-Hill', phone: '+230 000 0102',
    latitude: -20.2389, longitude: 57.4683, hours: [null, ...WEEKDAYS, ['09:00', '17:00']],
  },
  {
    slug: 'curepipe', name: 'Curepipe', street: 'Rue Châteauneuf', town: 'Curepipe', phone: '+230 000 0103',
    latitude: -20.3163, longitude: 57.5259, hours: [null, ...WEEKDAYS, ['09:00', '17:00']],
  },
  {
    slug: 'goodlands', name: 'Goodlands', street: 'Royal Road', town: 'Goodlands', phone: '+230 000 0104',
    // Open on Sunday mornings for the market crowd, closed Monday instead.
    latitude: -20.0354, longitude: 57.6428, hours: [['08:30', '12:30'], null, ...WEEKDAYS.slice(1), ['09:00', '17:00']],
  },
]

// Checked against the 2027 Mauritius public holiday list (Thaipoosam Cavadee,
// Maha Shivaratree, Ougadi, Ganesh Chaturthi, Divali) and the Hindu calendar
// (Holi, the first day of Navratri). Add the next year's dates before 2028.
export const FESTIVALS = [
  { slug: 'thaipoosam-cavadee', name: 'Thaipoosam Cavadee', date: '2027-01-22',
    offer: { title: 'Cavadee: 10% off cotton sarees', category: 'Sarees', percent: 10, days: 7 } },
  { slug: 'maha-shivaratree', name: 'Maha Shivaratree', date: '2027-03-06',
    offer: { title: 'Maha Shivaratree: 10% off white kurtas', category: 'Kurtas', percent: 10, days: 10 } },
  { slug: 'holi', name: 'Holi', date: '2027-03-22',
    offer: { title: 'Holi: 12% off white cotton kurtis', category: 'Kurtis', percent: 12, days: 7 } },
  { slug: 'ougadi', name: 'Ougadi', date: '2027-04-07',
    offer: { title: 'Ougadi: 10% off silk sarees', category: 'Sarees', percent: 10, days: 7 } },
  { slug: 'ganesh-chaturthi', name: 'Ganesh Chaturthi', date: '2027-09-05',
    offer: { title: 'Ganesh Chaturthi: 10% off kurtas and sherwanis', category: 'Menswear', percent: 10, days: 7 } },
  { slug: 'navratri', name: 'Navratri', date: '2027-09-30',
    offer: { title: 'Navratri: 20% off chaniya cholis', category: 'Chaniya cholis', percent: 20, days: 14 } },
  { slug: 'divali', name: 'Divali', date: '2027-10-29',
    offer: { title: 'Divali: 15% off silk sarees and gold-plated jewellery', category: 'Sarees and jewellery', percent: 15, days: 14 } },
]

const FIRST_NAMES = ['Anjali', 'Kavita', 'Rohan', 'Priya', 'Nikhil', 'Meera', 'Vikash', 'Sneha', 'Darshan', 'Leela', 'Arjun', 'Pooja']
const LAST_NAMES = ['Joshi', 'Patel', 'Ramgoolam', 'Desai', 'Bhunjun', 'Mehta', 'Seegoolam', 'Shah', 'Doorgakant', 'Trivedi']

/** A made-up member's details. Emails use example.com, which can never belong to anyone. */
export function fakePerson(pick) {
  const first = pick(FIRST_NAMES)
  const last = pick(LAST_NAMES)
  return {
    first_name: first,
    last_name: last,
    email: `${first}.${last}@example.com`.toLowerCase(),
    // Shown masked, the way the app displays it: no real number is ever stored.
    phone: `+230 5••• ••${String(10 + Math.floor(pick.raw() * 90))}`,
  }
}

// A small, repeatable random sequence, so every reset produces the same sample data.
export function random(seed) {
  let s = seed
  const next = () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32
    return s / 2 ** 32
  }
  const pick = (list) => list[Math.floor(next() * list.length)]
  pick.raw = next
  return pick
}

/** A moment when every branch is open: 10:00 to 15:59, Tuesday to Saturday. */
function openingTime(date, pick) {
  let d = date
  while (weekday(d) < 2) d = addDays(d, -1)
  return localTime(d, 10 + Math.floor(pick.raw() * 6), Math.floor(pick.raw() * 60))
}

/**
 * A plausible purchase history for a member, ending a few days before `now`:
 * kurtas and dupattas most months, the odd saree or jewellery piece.
 * Returns the transactions and the resulting balances.
 */
export function sampleHistory(pick, branchIds, now, { targetLifetime, maxLifetime = Infinity }) {
  // Work backwards from a few days ago, adding visits until they are worth the target...
  const visits = []
  let estimate = 0
  let day = -3
  while (estimate < targetLifetime && visits.length < 80) {
    day -= 8 + Math.floor(pick.raw() * 25)
    const big = pick.raw() < 0.2
    const amount = (big ? 8000 + Math.floor(pick.raw() * 30000) : 900 + Math.floor(pick.raw() * 6000)) * 100
    visits.unshift({
      amount,
      wantsToRedeem: pick.raw() < 0.25,
      branch_id: pick(branchIds),
      created_at: openingTime(addDays(localDate(now), day), pick),
    })
    estimate += Math.floor(amount / 10000)
  }

  // ...then replay them in order with the real rules, so tiers and multipliers
  // apply as they would have. Drop the oldest visits while over the maximum.
  const replay = (list) => {
    const history = []
    let points = 0
    let lifetime = 0
    for (const v of list) {
      const tier = tierFor(lifetime)
      // Now and then a member spends points at the till.
      const redeem = v.wantsToRedeem && points >= 300 ? 200 : 0
      const earned = Math.floor(((v.amount - redeem * 50) / 10000) * tier.multiplier)
      points += earned - redeem
      lifetime += earned
      history.push({
        branch_id: v.branch_id, amount_cents: v.amount, redeemed_points: redeem, discount_cents: redeem * 50,
        earned_points: earned, tier: tier.id, created_at: v.created_at,
      })
    }
    return { history, points, lifetime }
  }
  let result = replay(visits)
  while (result.lifetime > maxLifetime && visits.length > 1) {
    visits.shift()
    result = replay(visits)
  }
  return result
}

/**
 * Inserts many rows with one statement: each column is sent as an array and
 * unnest() turns the arrays back into rows. `columns` maps each column to
 * [postgres type, values].
 */
export async function insertMany(client, table, columns) {
  const names = Object.keys(columns)
  if (columns[names[0]][1].length === 0) return
  const arrays = names.map((n, i) => `$${i + 1}::${columns[n][0]}[]`)
  await client.query(
    `INSERT INTO ${table} (${names.join(', ')}) SELECT * FROM unnest(${arrays.join(', ')})`,
    names.map((n) => columns[n][1]),
  )
  if (names.includes('id')) {
    await client.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT max(id) FROM ${table}))`)
  }
}

const column = (rows, key) => rows.map((r) => r[key])

/** Fills an empty database with branches, festivals, offers, sample members and their history. */
export async function seed(client, now = new Date()) {
  const today = localDate(now)
  const pick = random(7)

  const branches = BRANCHES.map((b, i) => ({ ...b, id: i + 1 }))
  await insertMany(client, 'branches', {
    id: ['int', column(branches, 'id')],
    slug: ['text', column(branches, 'slug')],
    name: ['text', column(branches, 'name')],
    street: ['text', column(branches, 'street')],
    town: ['text', column(branches, 'town')],
    phone: ['text', column(branches, 'phone')],
    latitude: ['float8', column(branches, 'latitude')],
    longitude: ['float8', column(branches, 'longitude')],
    photo_path: ['text', branches.map((b) => `/branches/${b.slug}.svg`)],
    hours: ['jsonb', branches.map((b) => JSON.stringify(b.hours))],
  })
  const branchIds = column(branches, 'id')

  const festivals = FESTIVALS.map((f, i) => ({ ...f, id: i + 1 }))
  await insertMany(client, 'festivals', {
    id: ['int', column(festivals, 'id')],
    slug: ['text', column(festivals, 'slug')],
    name: ['text', column(festivals, 'name')],
    date: ['date', column(festivals, 'date')],
    greeting: ['text', festivals.map((f) => `Happy ${f.name} from everyone at Taarak Ramdas.`)],
  })

  // Two general sales that move with today's date, so the demo always has one
  // running and one about to start (which the daily job announces), plus an
  // offer for each festival, running up to the day itself.
  const offers = [
    {
      slug: 'wedding-season', title: 'Wedding season: 15% off bridal lehengas', category: 'Bridal wear', percent: 15,
      description: 'Lehengas, bridal sarees and matching dupattas, in every branch.',
      festival_id: null, starts_at: localTime(addDays(today, -7), 0), ends_at: localTime(addDays(today, 24), 0),
    },
    {
      slug: 'silver-jewellery', title: '10% off silver jewellery', category: 'Jewellery', percent: 10,
      description: 'Anklets, bangles and jhumkas in sterling silver.',
      festival_id: null, starts_at: localTime(addDays(today, 2), 0), ends_at: localTime(addDays(today, 16), 0),
    },
    ...festivals.map((f) => ({
      slug: `${f.slug}-${f.date.slice(0, 4)}`, title: f.offer.title, category: f.offer.category, percent: f.offer.percent,
      description: `For ${f.name}, in every branch, until the day itself.`,
      festival_id: f.id, starts_at: localTime(addDays(f.date, -f.offer.days), 0), ends_at: localTime(addDays(f.date, 1), 0),
    })),
  ].map((o, i) => ({ ...o, id: i + 1 }))
  await insertMany(client, 'offers', {
    id: ['int', column(offers, 'id')],
    slug: ['text', column(offers, 'slug')],
    title: ['text', column(offers, 'title')],
    description: ['text', column(offers, 'description')],
    percent: ['int', column(offers, 'percent')],
    category: ['text', column(offers, 'category')],
    festival_id: ['int', column(offers, 'festival_id')],
    starts_at: ['timestamptz', column(offers, 'starts_at')],
    ends_at: ['timestamptz', column(offers, 'ends_at')],
  })

  // Sample members with history, so the till's recent sales aren't empty.
  const members = []
  const transactions = []
  for (let i = 0; i < 10; i++) {
    const person = fakePerson(pick)
    const { history, points, lifetime } = sampleHistory(pick, branchIds, now, { targetLifetime: 300 + Math.floor(pick.raw() * 6500) })
    const id = i + 1
    members.push({
      id, ...person, card_number: newCardNumber(), home_branch_id: pick(branchIds), points, lifetime_points: lifetime,
      member_since: addDays(today, -400 - Math.floor(pick.raw() * 900)),
    })
    for (const t of history) transactions.push({ ...t, member_id: id })
  }
  await insertMany(client, 'members', {
    id: ['int', column(members, 'id')],
    card_number: ['text', column(members, 'card_number')],
    first_name: ['text', column(members, 'first_name')],
    last_name: ['text', column(members, 'last_name')],
    email: ['text', column(members, 'email')],
    phone: ['text', column(members, 'phone')],
    home_branch_id: ['int', column(members, 'home_branch_id')],
    points: ['int', column(members, 'points')],
    lifetime_points: ['int', column(members, 'lifetime_points')],
    member_since: ['date', column(members, 'member_since')],
  })
  await insertMany(client, 'transactions', {
    member_id: ['int', column(transactions, 'member_id')],
    branch_id: ['int', column(transactions, 'branch_id')],
    amount_cents: ['int', column(transactions, 'amount_cents')],
    redeemed_points: ['int', column(transactions, 'redeemed_points')],
    discount_cents: ['int', column(transactions, 'discount_cents')],
    earned_points: ['int', column(transactions, 'earned_points')],
    tier: ['text', column(transactions, 'tier')],
    created_at: ['timestamptz', column(transactions, 'created_at')],
  })
}
