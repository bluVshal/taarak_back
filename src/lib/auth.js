import jwt from 'jsonwebtoken'
import { query } from '../db.js'
import { HttpError } from './errors.js'
import { createDemoMember } from './members.js'

const secret = process.env.JWT_SECRET
if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be set to a random string of at least 32 characters.')

// The nightly reset deletes every member and cashier, so a token never needs to outlive a day.
const sign = (payload) => jwt.sign(payload, secret, { expiresIn: '24h' })

/** A new made-up member, signed in. Nobody signs up with real details. */
export async function demoMember() {
  const id = await createDemoMember()
  return { token: sign({ sub: String(id), role: 'member' }) }
}

/** A demo cashier at one branch. */
export async function demoCashier(branchSlug) {
  const { rows: [branch] } = await query('SELECT id, name FROM branches WHERE slug = $1', [branchSlug])
  if (!branch) throw new HttpError(400, 'Choose a branch.')
  const { rows: [staff] } = await query(
    "INSERT INTO staff (name, branch_id) VALUES ('Demo cashier', $1) RETURNING id", [branch.id],
  )
  return { token: sign({ sub: String(staff.id), role: 'cashier' }), branch: { slug: branchSlug, name: branch.name } }
}

/**
 * Scanning a fresh QR code earns a short pass to use that member's points at
 * that till, so the cashier has time to enter the sale after the code expires.
 * Its id comes from the code, so one code never allows two redemptions.
 */
export const signRedeemPass = (memberId, staffId, codeId) =>
  jwt.sign({ kind: 'redeem', sub: String(memberId), staff: staffId, jti: codeId }, secret, { expiresIn: '10m' })

/** The code id behind a pass, or null when it isn't valid for this member and till. */
export function readRedeemPass(pass, memberId, staffId) {
  try {
    const p = jwt.verify(String(pass ?? ''), secret)
    return p.kind === 'redeem' && p.sub === String(memberId) && p.staff === staffId ? p.jti : null
  } catch {
    return null
  }
}

function readToken(req) {
  const header = req.get('authorization') ?? ''
  try {
    return jwt.verify(header.startsWith('Bearer ') ? header.slice(7) : '', secret)
  } catch {
    throw new HttpError(401, 'Please sign in with a demo account.')
  }
}

/** Middleware: loads the signed-in member into req.member, or answers 401/403. */
export async function requireMember(req, _res, next) {
  const payload = readToken(req)
  if (payload.role !== 'member') throw new HttpError(403, 'This is for members.')
  const { rows: [member] } = await query('SELECT id FROM members WHERE id = $1', [Number(payload.sub)])
  // The member may have been removed by the nightly reset since the token was issued.
  if (!member) throw new HttpError(401, 'Your demo session has ended. Please sign in again.')
  req.member = member
  next()
}

/** Middleware: loads the signed-in cashier and their branch into req.staff. */
export async function requireCashier(req, _res, next) {
  const payload = readToken(req)
  if (payload.role !== 'cashier') throw new HttpError(403, 'This is for cashiers.')
  const { rows: [staff] } = await query(
    `SELECT s.id, s.name, s.branch_id, b.slug AS branch_slug, b.name AS branch_name
     FROM staff s JOIN branches b ON b.id = s.branch_id WHERE s.id = $1`,
    [Number(payload.sub)],
  )
  if (!staff) throw new HttpError(401, 'Your demo session has ended. Please sign in again.')
  req.staff = staff
  next()
}
