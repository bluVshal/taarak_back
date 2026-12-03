import cors from 'cors'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { query } from './db.js'
import { sendDailyAnnouncements, sendTestNotification } from './lib/announcements.js'
import { demoCashier, demoMember, requireCashier, requireMember } from './lib/auth.js'
import { HttpError } from './lib/errors.js'
import {
  cardCode, markNotificationsRead, memberNotifications, memberProfile, memberTransactions, savePushToken, setPreferences,
} from './lib/members.js'
import { isExpoToken } from './lib/push.js'
import { resetDatabase } from './lib/reset.js'
import { localDate } from './lib/time.js'
import { lookupMember, recentSales, recordSale } from './lib/till.js'

export const app = express()

// Browsers may call the API from these sites: the till, and the app's web
// build in development. The mobile app itself sends no Origin, so CORS
// doesn't apply to it.
const origins = (process.env.CLIENT_URLS ?? 'http://localhost:5181,http://localhost:8081').split(',').map((s) => s.trim())
// Where branch photos are served from (the till site's public folder).
const ASSETS_URL = process.env.ASSETS_URL ?? 'http://localhost:5181'

app.set('trust proxy', 1)
app.use(helmet())
app.use(cors({ origin: origins }))
// A demo for a fictional shop should never turn up in search results.
app.use((_req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next() })
app.use(express.json({ limit: '10kb' }))

const limit = (max) => rateLimit({ windowMs: 15 * 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false })

// --- Public ---------------------------------------------------------------

app.get('/api/health', (_req, res) => res.json({ ok: true }))

/** Whether a branch is open at `now`, in Mauritius time, and when that changes. */
function openState(hours, now = new Date()) {
  const local = new Date(now.getTime() + 4 * 3_600_000)
  const day = local.getUTCDay()
  const time = local.toISOString().slice(11, 16)
  const today = hours[day]
  if (today && time >= today[0] && time < today[1]) return { open: true, closesAt: today[1] }
  if (today && time < today[0]) return { open: false, opensAt: today[0], opensDay: 'today' }
  for (let i = 1; i <= 7; i++) {
    const next = hours[(day + i) % 7]
    if (next) return { open: false, opensAt: next[0], opensDay: i === 1 ? 'tomorrow' : (day + i) % 7 }
  }
  return { open: false }
}

function presentBranch(b) {
  return {
    slug: b.slug,
    name: b.name,
    address: `${b.street}, ${b.town}`,
    phone: b.phone,
    location: { latitude: b.latitude, longitude: b.longitude },
    photoUrl: `${ASSETS_URL}${b.photo_path}`,
    hours: b.hours,
    ...openState(b.hours),
  }
}

app.get('/api/branches', async (_req, res) => {
  const { rows } = await query('SELECT * FROM branches ORDER BY id')
  res.json(rows.map(presentBranch))
})

app.get('/api/branches/:slug', async (req, res) => {
  const { rows: [branch] } = await query('SELECT * FROM branches WHERE slug = $1', [req.params.slug])
  if (!branch) throw new HttpError(404, 'We couldn’t find that shop.')
  res.json(presentBranch(branch))
})

/** Offers running now, then those starting in the next 60 days. */
app.get('/api/offers', async (_req, res) => {
  const { rows } = await query(
    `SELECT o.slug, o.title, o.description, o.percent, o.category, o.starts_at, o.ends_at,
            f.name AS festival, (o.starts_at <= now()) AS running
     FROM offers o LEFT JOIN festivals f ON f.id = o.festival_id
     WHERE o.ends_at > now() AND o.starts_at < now() + interval '60 days'
     ORDER BY o.starts_at`,
  )
  res.json(rows)
})

app.get('/api/festivals', async (_req, res) => {
  const { rows } = await query(
    'SELECT slug, name, date, greeting FROM festivals WHERE date >= $1 ORDER BY date', [localDate()],
  )
  res.json(rows)
})

// --- Demo sign-in ---------------------------------------------------------

app.post('/api/auth/demo', limit(30), async (req, res) => {
  const role = req.body?.role
  if (role === 'member') return res.status(201).json(await demoMember())
  if (role === 'cashier') return res.status(201).json(await demoCashier(req.body?.branch))
  throw new HttpError(400, 'Unknown demo role.')
})

// --- Members (the mobile app) ---------------------------------------------

app.get('/api/me', requireMember, async (req, res) => res.json(await memberProfile(req.member.id)))

// The barcode never changes; the QR code is signed and changes every 30 seconds.
app.get('/api/me/card', requireMember, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(await cardCode(req.member.id))
})

app.get('/api/me/transactions', requireMember, async (req, res) => res.json(await memberTransactions(req.member.id)))

app.patch('/api/me/preferences', requireMember, async (req, res) => {
  res.json(await setPreferences(req.member.id, req.body ?? {}))
})

app.get('/api/me/notifications', requireMember, async (req, res) => res.json(await memberNotifications(req.member.id)))

app.post('/api/me/notifications/read', requireMember, async (req, res) => {
  await markNotificationsRead(req.member.id)
  res.json({ ok: true })
})

app.post('/api/me/push-token', requireMember, async (req, res) => {
  if (!isExpoToken(req.body?.token)) throw new HttpError(400, 'That isn’t an Expo push token.')
  await savePushToken(req.member.id, req.body.token)
  res.json({ ok: true })
})

app.post('/api/me/test-notification', limit(10), requireMember, async (req, res) => {
  res.json(await sendTestNotification(req.member.id))
})

// --- Till (cashiers) ------------------------------------------------------

app.get('/api/till/me', requireCashier, (req, res) => {
  res.json({ name: req.staff.name, branch: { slug: req.staff.branch_slug, name: req.staff.branch_name } })
})

app.post('/api/till/lookup', limit(120), requireCashier, async (req, res) => {
  res.json(await lookupMember(req.staff, req.body?.code, req.body?.amountCents))
})

app.post('/api/till/sales', limit(120), requireCashier, async (req, res) => {
  const result = await recordSale(req.staff, req.body ?? {})
  res.status(result.replay ? 200 : 201).json(result)
})

app.get('/api/till/sales', requireCashier, async (req, res) => res.json(await recentSales(req.staff.branch_id)))

// --- Scheduled jobs (Vercel Cron sends CRON_SECRET as a bearer token) -----

function requireCron(req) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.get('authorization') !== `Bearer ${secret}`) throw new HttpError(401, 'Not allowed.')
}

app.get('/api/cron/reset', async (req, res) => {
  requireCron(req)
  await resetDatabase()
  res.json({ reset: true })
})

app.get('/api/cron/announcements', async (req, res) => {
  requireCron(req)
  res.json(await sendDailyAnnouncements())
})

// --- Errors ---------------------------------------------------------------

app.use((_req, _res) => { throw new HttpError(404, 'Not found.') })

app.use((error, _req, res, _next) => {
  let status = 500
  if (error instanceof HttpError) status = error.status
  else if (error.type === 'entity.parse.failed') status = 400
  // A unique id reused at the same moment by two requests for different members.
  else if (error.code === '23505' && error.constraint === 'transactions_idempotency_key_key') {
    status = 409
    error.message = 'That sale id was already used for a different sale.'
  }
  if (status === 500) console.error(error)
  res.status(status).json({ error: status === 500 ? 'Something went wrong on our side. Please try again.' : error.message })
})
