import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.CARD_SECRET = 'test-secret-that-is-at-least-32-characters-long'
const { formatCardNumber, isValidCardNumber, luhnDigit, newCardNumber, qrToken, QR_WINDOW_SECONDS, readMemberCode } =
  await import('../src/lib/card.js')

test('Luhn check digit matches a known example', () => {
  // 7992739871 is the textbook Luhn example: its check digit is 3.
  assert.equal(luhnDigit('7992739871'), '3')
})

test('new card numbers are valid, 13 digits, and start with 27', () => {
  for (let i = 0; i < 200; i++) {
    const n = newCardNumber()
    assert.match(n, /^27\d{11}$/)
    assert.ok(isValidCardNumber(n))
  }
})

test('one wrong digit or two swapped digits fail the check', () => {
  const n = newCardNumber()
  const wrong = n.slice(0, 5) + ((Number(n[5]) + 1) % 10) + n.slice(6)
  assert.equal(isValidCardNumber(wrong), false)
  const i = [...n].findIndex((d, k) => k < 11 && d !== n[k + 1])
  const swapped = n.slice(0, i) + n[i + 1] + n[i] + n.slice(i + 2)
  if (!(n[i] + n[i + 1] === '09' || n[i] + n[i + 1] === '90')) assert.equal(isValidCardNumber(swapped), false)
})

test('the till reads typed card numbers with spaces', () => {
  const n = newCardNumber()
  assert.deepEqual(readMemberCode(formatCardNumber(n)), { cardNumber: n, via: 'barcode' })
  assert.throws(() => readMemberCode('2700000000000'), /isn’t valid/)
  assert.throws(() => readMemberCode('hello'), /isn’t a member card/)
})

test('a QR code works now and in the next window, then expires', () => {
  const n = newCardNumber()
  const now = Date.UTC(2026, 11, 2, 8, 0, 5)
  const { value } = qrToken(n, now)
  assert.partialDeepStrictEqual(readMemberCode(value, now), { cardNumber: n, via: 'qr' })
  assert.partialDeepStrictEqual(readMemberCode(value, now + QR_WINDOW_SECONDS * 1000), { cardNumber: n, via: 'qr' })
  assert.throws(() => readMemberCode(value, now + 2 * QR_WINDOW_SECONDS * 1000), /expired/)
})

test('a QR code for another card, or with a forged signature, is refused', () => {
  const now = Date.now()
  const [prefix, card, window, sig] = qrToken(newCardNumber(), now).value.split(':')
  const other = newCardNumber()
  assert.throws(() => readMemberCode([prefix, other, window, sig].join(':'), now), /isn’t a member card/)
  assert.throws(() => readMemberCode([prefix, card, window, 'A'.repeat(sig.length)].join(':'), now), /isn’t a member card/)
})
