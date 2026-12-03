import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'

// Card numbers: "27" (the scheme's prefix), 10 random digits, and a Luhn check
// digit, the same check bank cards use. A mistyped or misread number fails the
// check at the till instead of crediting the wrong member.
const PREFIX = '27'

export function luhnDigit(digits) {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return String((10 - (sum % 10)) % 10)
}

export function isValidCardNumber(value) {
  return /^\d{13}$/.test(value) && luhnDigit(value.slice(0, -1)) === value.at(-1)
}

export function newCardNumber() {
  let body = PREFIX
  while (body.length < 12) body += randomInt(10)
  return body + luhnDigit(body)
}

/** "2712345678901" → "2712 3456 7890 1", the way it's printed under the barcode. */
export const formatCardNumber = (n) => n.replace(/(\d{4})(?=\d)/g, '$1 ')

// The rotating QR code. The barcode never changes, so anyone with a picture of it
// could show it: it can only earn points. Using points needs the QR code, which is
// signed by the server, changes every 30 seconds, and allows one redemption.
export const QR_WINDOW_SECONDS = 30
const QR_PREFIX = 'TRL1'

const secret = () => {
  const value = process.env.CARD_SECRET
  if (!value || value.length < 32) throw new Error('CARD_SECRET must be set to a random string of at least 32 characters.')
  return value
}

const windowAt = (ms) => Math.floor(ms / 1000 / QR_WINDOW_SECONDS)
const sign = (card, window) => createHmac('sha256', secret()).update(`${card}:${window}`).digest('base64url').slice(0, 16)

/** The QR payload for a card right now, and when it stops being shown. */
export function qrToken(cardNumber, now = Date.now()) {
  const window = windowAt(now)
  return {
    value: `${QR_PREFIX}:${cardNumber}:${window}:${sign(cardNumber, window)}`,
    expiresAt: new Date((window + 1) * QR_WINDOW_SECONDS * 1000).toISOString(),
  }
}

/**
 * Reads whatever the till scanned or typed: a card number (spaces allowed)
 * or a QR payload. Returns { cardNumber, via } or throws an Error for the cashier.
 */
export function readMemberCode(raw, now = Date.now()) {
  const code = String(raw ?? '').trim()
  if (code.startsWith(`${QR_PREFIX}:`)) {
    const [, card, windowText, signature] = code.split(':')
    const window = Number(windowText)
    if (!isValidCardNumber(card ?? '') || !Number.isInteger(window) || !signature) throw new Error('That QR code isn’t a member card.')
    const expected = Buffer.from(sign(card, window))
    const given = Buffer.from(signature)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new Error('That QR code isn’t a member card.')
    // The current window, or the one just before it: time to scan, and small clock differences.
    const age = windowAt(now) - window
    if (age < 0 || age > 1) throw new Error('This QR code has expired. Ask the customer to open their card again.')
    return { cardNumber: card, via: 'qr', window }
  }
  const digits = code.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(digits)) throw new Error('That isn’t a member card.')
  if (!isValidCardNumber(digits)) throw new Error('That card number isn’t valid. Check it and try again.')
  return { cardNumber: digits, via: 'barcode' }
}
